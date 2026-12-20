"""YouTube Data API v3: Google OAuth 2.0, resumable video upload, and comments."""
from __future__ import annotations

import os
import re
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlencode

import requests

AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
REVOKE_URL = "https://oauth2.googleapis.com/revoke"
CHANNELS_URL = "https://www.googleapis.com/youtube/v3/channels"
UPLOAD_URL = "https://www.googleapis.com/upload/youtube/v3/videos"
COMMENT_THREADS_URL = "https://www.googleapis.com/youtube/v3/commentThreads"
COMMENTS_URL = "https://www.googleapis.com/youtube/v3/comments"
SEARCH_URL = "https://www.googleapis.com/youtube/v3/search"
VIDEOS_URL = "https://www.googleapis.com/youtube/v3/videos"
RATE_URL = "https://www.googleapis.com/youtube/v3/videos/rate"
SCOPES = (
    "https://www.googleapis.com/auth/youtube.upload "
    "https://www.googleapis.com/auth/youtube.force-ssl"
)
PRIVACY = ("public", "unlisted", "private")
TEXT_POST_NOTE = (
    "YouTube text & photo posts can't be auto-published via YouTube's API yet — "
    "copy to YouTube Studio, or attach a video/Short to publish directly"
)
HASHTAG_RE = re.compile(r"#([A-Za-z0-9_]{1,30})")


def _env(*names: str) -> str:
    for name in names:
        value = (os.environ.get(name) or "").strip()
        if value:
            return value
    return ""


def client_id() -> str:
    return _env("YOUTUBE_CLIENT_ID", "GOOGLE_CLIENT_ID")


def client_secret() -> str:
    return _env("YOUTUBE_CLIENT_SECRET", "GOOGLE_CLIENT_SECRET")


def configured() -> bool:
    return bool(client_id() and client_secret())


def redirect_uri(origin: str) -> str:
    custom = _env("YOUTUBE_REDIRECT_URI")
    if custom:
        return custom
    return f"{(origin or '').rstrip('/')}/api/oauth/youtube/callback"


def oauth_state_matches(stored: dict | None, platform: str, state: str) -> bool:
    """CSRF check for the OAuth callback. Empty or mismatched state is rejected."""
    if not stored or not state or not platform:
        return False
    return stored.get("state") == state and stored.get("platform") == platform


def needs_refresh(expires_at: str, skew_seconds: int = 120) -> bool:
    """True when the access token is expired or within `skew_seconds` of expiry."""
    if not expires_at:
        return False
    try:
        exp = datetime.fromisoformat(expires_at.replace("Z", "+00:00"))
    except ValueError:
        return True
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    return exp <= datetime.now(timezone.utc) + timedelta(seconds=max(0, int(skew_seconds)))


def expiry_from_seconds(seconds: int | float | None) -> str:
    if not seconds:
        return ""
    # Refresh a couple of minutes early, matching the X token helper.
    usable = max(60, int(seconds) - 120)
    return (datetime.now(timezone.utc) + timedelta(seconds=usable)).isoformat()


def authorize_params(redirect: str, state: str) -> dict[str, str]:
    return {
        "response_type": "code",
        "client_id": client_id(),
        "redirect_uri": redirect,
        "scope": SCOPES,
        "state": state,
        "access_type": "offline",
        "prompt": "consent",
        "include_granted_scopes": "true",
    }


def authorize_url(redirect: str, state: str) -> str:
    return f"{AUTH_URL}?{urlencode(authorize_params(redirect, state))}"


def _error(response: requests.Response) -> str:
    try:
        body = response.json()
    except Exception:
        return f"YouTube returned {response.status_code}"
    err = body.get("error")
    if isinstance(err, dict):
        return err.get("message") or err.get("status") or f"YouTube returned {response.status_code}"
    if isinstance(err, str) and err:
        return body.get("error_description") or err
    return body.get("error_description") or f"YouTube returned {response.status_code}"


def _token_request(data: dict[str, str]) -> dict[str, Any]:
    response = requests.post(TOKEN_URL, data=data, timeout=25)
    if response.status_code != 200:
        raise ValueError(_error(response) or f"YouTube token request failed ({response.status_code})")
    body = response.json()
    if not body.get("access_token"):
        raise ValueError("Google did not return a YouTube access token")
    return body


