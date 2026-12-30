"""TikTok OAuth 2.0, Content Posting API, and token refresh."""
from __future__ import annotations

import os
import re
import time
from typing import Any
from urllib.parse import urlencode

import requests

AUTH_URL = "https://www.tiktok.com/v2/auth/authorize/"
TOKEN_URL = "https://open.tiktokapis.com/v2/oauth/token/"
USER_URL = "https://open.tiktokapis.com/v2/user/info/"
VIDEO_INIT = "https://open.tiktokapis.com/v2/post/publish/video/init/"
INBOX_INIT = "https://open.tiktokapis.com/v2/post/publish/inbox/video/init/"
PHOTO_INIT = "https://open.tiktokapis.com/v2/post/publish/content/init/"
CREATOR_INFO = "https://open.tiktokapis.com/v2/post/publish/creator_info/query/"
STATUS_FETCH = "https://open.tiktokapis.com/v2/post/publish/status/fetch/"
SCOPE = "user.info.basic,video.publish,video.upload"
PRIVACY_LEVELS = ("PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR", "SELF_ONLY")
POSTING_LIMIT_CODES = {
    "reached_active_user_cap": "This app has reached its daily TikTok publishing quota. Try again tomorrow.",
    "spam_risk_too_many_posts": "This TikTok account has reached today's posting limit. Try again later.",
    "spam_risk_user_banned_from_posting": "This TikTok account cannot post right now.",
    "spam_risk_too_many_pending_share": "This TikTok account already has too many pending drafts. Finish or discard them in TikTok, then try again.",
}
MIN_CHUNK = 5 * 1024 * 1024
MAX_CHUNK = 64 * 1024 * 1024
PREFERRED_CHUNK = 10 * 1024 * 1024
TERMINAL_STATUSES = {"PUBLISH_COMPLETE", "SEND_TO_USER_INBOX", "FAILED"}


def client_key() -> str:
    return (os.environ.get("TIKTOK_CLIENT_KEY") or "").strip()


def client_secret() -> str:
    return (os.environ.get("TIKTOK_CLIENT_SECRET") or "").strip()


def authorize_params(redirect_uri: str, state: str, verifier: str = "") -> dict[str, str]:
    # TikTok web Login Kit does not use PKCE. Desktop hex SHA-256 is a different flow.
    return {
        "client_key": client_key(),
        "response_type": "code",
        "scope": SCOPE,
        "redirect_uri": redirect_uri,
        "state": state,
    }


def authorize_url(redirect_uri: str, state: str, verifier: str = "") -> str:
    return f"{AUTH_URL}?{urlencode(authorize_params(redirect_uri, state, verifier))}"


def _error_detail(body: Any) -> str:
    if not isinstance(body, dict):
        return ""
    err = body.get("error")
    if isinstance(err, dict):
        code = str(err.get("code") or "").strip()
        message = str(err.get("message") or err.get("error_description") or "").strip()
        if code and code != "ok" and message:
            return f"{code}: {message}"
        if message and code != "ok":
            return message
        if code and code != "ok":
            return code
    if isinstance(err, str) and err.strip() and err.strip() != "ok":
        description = str(body.get("error_description") or "").strip()
        return f"{err.strip()}: {description}" if description else err.strip()
    description = str(body.get("error_description") or body.get("message") or "").strip()
    return description


def _response_body(response: requests.Response) -> dict[str, Any]:
    try:
        body = response.json()
    except Exception:
        return {}
    return body if isinstance(body, dict) else {}


def _token(data: dict[str, str]) -> dict[str, Any]:
    response = requests.post(
        TOKEN_URL,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        data=data,
        timeout=25,
    )
    body = _response_body(response)
    detail = _error_detail(body)
    if response.status_code != 200:
        suffix = f": {detail}" if detail else ""
        raise ValueError(f"TikTok token exchange failed ({response.status_code}){suffix}")
    payload = body.get("data") or body
    if not isinstance(payload, dict):
        payload = {}
    if detail and not payload.get("access_token"):
        raise ValueError(f"TikTok token exchange failed: {detail}")
    if not payload.get("access_token"):
        raise ValueError("TikTok did not return an access token")
    return payload


def exchange_code(code: str, redirect_uri: str, verifier: str = "") -> dict[str, Any]:
    return _token({
        "client_key": client_key(),
        "client_secret": client_secret(),
        "code": code,
        "grant_type": "authorization_code",
        "redirect_uri": redirect_uri,
    })


def refresh_token(refresh: str) -> dict[str, Any]:
    return _token({
        "client_key": client_key(),
        "client_secret": client_secret(),
        "grant_type": "refresh_token",
        "refresh_token": refresh,
    })


