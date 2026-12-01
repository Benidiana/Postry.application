"""OAuth token exchange + profile lookup for non-X channels."""
from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlencode

import requests

from platforms import PLATFORMS


def _env(name: str) -> str:
    return (os.environ.get(name) or "").strip()


def expiry_from_seconds(seconds: int | float | None) -> str:
    if not seconds:
        return ""
    return (datetime.now(timezone.utc) + timedelta(seconds=int(seconds))).isoformat()


def authorize_params(platform: str, redirect_uri: str, state: str) -> dict[str, str]:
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
    if platform == "tiktok":
        # TikTok uses client_key naming in the authorize URL.
        params = {
            "client_key": client_id,
            "response_type": "code",
            "scope": p["scope"],
            "redirect_uri": redirect_uri,
            "state": state,
        }
    if platform in ("instagram", "facebook"):
        params["scope"] = p["scope"].replace(",", " ")
    return params


def authorize_url(platform: str, redirect_uri: str, state: str) -> str:
    p = PLATFORMS[platform]
    return f"{p['auth_url']}?{urlencode(authorize_params(platform, redirect_uri, state))}"


def exchange_code(platform: str, code: str, redirect_uri: str) -> dict[str, Any]:
    p = PLATFORMS[platform]
    client_id = _env(p["env"][0])
    client_secret = _env(p["env"][1])
    if platform == "tiktok":
        response = requests.post(
            p["token_url"],
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            data={
                "client_key": client_id,
                "client_secret": client_secret,
                "code": code,
                "grant_type": "authorization_code",
                "redirect_uri": redirect_uri,
            },
            timeout=25,
        )
        if response.status_code != 200:
            raise ValueError(f"TikTok token exchange failed ({response.status_code})")
        body = response.json()
        data = body.get("data") or body
        if not data.get("access_token"):
            raise ValueError("TikTok did not return an access token")
        return data

    if platform == "threads":
        response = requests.post(
            p["token_url"],
            params={
                "client_id": client_id,
                "client_secret": client_secret,
                "grant_type": "authorization_code",
                "redirect_uri": redirect_uri,
                "code": code,
            },
            timeout=25,
        )
        if response.status_code != 200:
            raise ValueError(f"Threads token exchange failed ({response.status_code})")
        tok = response.json()
        # Short-lived → long-lived when possible.
        if tok.get("access_token"):
            long = requests.get(
                "https://graph.threads.net/access_token",
                params={
                    "grant_type": "th_exchange_token",
                    "client_secret": client_secret,
                    "access_token": tok["access_token"],
                },
                timeout=25,
            )
            if long.status_code == 200 and long.json().get("access_token"):
                tok = {**tok, **long.json()}
        return tok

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
    tok = response.json()

    # Meta short-lived user token → long-lived.
    if platform in ("instagram", "facebook") and tok.get("access_token"):
        long = requests.get(
            "https://graph.facebook.com/v19.0/oauth/access_token",
            params={
                "grant_type": "fb_exchange_token",
                "client_id": client_id,
                "client_secret": client_secret,
                "fb_exchange_token": tok["access_token"],
            },
            timeout=25,
        )
        if long.status_code == 200 and long.json().get("access_token"):
            tok = {**tok, **long.json()}
    return tok


def fetch_profile(platform: str, token: str) -> dict[str, str]:
    """Return display_name, handle, external_id, avatar_url for the connected account."""
    if platform == "linkedin":
        response = requests.get(
            "https://api.linkedin.com/v2/userinfo",
            headers={"Authorization": f"Bearer {token}"},
            timeout=20,
        )
        if response.status_code != 200:
            raise ValueError("LinkedIn profile lookup failed")
        data = response.json()
        name = data.get("name") or " ".join(x for x in [data.get("given_name"), data.get("family_name")] if x).strip() or "LinkedIn account"
        handle = data.get("email") or data.get("sub") or ""
        return {
            "display_name": name,
            "handle": handle,
            "external_id": str(data.get("sub") or handle or name),
            "avatar_url": data.get("picture") or "",
        }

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

    if platform == "threads":
        response = requests.get(
            "https://graph.threads.net/v1.0/me",
            params={"fields": "id,username,name,threads_profile_picture_url", "access_token": token},
            timeout=20,
        )
        if response.status_code != 200:
            raise ValueError("Threads profile lookup failed")
        data = response.json()
        username = data.get("username") or ""
        return {
            "display_name": data.get("name") or username or "Threads account",
            "handle": f"@{username}" if username else "",
            "external_id": str(data.get("id") or username),
            "avatar_url": data.get("threads_profile_picture_url") or "",
        }

    if platform == "tiktok":
        response = requests.get(
            "https://open.tiktokapis.com/v2/user/info/",
            headers={"Authorization": f"Bearer {token}"},
            params={"fields": "open_id,display_name,avatar_url,username"},
            timeout=20,
        )
        if response.status_code != 200:
            raise ValueError("TikTok profile lookup failed")
        data = (response.json().get("data") or {}).get("user") or response.json().get("data") or {}
        username = data.get("username") or ""
        return {
            "display_name": data.get("display_name") or username or "TikTok account",
            "handle": f"@{username}" if username else "",
            "external_id": str(data.get("open_id") or username),
            "avatar_url": data.get("avatar_url") or "",
        }

    if platform in ("instagram", "facebook"):
        pages = requests.get(
            "https://graph.facebook.com/v19.0/me/accounts",
            params={"fields": "id,name,access_token,instagram_business_account{id,username,name,profile_picture_url}", "access_token": token},
            timeout=25,
        )
        if pages.status_code != 200:
            raise ValueError(f"{PLATFORMS[platform]['name']} page lookup failed")
        page_list = pages.json().get("data") or []
        if not page_list:
            raise ValueError(f"No Facebook Pages found for this {PLATFORMS[platform]['name']} login. Link a Page first.")

        if platform == "facebook":
            page = page_list[0]
            return {
                "display_name": page.get("name") or "Facebook Page",
                "handle": page.get("name") or "",
                "external_id": str(page.get("id")),
                "avatar_url": "",
                "page_access_token": page.get("access_token") or token,
            }

        # Instagram: first page that has an IG business account.
        for page in page_list:
            ig = page.get("instagram_business_account") or {}
            if not ig.get("id"):
                continue
            return {
                "display_name": ig.get("name") or ig.get("username") or "Instagram account",
                "handle": f"@{ig['username']}" if ig.get("username") else "",
                "external_id": str(ig["id"]),
                "avatar_url": ig.get("profile_picture_url") or "",
                "page_access_token": page.get("access_token") or token,
            }
        raise ValueError("No Instagram Business account linked to your Facebook Pages.")

    raise ValueError(f"Unsupported platform: {platform}")
