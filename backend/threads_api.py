"""Threads OAuth, publishing, replies, and token refresh."""
from __future__ import annotations

import os
import time
from typing import Any
from urllib.parse import urlencode

import requests

AUTH_URL = "https://threads.net/oauth/authorize"
TOKEN_URL = "https://graph.threads.net/oauth/access_token"
GRAPH = "https://graph.threads.net/v1.0"
SCOPE = "threads_basic,threads_content_publish,threads_manage_replies,threads_read_replies"


def client_id() -> str:
    return (os.environ.get("THREADS_APP_ID") or "").strip()


def client_secret() -> str:
    return (os.environ.get("THREADS_APP_SECRET") or "").strip()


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


def exchange_code(code: str, redirect_uri: str) -> dict[str, Any]:
    response = requests.post(
        TOKEN_URL,
        params={
            "client_id": client_id(),
            "client_secret": client_secret(),
            "grant_type": "authorization_code",
            "redirect_uri": redirect_uri,
            "code": code,
        },
        timeout=25,
    )
    if response.status_code != 200 or not response.json().get("access_token"):
        raise ValueError("Threads token exchange failed")
    tok = response.json()
    long = requests.get(
        "https://graph.threads.net/access_token",
        params={
            "grant_type": "th_exchange_token",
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
        "https://graph.threads.net/refresh_access_token",
        params={"grant_type": "th_refresh_token", "access_token": access_token},
        timeout=25,
    )
    if response.status_code != 200 or not response.json().get("access_token"):
        raise PermissionError("Threads needs to be reconnected.")
    return response.json()


def fetch_profile(token: str) -> dict[str, str]:
    response = requests.get(
        f"{GRAPH}/me",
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


def container_payload(text: str, media: dict | None = None, reply_to: str = "") -> dict[str, str]:
    payload = {"text": text}
    if reply_to:
        payload["reply_to_id"] = reply_to
    if not media:
        payload["media_type"] = "TEXT"
        return payload
    if media.get("kind") == "video":
        payload["media_type"] = "VIDEO"
        payload["video_url"] = media["url"]
    else:
        payload["media_type"] = "IMAGE"
        payload["image_url"] = media["url"]
    return payload


def _wait_ready(container_id: str, token: str, attempts: int = 10) -> None:
    for _ in range(attempts):
        response = requests.get(
            f"{GRAPH}/{container_id}",
            params={"fields": "status", "access_token": token},
            timeout=20,
        )
        status = (response.json() or {}).get("status") if response.status_code == 200 else ""
        if status in ("FINISHED", "PUBLISHED"):
            return
        if status in ("ERROR", "EXPIRED"):
            raise ValueError("Threads could not process the attached media.")
        time.sleep(2)


def publish(token: str, user_id: str, text: str, media: list[dict] | None = None, reply_to: str = "") -> str:
    if not user_id:
        raise ValueError("Threads user id is missing. Reconnect the account.")
    first = (media or [None])[0]
    created = requests.post(
        f"{GRAPH}/{user_id}/threads",
        data={**container_payload(text, first, reply_to), "access_token": token},
        timeout=40,
    )
    if created.status_code != 200 or not created.json().get("id"):
        raise ValueError("Threads could not create the post")
    container_id = str(created.json()["id"])
    if first:
        _wait_ready(container_id, token)
    published = requests.post(
        f"{GRAPH}/{user_id}/threads_publish",
        data={"creation_id": container_id, "access_token": token},
        timeout=40,
    )
    if published.status_code != 200 or not published.json().get("id"):
        raise ValueError("Threads could not publish the post")
    thread_id = str(published.json()["id"])
    permalink = requests.get(
        f"{GRAPH}/{thread_id}",
        params={"fields": "permalink", "access_token": token},
        timeout=20,
    )
    if permalink.status_code == 200 and permalink.json().get("permalink"):
        return permalink.json()["permalink"]
    return thread_id


def list_replies(token: str, user_id: str) -> list[dict[str, str]]:
    threads = requests.get(
        f"{GRAPH}/{user_id}/threads",
        params={"fields": "id,text,timestamp", "access_token": token, "limit": 8},
        timeout=25,
    )
    if threads.status_code != 200:
        raise ValueError("Threads posts could not be loaded")
    items = []
    for thread in threads.json().get("data") or []:
        replies = requests.get(
            f"{GRAPH}/{thread['id']}/replies",
            params={"fields": "id,text,username,timestamp", "access_token": token},
            timeout=20,
        )
        if replies.status_code != 200:
            continue
        for reply in replies.json().get("data") or []:
            username = reply.get("username") or "threads"
            items.append({
                "external_id": str(reply.get("id") or ""),
                "cid": str(thread.get("id") or ""),
                "kind": "reply",
                "author_name": username,
                "author_handle": f"@{username}",
                "text": reply.get("text") or "",
                "created_at": reply.get("timestamp") or "",
            })
    return [item for item in items if item["external_id"] and item["text"]]


def reply_to(token: str, user_id: str, reply_id: str, text: str) -> str:
    return publish(token, user_id, text, [], reply_to=reply_id)
