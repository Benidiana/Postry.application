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
SCOPE = "threads_basic,threads_content_publish,threads_manage_replies,threads_read_replies,threads_keyword_search"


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
    raise TimeoutError("Threads is still processing the media. Try again shortly.")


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


THREAD_FIELDS = "id,text,timestamp,permalink,username,media_type,media_url,thumbnail_url,shortcode"
LIKE_NOTE = "Threads API has no public like endpoint, so Postry cannot like a thread from Viral Library."
SEARCH_NOTE = "Threads keyword search needs threads_keyword_search. Reconnect Threads after that permission is granted. Until then Postry searches the connected account’s threads."


def _graph_error(response: requests.Response, fallback: str) -> str:
    try:
        err = (response.json() or {}).get("error") or {}
        if isinstance(err, dict):
            return err.get("message") or fallback
        return str(err) or fallback
    except Exception:
        return fallback


def _raise_threads(response: requests.Response, fallback: str) -> None:
    if response.status_code in (401, 403):
        raise PermissionError(_graph_error(response, fallback) or "Threads needs to be reconnected.")
    if response.status_code == 429:
        raise TimeoutError("Threads rate limit. Try again shortly.")
    if response.status_code >= 400:
        raise ValueError(_graph_error(response, fallback))


def _thread_media(item: dict) -> list[dict]:
    media_type = (item.get("media_type") or "").upper()
    media_url = (item.get("media_url") or "").strip()
    thumb = (item.get("thumbnail_url") or "").strip()
    if media_type in ("VIDEO", "REELS") and (media_url or thumb):
        return [{"kind": "video", "url": media_url or thumb, "poster": thumb}]
    if media_url:
        return [{"kind": "image", "url": media_url, "poster": thumb}]
    if thumb:
        return [{"kind": "image", "url": thumb, "poster": thumb}]
    return []


def thread_insights(token: str, media_id: str) -> dict[str, int]:
    if not media_id:
        return {}
    response = requests.get(
        f"{GRAPH}/{media_id}/insights",
        params={"metric": "views,likes,replies,reposts,quotes", "access_token": token},
        timeout=20,
    )
    if response.status_code != 200:
        return {}
    out: dict[str, int] = {}
    for row in response.json().get("data") or []:
        name = row.get("name") or ""
        values = row.get("values") or []
        value = 0
        if values:
            value = int((values[0] or {}).get("value") or 0)
        elif row.get("total_value"):
            value = int((row.get("total_value") or {}).get("value") or 0)
        if name:
            out[name] = value
    return out


def normalize_thread(item: dict, source: str, insights: dict | None = None) -> dict | None:
    thread_id = str(item.get("id") or "").strip()
    text = (item.get("text") or "").strip()
    if not thread_id or not text:
        return None
    username = (item.get("username") or "").lstrip("@")
    stats = insights or {}
    likes = int(stats.get("likes") or item.get("like_count") or 0)
    replies = int(stats.get("replies") or item.get("reply_count") or 0)
    reposts = int(stats.get("reposts") or 0) + int(stats.get("quotes") or 0)
    views = int(stats.get("views") or 0) or max(likes * 25 + reposts * 50 + replies * 10, likes)
    permalink = item.get("permalink") or (f"https://www.threads.net/@{username}/post/{item.get('shortcode')}" if username and item.get("shortcode") else "")
    return {
        "external_id": thread_id,
        "cid": thread_id,
        "platform": "threads",
        "author_name": username or "Threads account",
        "author_handle": f"@{username}" if username else "",
        "followers": 0,
        "text": text,
        "url": permalink,
        "views": views,
        "likes": likes,
        "reposts": reposts,
        "replies": replies,
        "format": "story",
        "posted_at": item.get("timestamp") or "",
        "media": _thread_media(item),
        "source": source,
    }


def _hydrate_threads(token: str, items: list[dict], source: str) -> list[dict]:
    out = []
    for item in items:
        insights = {}
        try:
            insights = thread_insights(token, str(item.get("id") or ""))
        except Exception:
            insights = {}
        normalized = normalize_thread(item, source, insights)
        if normalized:
            out.append(normalized)
    return out