def _handle_safe(value: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._]", "", (value or "").strip().lstrip("@"))
    return cleaned[:64]


def fetch_profile(token: str) -> dict[str, str]:
    response = requests.get(
        USER_URL,
        headers={"Authorization": f"Bearer {token}"},
        params={"fields": "open_id,union_id,display_name,avatar_url,username"},
        timeout=20,
    )
    body = _response_body(response)
    detail = _error_detail(body)
    if response.status_code != 200 or detail:
        # username needs user.info.profile; retry basic fields if app lacks it.
        response = requests.get(
            USER_URL,
            headers={"Authorization": f"Bearer {token}"},
            params={"fields": "open_id,union_id,display_name,avatar_url"},
            timeout=20,
        )
        body = _response_body(response)
        detail = _error_detail(body)
    if response.status_code != 200:
        suffix = f": {detail}" if detail else ""
        raise ValueError(f"TikTok profile lookup failed ({response.status_code}){suffix}")
    if detail:
        raise ValueError(f"TikTok profile lookup failed: {detail}")
    data = (body.get("data") or {}).get("user") or body.get("data") or {}
    if not isinstance(data, dict):
        data = {}
    username = str(data.get("username") or "").strip().lstrip("@")
    open_id = str(data.get("open_id") or data.get("union_id") or "")
    display_name = str(data.get("display_name") or username or "TikTok account").strip() or "TikTok account"
    if not open_id and not username:
        raise ValueError("TikTok did not return an account id")
    handle_value = username or _handle_safe(display_name) or _handle_safe(open_id)
    return {
        "display_name": display_name,
        "handle": f"@{handle_value}" if handle_value else "",
        "external_id": open_id or username,
        "avatar_url": data.get("avatar_url") or "",
    }


def chunk_plan(size: int) -> tuple[int, int]:
    """Return (chunk_size, total_chunk_count) that satisfy TikTok FILE_UPLOAD rules."""
    if size <= 0:
        raise ValueError("TikTok needs a video file with a known size.")
    if size < MIN_CHUNK or size <= PREFERRED_CHUNK:
        return size, 1
    count = size // PREFERRED_CHUNK
    remainder = size % PREFERRED_CHUNK
    if remainder == 0:
        return PREFERRED_CHUNK, count
    if remainder < MIN_CHUNK:
        # Last chunk would be under 5 MB, so fold the remainder into the previous chunk.
        return PREFERRED_CHUNK, count
    return PREFERRED_CHUNK, count + 1


def source_info_for_upload(size: int) -> dict[str, Any]:
    chunk_size, total = chunk_plan(size)
    return {
        "source": "FILE_UPLOAD",
        "video_size": size,
        "chunk_size": chunk_size,
        "total_chunk_count": total,
    }


def video_init_payload(
    title: str,
    size: int,
    privacy: str = "SELF_ONLY",
    *,
    allow_comment: bool = False,
    allow_duet: bool = False,
    allow_stitch: bool = False,
    brand_organic: bool = False,
    brand_content: bool = False,
) -> dict[str, Any]:
    return {
        "post_info": {
            "title": title[:2200],
            "privacy_level": privacy,
            "disable_duet": not allow_duet,
            "disable_comment": not allow_comment,
            "disable_stitch": not allow_stitch,
            "brand_organic_toggle": bool(brand_organic),
            "brand_content_toggle": bool(brand_content),
        },
        "source_info": source_info_for_upload(size),
    }


def photo_init_payload(title: str, photo_urls: list[str], privacy: str = "SELF_ONLY") -> dict[str, Any]:
    return {
        "post_info": {
            "title": title[:90],
            "description": title[:2200],
            "privacy_level": privacy,
        },
        "source_info": {
            "source": "PULL_FROM_URL",
            "photo_cover_index": 0,
            "photo_images": photo_urls,
        },
        "post_mode": "DIRECT_POST",
        "media_type": "PHOTO",
    }


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json; charset=UTF-8"}


def _error(response: requests.Response, fallback: str) -> str:
    try:
        err = (response.json() or {}).get("error") or {}
        if isinstance(err, dict):
            return err.get("message") or err.get("code") or fallback
        return str(err) or fallback
    except Exception:
        return fallback


def _api_error_code(body: dict[str, Any]) -> str:
    err = body.get("error") if isinstance(body, dict) else {}
    if isinstance(err, dict):
        return str(err.get("code") or "").strip()
    return str(err or "").strip()


