"""LinkedIn OAuth 2.0, Posts API publishing, and token refresh."""
from __future__ import annotations

import os
import re
from typing import Any
from urllib.parse import urlencode

import requests

AUTH_URL = "https://www.linkedin.com/oauth/v2/authorization"
TOKEN_URL = "https://www.linkedin.com/oauth/v2/accessToken"
USERINFO_URL = "https://api.linkedin.com/v2/userinfo"
POSTS_URL = "https://api.linkedin.com/rest/posts"
IMAGES_URL = "https://api.linkedin.com/rest/images"
SCOPE = "openid profile email w_member_social"
def _api_version() -> str:
    raw = (os.environ.get("LINKEDIN_API_VERSION") or "").strip()
    # LinkedIn requires YYYYMM; reject legacy YYYYMMDD (e.g. 20241101).
    return raw if re.fullmatch(r"20\d{4}", raw) else "202611"


VERSION = _api_version()
URL_RE = re.compile(r"https?://[^\s]+", re.I)


def client_id() -> str:
    return (os.environ.get("LINKEDIN_CLIENT_ID") or "").strip()


def client_secret() -> str:
    return (os.environ.get("LINKEDIN_CLIENT_SECRET") or "").strip()


def person_urn(sub: str) -> str:
    value = (sub or "").strip()
    if not value:
        return ""
    if value.startswith("urn:li:"):
        return value
    return f"urn:li:person:{value}"


def authorize_params(redirect_uri: str, state: str) -> dict[str, str]:
    return {
        "response_type": "code",
        "client_id": client_id(),
        "redirect_uri": redirect_uri,
        "scope": SCOPE,
        "state": state,
    }


def authorize_url(redirect_uri: str, state: str) -> str:
    return f"{AUTH_URL}?{urlencode(authorize_params(redirect_uri, state))}"


def _token_request(data: dict[str, str]) -> dict[str, Any]:
    response = requests.post(TOKEN_URL, data=data, timeout=25)
    if response.status_code != 200:
        raise ValueError(f"LinkedIn token exchange failed ({response.status_code})")
    body = response.json()
    if not body.get("access_token"):
        raise ValueError("LinkedIn did not return an access token")
    return body


def exchange_code(code: str, redirect_uri: str) -> dict[str, Any]:
    return _token_request({
        "grant_type": "authorization_code",
        "code": code,
        "redirect_uri": redirect_uri,
        "client_id": client_id(),
        "client_secret": client_secret(),
    })


def refresh_token(refresh: str) -> dict[str, Any]:
    return _token_request({
        "grant_type": "refresh_token",
        "refresh_token": refresh,
        "client_id": client_id(),
        "client_secret": client_secret(),
    })


def fetch_profile(token: str) -> dict[str, str]:
    response = requests.get(USERINFO_URL, headers={"Authorization": f"Bearer {token}"}, timeout=20)
    if response.status_code != 200:
        raise ValueError("LinkedIn profile lookup failed")
    data = response.json()
    name = data.get("name") or " ".join(x for x in [data.get("given_name"), data.get("family_name")] if x).strip() or "LinkedIn account"
    sub = str(data.get("sub") or "")
    handle = data.get("email") or sub
    return {
        "display_name": name,
        "handle": handle,
        "external_id": person_urn(sub) or handle or name,
        "avatar_url": data.get("picture") or "",
    }


def _headers(token: str) -> dict[str, str]:
    return {
        "Authorization": f"Bearer {token}",
        "LinkedIn-Version": VERSION,
        "X-Restli-Protocol-Version": "2.0.0",
        "Content-Type": "application/json",
    }


def first_url(text: str) -> str:
    match = URL_RE.search(text or "")
    return match.group(0).rstrip(").,]") if match else ""


def post_payload(author: str, text: str, image_urns: list[str] | None = None, article_url: str = "") -> dict[str, Any]:
    payload: dict[str, Any] = {
        "author": author,
        "commentary": text,
        "visibility": "PUBLIC",
        "distribution": {
            "feedDistribution": "MAIN_FEED",
            "targetEntities": [],
            "thirdPartyDistributionChannels": [],
        },
        "lifecycleState": "PUBLISHED",
        "isReshareDisabledByAuthor": False,
    }
    images = [urn for urn in (image_urns or []) if urn]
    if len(images) == 1:
        payload["content"] = {"media": {"id": images[0], "altText": text[:120] or "Image"}}
    elif len(images) > 1:
        payload["content"] = {"multiImage": {"images": [{"id": urn} for urn in images]}}
    elif article_url:
        payload["content"] = {"article": {"source": article_url, "title": (text.splitlines() or ["Shared link"])[0][:200]}}
    return payload