def list_user_threads(token: str, user_id: str, pages: int = 2, source: str = "threads_following") -> list[dict]:
    if not user_id:
        raise ValueError("Threads user id is missing. Reconnect the account.")
    out: list[dict] = []
    after = ""
    for _ in range(max(1, pages)):
        params = {"fields": THREAD_FIELDS, "access_token": token, "limit": 25}
        if after:
            params["after"] = after
        response = requests.get(f"{GRAPH}/{user_id}/threads", params=params, timeout=25)
        _raise_threads(response, "Threads posts could not be loaded")
        body = response.json()
        out.extend(_hydrate_threads(token, body.get("data") or [], source))
        after = ((body.get("paging") or {}).get("cursors") or {}).get("after") or ""
        if not after:
            break
    return out


def keyword_search(token: str, query: str, pages: int = 1, source: str = "threads_search") -> list[dict]:
    q = (query or "").strip()
    if not q:
        raise ValueError("Add a Threads search query.")
    out: list[dict] = []
    after = ""
    for _ in range(max(1, pages)):
        params = {
            "q": q,
            "search_type": "TOP",
            "fields": THREAD_FIELDS,
            "access_token": token,
            "limit": 25,
        }
        if after:
            params["after"] = after
        response = requests.get(f"{GRAPH}/keyword_search", params=params, timeout=25)
        if response.status_code in (400, 403):
            raise PermissionError(SEARCH_NOTE)
        _raise_threads(response, "Threads keyword search failed")
        body = response.json()
        out.extend(_hydrate_threads(token, body.get("data") or [], source))
        after = ((body.get("paging") or {}).get("cursors") or {}).get("after") or ""
        if not after:
            break
    return out


def lookup_profile(token: str, username: str) -> dict | None:
    handle = (username or "").strip().lstrip("@")
    if not handle:
        return None
    response = requests.get(
        f"{GRAPH}/profile_lookup",
        params={"username": handle, "fields": "id,username,name,threads_profile_picture_url", "access_token": token},
        timeout=20,
    )
    if response.status_code != 200:
        return None
    data = response.json() or {}
    user_id = str(data.get("id") or "")
    if not user_id:
        return None
    uname = data.get("username") or handle
    return {
        "id": user_id,
        "name": data.get("name") or uname,
        "username": uname,
        "handle": f"@{uname}",
        "followers": 0,
    }


def discover_publisher(token: str, publisher: str, pages: int = 1, fallback_user_id: str = "") -> tuple[list[dict], dict]:
    profile = lookup_profile(token, publisher)
    if profile:
        posts = list_user_threads(token, profile["id"], pages=pages, source="threads_author")
        return posts, profile
    if fallback_user_id:
        posts = list_user_threads(token, fallback_user_id, pages=pages, source="threads_author")
        needle = (publisher or "").strip().lstrip("@").lower()
        if needle:
            posts = [p for p in posts if needle in (p.get("author_handle") or "").lower() or needle in (p.get("author_name") or "").lower()]
        return posts, {"id": fallback_user_id, "name": publisher, "username": publisher, "handle": publisher, "followers": 0}
    raise ValueError("Threads publisher lookup needs profile discovery permission. Search the connected account’s threads instead.")


def list_trending(token: str, user_id: str, pages: int = 1) -> list[dict]:
    posts: list[dict] = []
    try:
        posts.extend(list_user_threads(token, user_id, pages=max(1, pages), source="threads_trending"))
    except Exception:
        pass
    for seed in ("startup", "marketing", "AI", "creator"):
        try:
            posts.extend(keyword_search(token, seed, pages=1, source="threads_trending"))
        except Exception:
            continue
    seen, out = set(), []
    for post in posts:
        eid = post.get("external_id")
        if not eid or eid in seen:
            continue
        seen.add(eid)
        out.append({**post, "source": "threads_trending"})
    return out