def query_creator_info(token: str) -> dict[str, Any]:
    response = requests.post(CREATOR_INFO, headers=_headers(token), json={}, timeout=20)
    body = _response_body(response)
    code = _api_error_code(body)
    detail = _error_detail(body)
    if code in POSTING_LIMIT_CODES:
        data = body.get("data") if isinstance(body.get("data"), dict) else {}
        return _creator_info_payload(data, can_post=False, status=code, message=POSTING_LIMIT_CODES[code])
    if response.status_code == 401 or code in ("access_token_invalid", "scope_not_authorized"):
        raise PermissionError(detail or "TikTok needs to be reconnected.")
    if response.status_code != 200 or (code and code != "ok"):
        raise ValueError(detail or f"TikTok creator info failed ({response.status_code})")
    data = body.get("data") if isinstance(body.get("data"), dict) else {}
    return _creator_info_payload(data, can_post=True, status="ok", message="")


def _creator_info_payload(data: dict[str, Any], *, can_post: bool, status: str, message: str) -> dict[str, Any]:
    options = [str(item) for item in (data.get("privacy_level_options") or []) if str(item) in PRIVACY_LEVELS]
    duration = data.get("max_video_post_duration_sec")
    try:
        max_duration = int(duration) if duration is not None else 0
    except (TypeError, ValueError):
        max_duration = 0
    nickname = str(data.get("creator_nickname") or data.get("creator_username") or "").strip()
    username = str(data.get("creator_username") or "").strip().lstrip("@")
    return {
        "creator_nickname": nickname,
        "creator_username": username,
        "creator_avatar_url": str(data.get("creator_avatar_url") or ""),
        "privacy_level_options": options,
        "comment_disabled": bool(data.get("comment_disabled")),
        "duet_disabled": bool(data.get("duet_disabled")),
        "stitch_disabled": bool(data.get("stitch_disabled")),
        "max_video_post_duration_sec": max_duration,
        "can_post": can_post,
        "posting_limit_status": status,
        "posting_limit_message": message,
    }


def tiktok_settings_from_post(post: dict[str, Any] | None) -> dict[str, Any]:
    post = post or {}
    mode = str(post.get("tiktok_post_mode") or "").strip().lower()
    privacy = str(post.get("tiktok_privacy") or "").strip()
    return {
        "mode": mode if mode in ("direct", "inbox") else "",
        "privacy": privacy if privacy in PRIVACY_LEVELS else "",
        "allow_comment": bool(post.get("tiktok_allow_comment")),
        "allow_duet": bool(post.get("tiktok_allow_duet")),
        "allow_stitch": bool(post.get("tiktok_allow_stitch")),
        "disclose_commercial": bool(post.get("tiktok_disclose_commercial")),
        "brand_organic": bool(post.get("tiktok_brand_organic")),
        "brand_content": bool(post.get("tiktok_brand_content")),
    }


def validate_tiktok_settings(post: dict[str, Any], media: list[dict], creator: dict[str, Any] | None = None) -> list[str]:
    settings = tiktok_settings_from_post(post)
    errors: list[str] = []
    videos = [m for m in media if m.get("kind") == "video" or str(m.get("content_type") or "").startswith("video/")]
    if not settings["mode"]:
        errors.append("Choose Direct Post to TikTok or Send to TikTok Drafts.")
    if settings["mode"] == "direct":
        if not settings["privacy"]:
            errors.append("Choose a TikTok privacy level before publishing.")
        if creator:
            options = creator.get("privacy_level_options") or []
            if settings["privacy"] and options and settings["privacy"] not in options:
                errors.append("That TikTok privacy level is not available for this account.")
        if settings["disclose_commercial"] and not (settings["brand_organic"] or settings["brand_content"]):
            errors.append("Indicate whether this content promotes yourself, a third party, or both.")
        if settings["brand_content"] and settings["privacy"] == "SELF_ONLY":
            errors.append("Branded content visibility cannot be set to private.")
    if creator and not creator.get("can_post", True):
        errors.append(creator.get("posting_limit_message") or "This TikTok account cannot post right now. Try again later.")
    if videos and creator:
        max_duration = int(creator.get("max_video_post_duration_sec") or 0)
        duration = videos[0].get("duration")
        try:
            seconds = float(duration) if duration not in (None, "") else 0
        except (TypeError, ValueError):
            seconds = 0
        if max_duration and seconds and seconds > max_duration:
            errors.append(f"This video is {int(seconds)}s. TikTok allows up to {max_duration}s for this account.")
    return errors