def upload_image(token: str, owner: str, data: bytes, content_type: str) -> str:
    init = requests.post(
        f"{IMAGES_URL}?action=initializeUpload",
        headers=_headers(token),
        json={"initializeUploadRequest": {"owner": owner}},
        timeout=30,
    )
    if init.status_code not in (200, 201):
        raise ValueError(f"LinkedIn image upload could not start ({init.status_code})")
    value = (init.json() or {}).get("value") or {}
    upload_url = value.get("uploadUrl") or ""
    image_urn = value.get("image") or ""
    if not upload_url or not image_urn:
        raise ValueError("LinkedIn did not return an image upload URL")
    put = requests.put(
        upload_url,
        data=data,
        headers={"Authorization": f"Bearer {token}", "Content-Type": content_type or "application/octet-stream"},
        timeout=60,
    )
    if put.status_code not in (200, 201):
        raise ValueError(f"LinkedIn rejected the image upload ({put.status_code})")
    return image_urn


def publish(token: str, author: str, text: str, media: list[dict] | None = None) -> str:
    owner = person_urn(author)
    if not owner:
        raise ValueError("LinkedIn member id is missing. Reconnect the account.")
    images = [m for m in (media or []) if m.get("kind") != "video"]
    videos = [m for m in (media or []) if m.get("kind") == "video"]
    if videos:
        raise ValueError("LinkedIn video publishing is not available with the current member scopes. Attach an image or post text.")
    urns = [upload_image(token, owner, m["data"], m.get("content_type") or "image/jpeg") for m in images]
    payload = post_payload(owner, text, urns, "" if urns else first_url(text))
    response = requests.post(POSTS_URL, headers=_headers(token), json=payload, timeout=30)
    if response.status_code not in (200, 201):
        detail = ""
        try:
            detail = (response.json() or {}).get("message") or ""
        except Exception:
            detail = ""
        raise ValueError(detail or f"LinkedIn rejected the post ({response.status_code})")
    post_id = response.headers.get("x-restli-id") or (response.json() or {}).get("id") or ""
    if post_id:
        return f"https://www.linkedin.com/feed/update/{post_id}"
    return "https://www.linkedin.com/feed/"


COMMUNITY_NOTE = (
    "LinkedIn live feed reads, likes, and comments need Community Management API partner access. "
    "The current OpenID Connect and Share on LinkedIn scopes can publish, but they cannot discover other members’ posts or engage from Viral Library."
)


def _raise_linkedin(response: requests.Response, fallback: str) -> None:
    if response.status_code in (401, 403):
        raise PermissionError(COMMUNITY_NOTE)
    if response.status_code == 429:
        raise TimeoutError("LinkedIn rate limit. Try again shortly.")
    if response.status_code >= 400:
        detail = ""
        try:
            detail = (response.json() or {}).get("message") or ""
        except Exception:
            detail = ""
        raise ValueError(detail or fallback)


def normalize_post(item: dict, source: str, author_name: str = "", followers: int = 0) -> dict | None:
    post_id = str(item.get("id") or "").strip()
    text = (item.get("commentary") or item.get("text") or "").strip()
    if not post_id or not text:
        return None
    stats = item.get("socialDetail") or item.get("totalShareStatistics") or {}
    likes = int(stats.get("likeCount") or stats.get("like_count") or 0)
    comments = int(stats.get("commentCount") or stats.get("comment_count") or 0)
    shares = int(stats.get("shareCount") or stats.get("share_count") or 0)
    views = int(stats.get("impressionCount") or stats.get("viewCount") or 0) or max(likes * 25 + shares * 50 + comments * 10, likes)
    return {
        "external_id": post_id,
        "cid": post_id,
        "platform": "linkedin",
        "author_name": author_name or "LinkedIn account",
        "author_handle": author_name or "",
        "followers": int(followers or 0),
        "text": text,
        "url": f"https://www.linkedin.com/feed/update/{post_id}",
        "views": views,
        "likes": likes,
        "reposts": shares,
        "replies": comments,
        "format": "story",
        "posted_at": "",
        "media": [],
        "source": source,
    }


def list_member_posts(token: str, author: str, pages: int = 1, source: str = "linkedin_following", author_name: str = "") -> list[dict]:
    owner = person_urn(author)
    if not owner:
        raise ValueError("LinkedIn member id is missing. Reconnect the account.")
    response = requests.get(
        POSTS_URL,
        headers=_headers(token),
        params={"q": "author", "author": owner, "count": min(20, 10 * max(1, pages)), "sortBy": "LAST_MODIFIED"},
        timeout=25,
    )
    _raise_linkedin(response, "LinkedIn posts could not be loaded")
    out = []
    for item in (response.json() or {}).get("elements") or []:
        normalized = normalize_post(item, source, author_name=author_name)
        if normalized:
            out.append(normalized)
    return out


def list_trending(token: str, author: str, pages: int = 1, author_name: str = "") -> list[dict]:
    return [{**post, "source": "linkedin_trending"} for post in list_member_posts(token, author, pages=pages, source="linkedin_trending", author_name=author_name)]


def search_posts(token: str, query: str, pages: int = 1) -> list[dict]:
    raise PermissionError(COMMUNITY_NOTE)


def like_post(token: str, post_urn: str) -> None:
    raise PermissionError(COMMUNITY_NOTE)


def comment_on_post(token: str, post_urn: str, text: str) -> str:
    raise PermissionError(COMMUNITY_NOTE)