def exchange_code(code: str, redirect: str) -> dict[str, Any]:
    return _token_request({
        "grant_type": "authorization_code",
        "code": code,
        "redirect_uri": redirect,
        "client_id": client_id(),
        "client_secret": client_secret(),
    })


def refresh_access_token(refresh_token: str) -> dict[str, Any]:
    if not refresh_token:
        raise ValueError("YouTube refresh token is missing. Reconnect the channel.")
    return _token_request({
        "grant_type": "refresh_token",
        "refresh_token": refresh_token,
        "client_id": client_id(),
        "client_secret": client_secret(),
    })


def revoke_token(token: str) -> None:
    if not token:
        return
    try:
        requests.post(REVOKE_URL, params={"token": token}, timeout=15)
    except Exception:
        return


def fetch_channel(token: str) -> dict[str, str]:
    response = requests.get(
        CHANNELS_URL,
        headers={"Authorization": f"Bearer {token}"},
        params={"part": "snippet", "mine": "true"},
        timeout=20,
    )
    if response.status_code != 200:
        raise ValueError(_error(response) or "YouTube channel lookup failed")
    items = response.json().get("items") or []
    if not items:
        raise ValueError("This Google account has no YouTube channel. Create a channel, then connect again.")
    item = items[0]
    snippet = item.get("snippet") or {}
    thumbs = snippet.get("thumbnails") or {}
    handle = snippet.get("customUrl") or ""
    if handle and not handle.startswith("@"):
        handle = f"@{handle.lstrip('@')}"
    return {
        "display_name": snippet.get("title") or "YouTube channel",
        "handle": handle,
        "external_id": str(item.get("id") or ""),
        "avatar_url": ((thumbs.get("default") or thumbs.get("medium") or {}).get("url")) or "",
    }


def video_title(caption: str) -> str:
    for line in (caption or "").splitlines():
        text = line.strip()
        if text:
            return text[:100]
    return "Untitled"


def video_tags(caption: str, extra: list[str] | None = None) -> list[str]:
    tags: list[str] = []
    for raw in list(extra or []) + HASHTAG_RE.findall(caption or ""):
        tag = str(raw).strip().lstrip("#")
        if tag and tag not in tags:
            tags.append(tag)
        if len(tags) >= 30:
            break
    return tags


def normalize_privacy(value: str | None) -> str:
    privacy = (value or "public").strip().lower()
    return privacy if privacy in PRIVACY else "public"


def videos_insert_request(
    title: str,
    description: str,
    tags: list[str] | None = None,
    privacy_status: str = "public",
    content_type: str = "video/mp4",
    content_length: int = 0,
) -> tuple[str, dict[str, str], dict[str, str], dict[str, Any]]:
    """Build the resumable videos.insert start request (URL, query, headers, JSON body)."""
    body = {
        "snippet": {
            "title": (title or "Untitled")[:100],
            "description": (description or "")[:5000],
            "tags": video_tags("", tags),
        },
        "status": {
            "privacyStatus": normalize_privacy(privacy_status),
            "selfDeclaredMadeForKids": False,
        },
    }
    headers = {
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": content_type or "video/mp4",
        "X-Upload-Content-Length": str(max(0, int(content_length or 0))),
    }
    params = {"uploadType": "resumable", "part": "snippet,status"}
    return UPLOAD_URL, params, headers, body


def watch_url(video_id: str) -> str:
    return f"https://www.youtube.com/watch?v={video_id}"


def upload_video(
    token: str,
    data: bytes,
    content_type: str,
    title: str,
    description: str,
    tags: list[str] | None = None,
    privacy_status: str = "public",
) -> str:
    if not data:
        raise ValueError("Attach a video file before publishing to YouTube.")
    url, params, headers, body = videos_insert_request(
        title, description, tags, privacy_status, content_type or "video/mp4", len(data),
    )
    headers = {**headers, "Authorization": f"Bearer {token}"}
    start = requests.post(url, params=params, headers=headers, json=body, timeout=30)
    if start.status_code not in (200, 201):
        raise ValueError(_error(start) or "YouTube rejected the upload start")
    location = start.headers.get("Location") or start.headers.get("location")
    if not location:
        raise ValueError("YouTube did not return a resumable upload URL")
    put = requests.put(
        location,
        data=data,
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": content_type or "video/mp4",
            "Content-Length": str(len(data)),
        },
        timeout=180,
    )
    if put.status_code not in (200, 201):
        raise ValueError(_error(put) or "YouTube rejected the video upload")
    video_id = (put.json() or {}).get("id") or ""
    if not video_id:
        raise ValueError("YouTube uploaded the file but did not return a video id")
    return video_id