def upload_video_chunks(upload_url: str, data: bytes, content_type: str = "video/mp4") -> int:
    size = len(data)
    chunk_size, total = chunk_plan(size)
    uploaded = 0
    for index in range(total):
        start = index * chunk_size
        end = size if index == total - 1 else min(size, start + chunk_size)
        chunk = data[start:end]
        response = requests.put(
            upload_url,
            data=chunk,
            headers={
                "Content-Type": content_type or "video/mp4",
                "Content-Length": str(len(chunk)),
                "Content-Range": f"bytes {start}-{end - 1}/{size}",
            },
            timeout=180,
        )
        expected = (201, 200) if index == total - 1 else (206, 200, 201)
        if response.status_code not in expected:
            raise ValueError(f"TikTok rejected the video upload ({response.status_code})")
        uploaded = end
    return uploaded


def fetch_publish_status(token: str, publish_id: str) -> dict[str, Any]:
    response = requests.post(STATUS_FETCH, headers=_headers(token), json={"publish_id": publish_id}, timeout=20)
    body = _response_body(response)
    code = _api_error_code(body)
    detail = _error_detail(body)
    if response.status_code == 401 or code in ("access_token_invalid", "scope_not_authorized"):
        raise PermissionError(detail or "TikTok needs to be reconnected.")
    if response.status_code != 200 or (code and code != "ok"):
        raise ValueError(detail or f"TikTok status lookup failed ({response.status_code})")
    data = body.get("data") if isinstance(body.get("data"), dict) else {}
    return {
        "publish_id": publish_id,
        "status": str(data.get("status") or ""),
        "fail_reason": str(data.get("fail_reason") or ""),
        "uploaded_bytes": int(data.get("uploaded_bytes") or 0),
        "publicly_available_post_id": data.get("publicaly_available_post_id") or data.get("publicly_available_post_id") or [],
    }


def wait_for_publish_status(token: str, publish_id: str, *, attempts: int = 8, delay: float = 1.25) -> dict[str, Any]:
    last = {"publish_id": publish_id, "status": "PROCESSING_UPLOAD", "fail_reason": "", "uploaded_bytes": 0}
    for index in range(max(1, attempts)):
        last = fetch_publish_status(token, publish_id)
        if last.get("status") in TERMINAL_STATUSES:
            return last
        if index < attempts - 1 and delay:
            time.sleep(delay)
    return last


def status_note(status: dict[str, Any], *, draft: bool = False) -> str:
    state = status.get("status") or ""
    publish_id = status.get("publish_id") or ""
    if state == "FAILED":
        reason = status.get("fail_reason") or "TikTok could not finish this post."
        return f"TikTok failed ({reason}). publish_id {publish_id}".strip()
    if state == "SEND_TO_USER_INBOX":
        return f"Sent to TikTok drafts. Open TikTok to finish posting. publish_id {publish_id}".strip()
    if state == "PUBLISH_COMPLETE":
        return f"Posted to TikTok. publish_id {publish_id}".strip()
    if draft:
        return f"TikTok is processing this draft. It may take a few minutes to appear in your inbox. publish_id {publish_id}".strip()
    return f"TikTok is processing this post. It may take a few minutes to appear on your profile. publish_id {publish_id}".strip()


