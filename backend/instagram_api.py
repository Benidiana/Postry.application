"""Instagram Business Login, Graph publishing, comments, and token refresh."""
from __future__ import annotations

import os
import time
from typing import Any
from urllib.parse import urlencode

import requests

AUTH_URL = "https://www.instagram.com/oauth/authorize"
TOKEN_URL = "https://api.instagram.com/oauth/access_token"
GRAPH = "https://graph.instagram.com"
SCOPE = "instagram_business_basic,instagram_business_content_publish,instagram_business_manage_comments"


def client_id() -> str:
    return (os.environ.get("INSTAGRAM_CLIENT_ID") or "").strip()


def client_secret() -> str:
    return (os.environ.get("INSTAGRAM_CLIENT_SECRET") or "").strip()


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


def _unwrap_token(body: dict[str, Any]) -> dict[str, Any]:
    if isinstance(body.get("data"), list) and body["data"]:
        return body["data"][0]
    return body


def exchange_code(code: str, redirect_uri: str) -> dict[str, Any]:
    response = requests.post(
        TOKEN_URL,
        data={
            "client_id": client_id(),
            "client_secret": client_secret(),
            "grant_type": "authorization_code",
            "redirect_uri": redirect_uri,
            "code": code,
        },
        timeout=25,
    )
    if response.status_code != 200:
        raise ValueError(f"Instagram token exchange failed ({response.status_code})")
    tok = _unwrap_token(response.json())
    if not tok.get("access_token"):
        raise ValueError("Instagram did not return an access token")
    long = requests.get(
        f"{GRAPH}/access_token",
        params={
            "grant_type": "ig_exchange_token",
            "client_secret": client_secret(),
            "access_token": tok["access_token"],
        },
        timeout=25,
    )
    if long.status_code == 200 and long.json().get("access_token"):
        tok = {**tok, **long.json()}
    return tok


def refresh_token(access_token: str) -> dict[str, Any]:
    response = requests.get(
        f"{GRAPH}/refresh_access_token",
        params={"grant_type": "ig_refresh_token", "access_token": access_token},
        timeout=25,
    )
    if response.status_code != 200 or not response.json().get("access_token"):
        raise PermissionError("Instagram needs to be reconnected.")
    return response.json()


def fetch_profile(token: str) -> dict[str, str]:
    response = requests.get(
        f"{GRAPH}/v21.0/me",
        params={"fields": "user_id,username,name,profile_picture_url", "access_token": token},
        timeout=20,
    )
    if response.status_code != 200:
        raise ValueError("Instagram profile lookup failed")
    data = response.json()
    user_id = str(data.get("user_id") or data.get("id") or "")
    username = data.get("username") or ""
    if not user_id:
        raise ValueError("Instagram did not return a user id")
    return {
        "display_name": data.get("name") or username or "Instagram account",
        "handle": f"@{username}" if username else "",
        "external_id": user_id,
        "avatar_url": data.get("profile_picture_url") or "",
    }


def container_payload(caption: str, media: dict, *, carousel_item: bool = False) -> dict[str, str]:
    kind = media.get("kind") or "image"
    payload = {"caption": caption} if not carousel_item else {}
    if kind == "video":
        payload["media_type"] = "REELS" if not carousel_item else "VIDEO"
        payload["video_url"] = media["url"]
    else:
        payload["image_url"] = media["url"]
        if carousel_item:
            payload["is_carousel_item"] = "true"
    if carousel_item:
        payload["is_carousel_item"] = "true"
    return payload


def _graph_error(response: requests.Response, fallback: str) -> str:
    try:
        err = (response.json() or {}).get("error") or {}
        return err.get("message") or fallback
    except Exception:
        return fallback


def _create_container(user_id: str, token: str, payload: dict[str, str]) -> str:
    response = requests.post(
        f"{GRAPH}/v21.0/{user_id}/media",
        data={**payload, "access_token": token},
        timeout=40,
    )
    if response.status_code != 200 or not response.json().get("id"):
        raise ValueError(_graph_error(response, "Instagram could not create the media container"))
    return str(response.json()["id"])


def _wait_ready(container_id: str, token: str, attempts: int = 12) -> None:
    for _ in range(attempts):
        response = requests.get(
            f"{GRAPH}/v21.0/{container_id}",
            params={"fields": "status_code", "access_token": token},
            timeout=20,
        )
        status = (response.json() or {}).get("status_code") if response.status_code == 200 else ""
        if status in ("FINISHED", "PUBLISHED"):
            return
        if status in ("ERROR", "EXPIRED"):
            raise ValueError("Instagram could not process the attached media.")
        time.sleep(2)
    raise TimeoutError("Instagram is still processing the media. Try again shortly.")


def publish(token: str, user_id: str, caption: str, media: list[dict]) -> str:
    if not media:
        raise ValueError("Instagram requires an image or video.")
    if not user_id:
        raise ValueError("Instagram user id is missing. Reconnect the account.")
    if len(media) == 1:
        container_id = _create_container(user_id, token, container_payload(caption, media[0]))
        if media[0].get("kind") == "video":
            _wait_ready(container_id, token)
    else:
        children = []
        for item in media[:10]:
            child = _create_container(user_id, token, container_payload(caption, item, carousel_item=True))
            if item.get("kind") == "video":
                _wait_ready(child, token)
            children.append(child)
        container_id = _create_container(user_id, token, {
            "media_type": "CAROUSEL",
            "children": ",".join(children),
            "caption": caption,
        })
        _wait_ready(container_id, token)
    published = requests.post(
        f"{GRAPH}/v21.0/{user_id}/media_publish",
        data={"creation_id": container_id, "access_token": token},
        timeout=40,
    )
    if published.status_code != 200 or not published.json().get("id"):
        raise ValueError(_graph_error(published, "Instagram could not publish the post"))
    media_id = str(published.json()["id"])
    permalink = requests.get(
        f"{GRAPH}/v21.0/{media_id}",
        params={"fields": "permalink", "access_token": token},
        timeout=20,
    )
    if permalink.status_code == 200 and permalink.json().get("permalink"):
        return permalink.json()["permalink"]
    return media_id


def list_comments(token: str, user_id: str) -> list[dict[str, str]]:
    response = requests.get(
        f"{GRAPH}/v21.0/{user_id}/media",
        params={
            "fields": "id,caption,comments{id,text,username,timestamp}",
            "access_token": token,
            "limit": 12,
        },
        timeout=25,
    )
    if response.status_code != 200:
        raise ValueError(_graph_error(response, "Instagram comments could not be loaded"))
    items = []
    for media in response.json().get("data") or []:
        comments = ((media.get("comments") or {}).get("data")) or []
        for comment in comments:
            username = comment.get("username") or "instagram"
            items.append({
                "external_id": str(comment.get("id") or ""),
                "cid": str(media.get("id") or ""),
                "kind": "comment",
                "author_name": username,
                "author_handle": f"@{username}",
                "text": comment.get("text") or "",
                "created_at": comment.get("timestamp") or "",
            })
    return [item for item in items if item["external_id"] and item["text"]]


def reply_comment(token: str, comment_id: str, text: str) -> str:
    response = requests.post(
        f"{GRAPH}/v21.0/{comment_id}/replies",
        data={"message": text, "access_token": token},
        timeout=25,
    )
    if response.status_code != 200 or not response.json().get("id"):
        raise ValueError(_graph_error(response, "Instagram rejected the reply"))
    return str(response.json()["id"])