def comment_threads_params(channel_id: str, max_results: int = 25) -> dict[str, str | int]:
    return {
        "part": "snippet,replies",
        "allThreadsRelatedToChannelId": channel_id,
        "order": "time",
        "maxResults": max(1, min(int(max_results or 25), 100)),
    }


def list_comment_threads(token: str, channel_id: str, max_results: int = 25) -> list[dict[str, str]]:
    if not channel_id:
        return []
    response = requests.get(
        COMMENT_THREADS_URL,
        headers={"Authorization": f"Bearer {token}"},
        params=comment_threads_params(channel_id, max_results),
        timeout=25,
    )
    if response.status_code != 200:
        raise ValueError(_error(response) or "YouTube comment lookup failed")
    out: list[dict[str, str]] = []
    for item in response.json().get("items") or []:
        top = ((item.get("snippet") or {}).get("topLevelComment") or {})
        snippet = top.get("snippet") or {}
        comment_id = str(top.get("id") or item.get("id") or "")
        if not comment_id:
            continue
        author_channel = ((snippet.get("authorChannelId") or {}).get("value")) or ""
        if author_channel and author_channel == channel_id:
            continue
        handle = snippet.get("authorDisplayName") or ""
        out.append({
            "external_id": comment_id,
            "cid": str(item.get("id") or comment_id),
            "kind": "comment",
            "author_name": handle or "YouTube viewer",
            "author_handle": handle,
            "text": snippet.get("textOriginal") or snippet.get("textDisplay") or "",
            "created_at": snippet.get("publishedAt") or "",
        })
    return out


def comments_insert_body(parent_id: str, text: str) -> dict[str, Any]:
    return {"snippet": {"parentId": parent_id, "textOriginal": text}}


def insert_comment_reply(token: str, parent_id: str, text: str) -> str:
    if not parent_id:
        raise ValueError("This YouTube comment can’t be replied to from Postry.")
    response = requests.post(
        COMMENTS_URL,
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        params={"part": "snippet"},
        json=comments_insert_body(parent_id, text),
        timeout=25,
    )
    if response.status_code not in (200, 201):
        raise ValueError(_error(response) or "YouTube rejected the reply")
    reply_id = (response.json() or {}).get("id") or ""
    if not reply_id:
        raise ValueError("YouTube accepted the reply but did not return an id")
    return reply_id


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _raise_read(response: requests.Response) -> None:
    if response.status_code == 401:
        raise PermissionError("YouTube rejected the access token. Reconnect the channel.")
    if response.status_code == 403:
        raise PermissionError(_error(response) or "YouTube denied this request. Reconnect the channel.")
    if response.status_code == 429:
        raise TimeoutError("YouTube rate limit. Try again shortly.")
    if response.status_code >= 400:
        raise ValueError(_error(response) or f"YouTube returned {response.status_code}")


def thumbnail_url(video_id: str, thumbs: dict | None = None) -> str:
    thumbs = thumbs or {}
    for key in ("maxres", "standard", "high", "medium", "default"):
        url = ((thumbs.get(key) or {}).get("url") or "").strip()
        if url:
            return url
    return f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg" if video_id else ""


def embed_url(video_id: str) -> str:
    return f"https://www.youtube.com/embed/{video_id}" if video_id else ""