def publish(token: str, text: str, media: list[dict], *, draft: bool = False, post: dict | None = None) -> dict[str, Any]:
    videos = [m for m in media if m.get("kind") == "video" or str(m.get("content_type") or "").startswith("video/")]
    photos = [m for m in media if m not in videos]
    if not videos and not photos:
        raise ValueError("TikTok requires a video or photo media attachment.")
    settings = tiktok_settings_from_post(post)
    if draft:
        settings["mode"] = "inbox"
    creator = query_creator_info(token)
    errors = validate_tiktok_settings({**(post or {}), "tiktok_post_mode": settings["mode"] or ("inbox" if draft else "")}, media, creator)
    if errors:
        raise ValueError(errors[0])
    inbox = settings["mode"] == "inbox" or draft
    if videos:
        video = videos[0]
        data = video.get("data") or b""
        if not data:
            raise ValueError("The TikTok video file could not be read.")
        init_url = INBOX_INIT if inbox else VIDEO_INIT
        if inbox:
            payload = {"source_info": source_info_for_upload(len(data))}
        else:
            payload = video_init_payload(
                text,
                len(data),
                settings["privacy"],
                allow_comment=settings["allow_comment"] and not creator.get("comment_disabled"),
                allow_duet=settings["allow_duet"] and not creator.get("duet_disabled"),
                allow_stitch=settings["allow_stitch"] and not creator.get("stitch_disabled"),
                brand_organic=settings["disclose_commercial"] and settings["brand_organic"],
                brand_content=settings["disclose_commercial"] and settings["brand_content"],
            )
        init = requests.post(init_url, headers=_headers(token), json=payload, timeout=30)
        body = _response_body(init)
        info = body.get("data") or {}
        upload_url = info.get("upload_url") or ""
        publish_id = info.get("publish_id") or ""
        code = _api_error_code(body)
        if code in POSTING_LIMIT_CODES:
            raise ValueError(POSTING_LIMIT_CODES[code])
        if init.status_code != 200 or not upload_url or (code and code != "ok"):
            raise ValueError(_error(init, "TikTok could not start the video upload"))
        uploaded = upload_video_chunks(upload_url, data, video.get("content_type") or "video/mp4")
        status = wait_for_publish_status(token, publish_id) if publish_id else {
            "publish_id": publish_id, "status": "PROCESSING_UPLOAD", "fail_reason": "", "uploaded_bytes": uploaded,
        }
        if status.get("status") == "FAILED":
            raise ValueError(status_note(status, draft=inbox))
        return {
            "publish_id": publish_id or "tiktok",
            "status": status.get("status") or "PROCESSING_UPLOAD",
            "fail_reason": status.get("fail_reason") or "",
            "uploaded_bytes": status.get("uploaded_bytes") or uploaded,
            "note": status_note({**status, "publish_id": publish_id}, draft=inbox),
            "draft": inbox,
        }
    privacy = settings["privacy"]
    if not privacy:
        raise ValueError("Choose a TikTok privacy level before publishing.")
    urls = [m.get("url") or "" for m in photos if m.get("url")]
    if not urls:
        raise ValueError("TikTok photo posts need a public media URL. Set PUBLIC_APP_URL on Render.")
    init = requests.post(PHOTO_INIT, headers=_headers(token), json=photo_init_payload(text, urls, privacy), timeout=30)
    info = (_response_body(init).get("data") or {})
    publish_id = str(info.get("publish_id") or "")
    if init.status_code != 200 or not publish_id:
        raise ValueError(_error(init, "TikTok could not start the photo post"))
    status = wait_for_publish_status(token, publish_id)
    if status.get("status") == "FAILED":
        raise ValueError(status_note(status))
    return {
        "publish_id": publish_id,
        "status": status.get("status") or "PROCESSING_UPLOAD",
        "fail_reason": status.get("fail_reason") or "",
        "uploaded_bytes": status.get("uploaded_bytes") or 0,
        "note": status_note(status),
        "draft": False,
    }


LIST_NOTE = "TikTok video listing needs the video.list scope. Current posting scopes cannot load Viral Library videos."
LIKE_NOTE = "TikTok likes and comments need extra partner approval beyond the standard posting scopes."
VIDEO_LIST = "https://open.tiktokapis.com/v2/video/list/"


def list_videos(token: str, pages: int = 1, source: str = "tiktok_following") -> list[dict]:
    response = requests.post(
        f"{VIDEO_LIST}?fields=id,title,video_description,cover_image_url,share_url,embed_link,like_count,comment_count,share_count,view_count,create_time",
        headers=_headers(token),
        json={"max_count": min(20, 10 * max(1, pages))},
        timeout=25,
    )
    if response.status_code in (401, 403):
        raise PermissionError(LIST_NOTE)
    body = response.json() if response.content else {}
    err = (body.get("error") or {})
    if response.status_code != 200 or (err.get("code") and err.get("code") != "ok"):
        raise PermissionError(err.get("message") or LIST_NOTE)
    out = []
    for item in ((body.get("data") or {}).get("videos")) or []:
        video_id = str(item.get("id") or "").strip()
        text = (item.get("video_description") or item.get("title") or "").strip()
        if not video_id or not text:
            continue
        cover = (item.get("cover_image_url") or "").strip()
        likes = int(item.get("like_count") or 0)
        comments = int(item.get("comment_count") or 0)
        shares = int(item.get("share_count") or 0)
        views = int(item.get("view_count") or 0)
        created = item.get("create_time")
        posted = ""
        if created:
            try:
                from datetime import datetime, timezone
                posted = datetime.fromtimestamp(int(created), tz=timezone.utc).isoformat()
            except Exception:
                posted = ""
        out.append({
            "external_id": video_id,
            "cid": video_id,
            "platform": "tiktok",
            "author_name": "TikTok account",
            "author_handle": "",
            "followers": 0,
            "text": text,
            "url": item.get("share_url") or item.get("embed_link") or "",
            "views": views,
            "likes": likes,
            "reposts": shares,
            "replies": comments,
            "format": "story",
            "posted_at": posted,
            "media": [{"kind": "image", "url": cover, "poster": cover}] if cover else [],
            "source": source,
        })
    return out
