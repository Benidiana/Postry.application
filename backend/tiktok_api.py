"""TikTok OAuth 2.0 with PKCE, Content Posting API, and token refresh."""
from __future__ import annotations

import os
from typing import Any
from urllib.parse import urlencode

import requests

from x_api import code_challenge

AUTH_URL = "https://www.tiktok.com/v2/auth/authorize/"
TOKEN_URL = "https://open.tiktokapis.com/v2/oauth/token/"
USER_URL = "https://open.tiktokapis.com/v2/user/info/"
VIDEO_INIT = "https://open.tiktokapis.com/v2/post/publish/video/init/"
INBOX_INIT = "https://open.tiktokapis.com/v2/post/publish/inbox/video/init/"
PHOTO_INIT = "https://open.tiktokapis.com/v2/post/publish/content/init/"
CREATOR_INFO = "https://open.tiktokapis.com/v2/post/publish/creator_info/query/"
SCOPE = "user.info.basic,video.publish,video.upload"


def client_key() -> str:
    return (os.environ.get("TIKTOK_CLIENT_KEY") or "").strip()


def client_secret() -> str:
    return (os.environ.get("TIKTOK_CLIENT_SECRET") or "").strip()


def authorize_params(redirect_uri: str, state: str, verifier: str = "") -> dict[str, str]:
    params = {
        "client_key": client_key(),
        "response_type": "code",
        "scope": SCOPE,
        "redirect_uri": redirect_uri,
        "state": state,
    }
    if verifier:
        params["code_challenge"] = code_challenge(verifier)
        params["code_challenge_method"] = "S256"
    return params


def authorize_url(redirect_uri: str, state: str, verifier: str = "") -> str:
    return f"{AUTH_URL}?{urlencode(authorize_params(redirect_uri, state, verifier))}"


def _token(data: dict[str, str]) -> dict[str, Any]:
    response = requests.post(
        TOKEN_URL,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        data=data,
        timeout=25,
    )
    if response.status_code != 200:
        raise ValueError(f"TikTok token exchange failed ({response.status_code})")
    body = response.json()
    payload = body.get("data") or body
    if not payload.get("access_token"):
        raise ValueError("TikTok did not return an access token")
    return payload


def exchange_code(code: str, redirect_uri: str, verifier: str = "") -> dict[str, Any]:
    data = {
        "client_key": client_key(),
        "client_secret": client_secret(),
        "code": code,
        "grant_type": "authorization_code",
        "redirect_uri": redirect_uri,
    }
    if verifier:
        data["code_verifier"] = verifier
    return _token(data)


def refresh_token(refresh: str) -> dict[str, Any]:
    return _token({
        "client_key": client_key(),
        "client_secret": client_secret(),
        "grant_type": "refresh_token",
        "refresh_token": refresh,
    })


def fetch_profile(token: str) -> dict[str, str]:
    response = requests.get(
        USER_URL,
        headers={"Authorization": f"Bearer {token}"},
        params={"fields": "open_id,display_name,avatar_url,username"},
        timeout=20,
    )
    if response.status_code != 200:
        raise ValueError("TikTok profile lookup failed")
    data = (response.json().get("data") or {}).get("user") or response.json().get("data") or {}
    username = data.get("username") or ""
    open_id = str(data.get("open_id") or "")
    if not open_id and not username:
        raise ValueError("TikTok did not return an account id")
    return {
        "display_name": data.get("display_name") or username or "TikTok account",
        "handle": f"@{username}" if username else "",
        "external_id": open_id or username,
        "avatar_url": data.get("avatar_url") or "",
    }


def video_init_payload(title: str, size: int, privacy: str = "SELF_ONLY") -> dict[str, Any]:
    return {
        "post_info": {
            "title": title[:2200],
            "privacy_level": privacy,
            "disable_duet": False,
            "disable_comment": False,
            "disable_stitch": False,
        },
        "source_info": {
            "source": "FILE_UPLOAD",
            "video_size": size,
            "chunk_size": size,
            "total_chunk_count": 1,
        },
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


def _privacy(token: str) -> str:
    response = requests.post(CREATOR_INFO, headers=_headers(token), json={}, timeout=20)
    if response.status_code != 200:
        return "SELF_ONLY"
    options = ((response.json().get("data") or {}).get("privacy_level_options")) or []
    for choice in ("PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR", "SELF_ONLY"):
        if choice in options:
            return choice
    return options[0] if options else "SELF_ONLY"


def _error(response: requests.Response, fallback: str) -> str:
    try:
        err = (response.json() or {}).get("error") or {}
        return err.get("message") or fallback
    except Exception:
        return fallback


def publish(token: str, text: str, media: list[dict], *, draft: bool = False) -> str:
    videos = [m for m in media if m.get("kind") == "video"]
    photos = [m for m in media if m.get("kind") != "video"]
    if not videos and not photos:
        raise ValueError("TikTok requires a video or photo media attachment.")
    privacy = _privacy(token)
    if videos:
        video = videos[0]
        data = video["data"]
        init_url = INBOX_INIT if draft else VIDEO_INIT
        payload = video_init_payload(text, len(data), privacy)
        if draft:
            payload = {"source_info": payload["source_info"]}
        init = requests.post(init_url, headers=_headers(token), json=payload, timeout=30)
        body = init.json() if init.content else {}
        info = body.get("data") or {}
        upload_url = info.get("upload_url") or ""
        publish_id = info.get("publish_id") or ""
        if init.status_code != 200 or not upload_url:
            raise ValueError(_error(init, "TikTok could not start the video upload"))
        put = requests.put(
            upload_url,
            data=data,
            headers={
                "Content-Type": video.get("content_type") or "video/mp4",
                "Content-Length": str(len(data)),
                "Content-Range": f"bytes 0-{len(data) - 1}/{len(data)}",
            },
            timeout=120,
        )
        if put.status_code not in (200, 201):
            raise ValueError(f"TikTok rejected the video upload ({put.status_code})")
        return publish_id or "tiktok"
    urls = [m.get("url") or "" for m in photos if m.get("url")]
    if not urls:
        raise ValueError("TikTok photo posts need a public media URL. Set PUBLIC_APP_URL on Render.")
    init = requests.post(PHOTO_INIT, headers=_headers(token), json=photo_init_payload(text, urls, privacy), timeout=30)
    info = (init.json() or {}).get("data") or {}
    if init.status_code != 200 or not info.get("publish_id"):
        raise ValueError(_error(init, "TikTok could not start the photo post"))
    return str(info["publish_id"])
