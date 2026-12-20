"""OAuth token exchange + profile lookup for non-X channels."""
from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlencode

import requests

import facebook_api
import instagram_api
import linkedin_api
import threads_api
import tiktok_api
from platforms import PLATFORMS


def _env(name: str) -> str:
    return (os.environ.get(name) or "").strip()


def expiry_from_seconds(seconds: int | float | None) -> str:
    if not seconds:
        return ""
    return (datetime.now(timezone.utc) + timedelta(seconds=int(seconds))).isoformat()


def authorize_params(platform: str, redirect_uri: str, state: str, verifier: str = "") -> dict[str, str]:
    if platform == "linkedin":
        return linkedin_api.authorize_params(redirect_uri, state)
    if platform == "instagram":
        return instagram_api.authorize_params(redirect_uri, state)
    if platform == "facebook":
        return facebook_api.authorize_params(redirect_uri, state)
    if platform == "threads":
        return threads_api.authorize_params(redirect_uri, state)
    if platform == "tiktok":
        return tiktok_api.authorize_params(redirect_uri, state, verifier)
    p = PLATFORMS[platform]
    client_id = _env(p["env"][0])
    params: dict[str, str] = {
        "response_type": "code",
        "client_id": client_id,
        "redirect_uri": redirect_uri,
        "scope": p["scope"],
        "state": state,
    }
    if platform == "youtube":
        params["access_type"] = "offline"
        params["prompt"] = "consent"
        params["include_granted_scopes"] = "true"
    return params


def authorize_url(platform: str, redirect_uri: str, state: str, verifier: str = "") -> str:
    if platform == "linkedin":
        return linkedin_api.authorize_url(redirect_uri, state)
    if platform == "instagram":
        return instagram_api.authorize_url(redirect_uri, state)
    if platform == "facebook":
        return facebook_api.authorize_url(redirect_uri, state)
    if platform == "threads":
        return threads_api.authorize_url(redirect_uri, state)
    if platform == "tiktok":
        return tiktok_api.authorize_url(redirect_uri, state, verifier)
    p = PLATFORMS[platform]
    return f"{p['auth_url']}?{urlencode(authorize_params(platform, redirect_uri, state, verifier))}"


def exchange_code(platform: str, code: str, redirect_uri: str, verifier: str = "") -> dict[str, Any]:
    if platform == "linkedin":
        return linkedin_api.exchange_code(code, redirect_uri)
    if platform == "instagram":
        return instagram_api.exchange_code(code, redirect_uri)
    if platform == "facebook":
        return facebook_api.exchange_code(code, redirect_uri)
    if platform == "threads":
        return threads_api.exchange_code(code, redirect_uri)
    if platform == "tiktok":
        return tiktok_api.exchange_code(code, redirect_uri, verifier)
    p = PLATFORMS[platform]
    client_id = _env(p["env"][0])
    client_secret = _env(p["env"][1])
    data = {
        "grant_type": "authorization_code",
        "code": code,
        "redirect_uri": redirect_uri,
        "client_id": client_id,
        "client_secret": client_secret,
    }
    response = requests.post(p["token_url"], data=data, timeout=25)
    if response.status_code != 200:
        raise ValueError(f"{p['name']} token exchange failed ({response.status_code})")
    return response.json()


def fetch_profile(platform: str, token: str) -> dict[str, str]:
    """Return display_name, handle, external_id, avatar_url for the connected account."""
    if platform == "linkedin":
        return linkedin_api.fetch_profile(token)
    if platform == "instagram":
        return instagram_api.fetch_profile(token)
    if platform == "facebook":
        return facebook_api.fetch_profile(token)
    if platform == "threads":
        return threads_api.fetch_profile(token)
    if platform == "tiktok":
        return tiktok_api.fetch_profile(token)
    if platform == "youtube":
        response = requests.get(
            "https://www.googleapis.com/oauth2/v3/userinfo",
            headers={"Authorization": f"Bearer {token}"},
            timeout=20,
        )
        if response.status_code != 200:
            raise ValueError("Google profile lookup failed")
        data = response.json()
        channel = requests.get(
            "https://www.googleapis.com/youtube/v3/channels",
            headers={"Authorization": f"Bearer {token}"},
            params={"part": "snippet", "mine": "true"},
            timeout=20,
        )
        handle = data.get("email") or data.get("sub") or ""
        display = data.get("name") or "YouTube account"
        external = str(data.get("sub") or handle)
        avatar = data.get("picture") or ""
        if channel.status_code == 200:
            items = (channel.json().get("items") or [])
            if items:
                sn = items[0].get("snippet") or {}
                display = sn.get("title") or display
                handle = sn.get("customUrl") or handle
                external = items[0].get("id") or external
                thumbs = sn.get("thumbnails") or {}
                avatar = ((thumbs.get("default") or {}).get("url")) or avatar
        return {"display_name": display, "handle": handle, "external_id": external, "avatar_url": avatar}

    raise ValueError(f"Unsupported platform: {platform}")
