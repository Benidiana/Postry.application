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
VERSION = os.environ.get("LINKEDIN_API_VERSION", "202411")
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