def normalize_video(item: dict, source: str, followers: int = 0) -> dict | None:
    raw_id = item.get("id")
    video_id = raw_id.get("videoId") if isinstance(raw_id, dict) else raw_id
    video_id = str(video_id or "").strip()
    snippet = item.get("snippet") or {}
    stats = item.get("statistics") or {}
    title = (snippet.get("title") or "").strip()
    description = (snippet.get("description") or "").strip()
    text = title if not description else f"{title}\n\n{description[:500]}".strip()
    if not video_id or not text:
        return None
    thumb = thumbnail_url(video_id, snippet.get("thumbnails") or {})
    media = [{"kind": "video", "url": embed_url(video_id), "poster": thumb}] if thumb or video_id else []
    channel_title = snippet.get("channelTitle") or "YouTube channel"
    return {
        "external_id": video_id,
        "cid": str(snippet.get("channelId") or ""),
        "platform": "youtube",
        "author_name": channel_title,
        "author_handle": channel_title,
        "followers": int(followers or 0),
        "text": text,
        "url": watch_url(video_id),
        "views": int(stats.get("viewCount") or 0),
        "likes": int(stats.get("likeCount") or 0),
        "reposts": 0,
        "replies": int(stats.get("commentCount") or 0),
        "format": "story",
        "posted_at": snippet.get("publishedAt") or "",
        "media": media,
        "source": source,
    }


def _videos_by_ids(token: str, video_ids: list[str], source: str) -> list[dict]:
    ids = [vid for vid in video_ids if vid]
    if not ids:
        return []
    out: list[dict] = []
    for start in range(0, len(ids), 50):
        chunk = ids[start:start + 50]
        response = requests.get(
            VIDEOS_URL,
            headers=_auth(token),
            params={"part": "snippet,statistics", "id": ",".join(chunk), "maxResults": 50},
            timeout=25,
        )
        _raise_read(response)
        for item in response.json().get("items") or []:
            normalized = normalize_video(item, source)
            if normalized:
                out.append(normalized)
    return out


def search_videos(token: str, query: str, pages: int = 1, source: str = "youtube_search") -> list[dict]:
    q = (query or "").strip()
    if not q:
        raise ValueError("Add a YouTube search query.")
    ids: list[str] = []
    page_token = ""
    for _ in range(max(1, pages)):
        params = {
            "part": "snippet",
            "type": "video",
            "q": q,
            "maxResults": 25,
            "order": "viewCount",
            "safeSearch": "none",
        }
        if page_token:
            params["pageToken"] = page_token
        response = requests.get(SEARCH_URL, headers=_auth(token), params=params, timeout=25)
        _raise_read(response)
        body = response.json()
        for item in body.get("items") or []:
            vid = ((item.get("id") or {}).get("videoId") or "").strip()
            if vid:
                ids.append(vid)
        page_token = body.get("nextPageToken") or ""
        if not page_token:
            break
    return _videos_by_ids(token, ids, source)


def list_most_popular(token: str, pages: int = 1, region: str = "US") -> list[dict]:
    out: list[dict] = []
    page_token = ""
    for _ in range(max(1, pages)):
        params = {
            "part": "snippet,statistics",
            "chart": "mostPopular",
            "maxResults": 25,
            "regionCode": region or "US",
        }
        if page_token:
            params["pageToken"] = page_token
        response = requests.get(VIDEOS_URL, headers=_auth(token), params=params, timeout=25)
        _raise_read(response)
        body = response.json()
        for item in body.get("items") or []:
            normalized = normalize_video(item, "youtube_trending")
            if normalized:
                out.append(normalized)
        page_token = body.get("nextPageToken") or ""
        if not page_token:
            break
    return out


def list_channel_videos(token: str, channel_id: str, pages: int = 1, source: str = "youtube_following") -> list[dict]:
    if not channel_id:
        return []
    ids: list[str] = []
    page_token = ""
    for _ in range(max(1, pages)):
        params = {
            "part": "snippet",
            "type": "video",
            "channelId": channel_id,
            "maxResults": 25,
            "order": "date",
        }
        if page_token:
            params["pageToken"] = page_token
        response = requests.get(SEARCH_URL, headers=_auth(token), params=params, timeout=25)
        _raise_read(response)
        body = response.json()
        for item in body.get("items") or []:
            vid = ((item.get("id") or {}).get("videoId") or "").strip()
            if vid:
                ids.append(vid)
        page_token = body.get("nextPageToken") or ""
        if not page_token:
            break
    posts = _videos_by_ids(token, ids, source)
    followers = channel_subscribers(token, channel_id)
    if followers:
        for post in posts:
            post["followers"] = followers
    return posts


