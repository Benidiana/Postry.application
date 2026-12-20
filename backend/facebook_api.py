"""Facebook Page OAuth, publishing, comments, and token refresh."""
from __future__ import annotations

import os
from typing import Any
from urllib.parse import urlencode

import requests

GRAPH = "https://graph.facebook.com/v19.0"
AUTH_URL = "https://www.facebook.com/v19.0/dialog/oauth"
TOKEN_URL = f"{GRAPH}/oauth/access_token"
SCOPE = "pages_manage_posts,pages_read_engagement,pages_show_list,pages_manage_engagement,business_management"


def client_id() -> str:
    return (os.environ.get("META_APP_ID") or "").strip()


def client_secret() -> str:
    return (os.environ.get("META_APP_SECRET") or "").strip()


def authorize_params(redirect_uri: str, state: str) -> dict[str, str]:
    return {
        "response_type": "code",
        "client_id": client_id(),
        "redirect_uri": redirect_uri,
        "scope": SCOPE.replace(",", " "),
        "state": state,
    }


def authorize_url(redirect_uri: str, state: str) -> str:
    return f"{AUTH_URL}?{urlencode(authorize_params(redirect_uri, state))}"


def exchange_code(code: str, redirect_uri: str) -> dict[str, Any]:
    response = requests.post(
        TOKEN_URL,
        data={
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": redirect_uri,
            "client_id": client_id(),
            "client_secret": client_secret(),
        },
        timeout=25,
    )
    if response.status_code != 200 or not response.json().get("access_token"):
        raise ValueError("Facebook token exchange failed")
    tok = response.json()
    long = requests.get(
        TOKEN_URL,
        params={
            "grant_type": "fb_exchange_token",
            "client_id": client_id(),
            "client_secret": client_secret(),
            "fb_exchange_token": tok["access_token"],
        },
        timeout=25,
    )
    if long.status_code == 200 and long.json().get("access_token"):
        tok = {**tok, **long.json()}
    return tok


def refresh_token(access_token: str) -> dict[str, Any]:
    response = requests.get(
        TOKEN_URL,
        params={
            "grant_type": "fb_exchange_token",
            "client_id": client_id(),
            "client_secret": client_secret(),
            "fb_exchange_token": access_token,
        },
        timeout=25,
    )
    if response.status_code != 200 or not response.json().get("access_token"):
        raise PermissionError("Facebook needs to be reconnected.")
    return response.json()


def fetch_profile(token: str) -> dict[str, str]:
    pages = requests.get(
        f"{GRAPH}/me/accounts",
        params={"fields": "id,name,access_token,picture{url}", "access_token": token},
        timeout=25,
    )
    if pages.status_code != 200:
        raise ValueError("Facebook page lookup failed")
    page_list = pages.json().get("data") or []
    if not page_list:
        raise ValueError("No Facebook Pages found for this login. Link a Page first.")
    page = page_list[0]
    picture = ((page.get("picture") or {}).get("data") or {}).get("url") or ""
    return {
        "display_name": page.get("name") or "Facebook Page",
        "handle": page.get("name") or "",
        "external_id": str(page.get("id")),
        "avatar_url": picture,
        "page_access_token": page.get("access_token") or token,
    }


def feed_payload(text: str) -> dict[str, str]:
    return {"message": text}


def publish(token: str, page_id: str, text: str, media: list[dict] | None = None) -> str:
    if not page_id:
        raise ValueError("Facebook Page id is missing. Reconnect the account.")
    items = media or []
    if items and items[0].get("kind") != "video":
        photo = items[0]
        response = requests.post(
            f"{GRAPH}/{page_id}/photos",
            data={"caption": text, "access_token": token},
            files={"source": (photo.get("filename") or "image", photo["data"], photo.get("content_type") or "image/jpeg")},
            timeout=60,
        )
    elif items and items[0].get("kind") == "video":
        video = items[0]
        response = requests.post(
            f"{GRAPH}/{page_id}/videos",
            data={"description": text, "access_token": token},
            files={"source": (video.get("filename") or "video", video["data"], video.get("content_type") or "video/mp4")},
            timeout=120,
        )
    else:
        response = requests.post(
            f"{GRAPH}/{page_id}/feed",
            data={**feed_payload(text), "access_token": token},
            timeout=30,
        )
    if response.status_code != 200 or not (response.json().get("id") or response.json().get("post_id")):
        raise ValueError("Facebook rejected the post")
    post_id = str(response.json().get("post_id") or response.json().get("id"))
    return f"https://www.facebook.com/{post_id}"


def list_comments(token: str, page_id: str) -> list[dict[str, str]]:
    response = requests.get(
        f"{GRAPH}/{page_id}/feed",
        params={"fields": "id,message,comments{id,message,from,created_time}", "access_token": token, "limit": 10},
        timeout=25,
    )
    if response.status_code != 200:
        raise ValueError("Facebook comments could not be loaded")
    items = []
    for post in response.json().get("data") or []:
        for comment in ((post.get("comments") or {}).get("data")) or []:
            author = comment.get("from") or {}
            items.append({
                "external_id": str(comment.get("id") or ""),
                "cid": str(post.get("id") or ""),
                "kind": "comment",
                "author_name": author.get("name") or "Someone",
                "author_handle": author.get("name") or "",
                "text": comment.get("message") or "",
                "created_at": comment.get("created_time") or "",
            })
    return [item for item in items if item["external_id"] and item["text"]]


def reply_comment(token: str, comment_id: str, text: str) -> str:
    response = requests.post(
        f"{GRAPH}/{comment_id}/comments",
        data={"message": text, "access_token": token},
        timeout=25,
    )
    if response.status_code != 200 or not response.json().get("id"):
        raise ValueError("Facebook rejected the reply")
    return str(response.json()["id"])
