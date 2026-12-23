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
        "scope": SCOPE,
        "state": state,
        "force_reauth": "true",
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
        raise ValueError(_graph_error(response, f"Instagram token exchange failed ({response.status_code})"))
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
    if long.status_code != 200 or not long.json().get("access_token"):
        raise ValueError(_graph_error(long, "Instagram long-lived token exchange failed. Reconnect the account."))
    return {**tok, **long.json()}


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


LIKE_NOTE = "Instagram’s API does not offer a public like endpoint for media, so Postry cannot like a post from Viral Library."
SEARCH_NOTE = "Instagram hashtag search needs Instagram Public Content Access. Postry can still load this account’s own media."


def _ig_media(item: dict) -> list[dict]:
    media_type = (item.get("media_type") or "").upper()
    url = (item.get("media_url") or "").strip()
    thumb = (item.get("thumbnail_url") or "").strip()
    if media_type in ("VIDEO", "REELS") and (url or thumb):
        return [{"kind": "video", "url": url or thumb, "poster": thumb}]
    if url:
        return [{"kind": "image", "url": url, "poster": thumb}]
    children = ((item.get("children") or {}).get("data")) or []
    out = []
    for child in children:
        out.extend(_ig_media(child))
    return out[:8]


def normalize_media(item: dict, source: str, username: str = "", followers: int = 0) -> dict | None:
    media_id = str(item.get("id") or "").strip()
    text = (item.get("caption") or "").strip()
    if not media_id or not text:
        return None
    likes = int(item.get("like_count") or 0)
    comments = int(item.get("comments_count") or 0)
    views = int(item.get("view_count") or item.get("play_count") or 0) or max(likes * 25 + comments * 10, likes)
    handle = (item.get("username") or username or "").lstrip("@")
    return {
        "external_id": media_id,
        "cid": media_id,
        "platform": "instagram",
        "author_name": handle or "Instagram account",
        "author_handle": f"@{handle}" if handle else "",
        "followers": int(followers or 0),
        "text": text,
        "url": item.get("permalink") or "",
        "views": views,
        "likes": likes,
        "reposts": 0,
        "replies": comments,
        "format": "story",
        "posted_at": item.get("timestamp") or "",
        "media": _ig_media(item),
        "source": source,
    }


def list_media(token: str, user_id: str, pages: int = 2, source: str = "instagram_following", username: str = "") -> list[dict]:
    if not user_id:
        raise ValueError("Instagram user id is missing. Reconnect the account.")
    out: list[dict] = []
    url = f"{GRAPH}/v21.0/{user_id}/media"
    params = {
        "fields": "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count,username,children{media_type,media_url,thumbnail_url}",
        "access_token": token,
        "limit": 25,
    }
    for _ in range(max(1, pages)):
        response = requests.get(url, params=params, timeout=25)
        if response.status_code in (401, 403):
            raise PermissionError(_graph_error(response, "Instagram needs to be reconnected."))
        if response.status_code != 200:
            raise ValueError(_graph_error(response, "Instagram media could not be loaded"))
        body = response.json()
        for item in body.get("data") or []:
            normalized = normalize_media(item, source, username=username)
            if normalized:
                out.append(normalized)
        next_url = ((body.get("paging") or {}).get("next")) or ""
        if not next_url:
            break
        url = next_url
        params = None
    return out


def list_trending(token: str, user_id: str, pages: int = 1, username: str = "") -> list[dict]:
    return [{**post, "source": "instagram_trending"} for post in list_media(token, user_id, pages=pages, source="instagram_trending", username=username)]


def search_media(token: str, query: str) -> list[dict]:
    raise PermissionError(SEARCH_NOTE)


def comment_on_media(token: str, media_id: str, text: str) -> str:
    if not media_id:
        raise ValueError("This Instagram post can’t be commented on from Postry.")
    response = requests.post(
        f"{GRAPH}/v21.0/{media_id}/comments",
        data={"message": text, "access_token": token},
        timeout=25,
    )
    if response.status_code in (401, 403):
        raise PermissionError(_graph_error(response, "Instagram restricted commenting on this post."))
    if response.status_code != 200 or not response.json().get("id"):
        raise ValueError(_graph_error(response, "Instagram rejected the comment"))
    return str(response.json()["id"])