def channel_subscribers(token: str, channel_id: str) -> int:
    if not channel_id:
        return 0
    response = requests.get(
        CHANNELS_URL,
        headers=_auth(token),
        params={"part": "statistics", "id": channel_id},
        timeout=20,
    )
    if response.status_code != 200:
        return 0
    items = response.json().get("items") or []
    if not items:
        return 0
    return int(((items[0].get("statistics") or {}).get("subscriberCount")) or 0)


def search_channel(token: str, query: str) -> dict | None:
    q = (query or "").strip().lstrip("@")
    if not q:
        return None
    response = requests.get(
        SEARCH_URL,
        headers=_auth(token),
        params={"part": "snippet", "type": "channel", "q": q, "maxResults": 5},
        timeout=25,
    )
    _raise_read(response)
    items = response.json().get("items") or []
    if not items:
        return None
    item = items[0]
    snippet = item.get("snippet") or {}
    channel_id = ((item.get("id") or {}).get("channelId") or snippet.get("channelId") or "").strip()
    if not channel_id:
        return None
    return {
        "id": channel_id,
        "name": snippet.get("channelTitle") or snippet.get("title") or q,
        "username": snippet.get("channelTitle") or q,
        "handle": snippet.get("channelTitle") or q,
        "followers": channel_subscribers(token, channel_id),
    }


def discover_publisher(token: str, publisher: str, pages: int = 1) -> tuple[list[dict], dict]:
    channel = search_channel(token, publisher)
    if not channel:
        raise ValueError(f"No YouTube channel found for “{publisher}”.")
    posts = list_channel_videos(token, channel["id"], pages=pages, source="youtube_author")
    return posts, channel


def list_trending(token: str, channel_id: str = "", pages: int = 1) -> list[dict]:
    posts: list[dict] = []
    try:
        posts.extend(list_most_popular(token, pages=max(1, pages)))
    except Exception:
        pass
    if channel_id:
        try:
            posts.extend(list_channel_videos(token, channel_id, pages=1, source="youtube_trending"))
        except Exception:
            pass
    for seed in ("startup", "marketing", "AI", "creator"):
        try:
            posts.extend(search_videos(token, seed, pages=1, source="youtube_trending"))
        except Exception:
            continue
    seen, out = set(), []
    for post in posts:
        eid = post.get("external_id")
        if not eid or eid in seen:
            continue
        seen.add(eid)
        out.append({**post, "source": "youtube_trending"})
    return out


def rate_video(token: str, video_id: str, liked: bool = True) -> None:
    if not video_id:
        raise ValueError("This YouTube video can’t be liked from Postry.")
    response = requests.post(
        RATE_URL,
        headers=_auth(token),
        params={"id": video_id, "rating": "like" if liked else "none"},
        timeout=20,
    )
    if response.status_code == 401:
        raise PermissionError("YouTube rejected the access token. Reconnect the channel.")
    if response.status_code == 403:
        raise PermissionError(_error(response) or "YouTube needs permission to like videos. Reconnect the channel.")
    if response.status_code == 429:
        raise TimeoutError("YouTube rate limit. Try again shortly.")
    if response.status_code not in (200, 204):
        raise ValueError(_error(response) or "YouTube rejected the like")


def comment_threads_insert_body(video_id: str, text: str) -> dict[str, Any]:
    return {
        "snippet": {
            "videoId": video_id,
            "topLevelComment": {"snippet": {"textOriginal": text}},
        }
    }


def insert_video_comment(token: str, video_id: str, text: str) -> str:
    if not video_id:
        raise ValueError("This YouTube video can’t be commented on from Postry.")
    response = requests.post(
        COMMENT_THREADS_URL,
        headers={**_auth(token), "Content-Type": "application/json"},
        params={"part": "snippet"},
        json=comment_threads_insert_body(video_id, text),
        timeout=25,
    )
    if response.status_code not in (200, 201):
        raise ValueError(_error(response) or "YouTube rejected the comment")
    body = response.json() or {}
    comment_id = str(((body.get("snippet") or {}).get("topLevelComment") or {}).get("id") or body.get("id") or "")
    if not comment_id:
        raise ValueError("YouTube accepted the comment but did not return an id")
    return comment_id
