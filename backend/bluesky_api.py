"""Bluesky reads for Viral Discover / Import."""
from __future__ import annotations

import requests

from publisher import BSKY, bluesky_session, normalize_bluesky_handle

_TRENDING_SEEDS = ("startup", "marketing", "AI", "founder", "SaaS", "creator", "growth")


def session_from_channel(handle: str, app_password: str) -> dict:
    return bluesky_session(handle, app_password)


def _headers(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def _raise(response: requests.Response, label: str = "Bluesky") -> None:
    if response.status_code == 401:
        raise PermissionError("Bluesky rejected the session. Reconnect the channel in Postry.")
    if response.status_code == 429:
        raise TimeoutError("Bluesky rate limit. Try again shortly.")
    if response.status_code >= 400:
        try:
            body = response.json()
        except Exception:
            body = {}
        raise ValueError(body.get("message") or f"{label} request failed ({response.status_code})")


def _post_url(handle: str, uri: str) -> str:
    # at://did:plc:xxx/app.bsky.feed.post/rkey → https://bsky.app/profile/{handle}/post/{rkey}
    rkey = (uri or "").rstrip("/").split("/")[-1]
    h = (handle or "").lstrip("@")
    if h and rkey:
        return f"https://bsky.app/profile/{h}/post/{rkey}"
    return ""


def _media_from_embed(embed: dict | None) -> list[dict]:
    if not embed:
        return []
    out = []
    kind = embed.get("$type") or ""
    if kind == "app.bsky.embed.images#view":
        for img in embed.get("images") or []:
            url = (img.get("fullsize") or img.get("thumb") or "").strip()
            if url:
                out.append({"kind": "image", "url": url, "poster": img.get("thumb") or ""})
    elif kind == "app.bsky.embed.recordWithMedia#view":
        out.extend(_media_from_embed(embed.get("media") or {}))
    elif kind == "app.bsky.embed.video#view":
        poster = (embed.get("thumbnail") or "").strip()
        playlist = (embed.get("playlist") or "").strip()
        # Never use the thumbnail image as the video URL — browsers can't play JPEGs.
        if playlist:
            out.append({"kind": "video", "url": playlist, "poster": poster})
    elif kind == "app.bsky.embed.external#view":
        ext = embed.get("external") or {}
        thumb = (ext.get("thumb") or "").strip()
        if thumb:
            out.append({"kind": "image", "url": thumb, "poster": thumb})
    return out


def _normalize_feed_item(item: dict, source: str) -> dict | None:
    post = item.get("post") or item
    author = post.get("author") or {}
    record = post.get("record") or {}
    text = (record.get("text") or "").strip()
    uri = post.get("uri") or ""
    if not uri or not text:
        return None
    handle = (author.get("handle") or "").lstrip("@")
    likes = int(post.get("likeCount") or 0)
    reposts = int(post.get("repostCount") or 0) + int(post.get("quoteCount") or 0)
    replies = int(post.get("replyCount") or 0)
    followers = int(((author.get("viewer") or {}).get("followersCount")) or author.get("followersCount") or 0)
    # Bluesky has no impression count; approximate reach for viral scoring.
    views = max(likes * 25 + reposts * 50 + replies * 10, likes, reposts)
    return {
        "external_id": uri,
        "cid": post.get("cid") or "",
        "platform": "bluesky",
        "author_name": author.get("displayName") or handle or "Bluesky account",
        "author_handle": f"@{handle}" if handle else "",
        "followers": followers,
        "text": text,
        "url": _post_url(handle, uri),
        "views": views,
        "likes": likes,
        "reposts": reposts,
        "replies": replies,
        "format": "story",
        "posted_at": record.get("createdAt") or post.get("indexedAt") or "",
        "media": _media_from_embed(post.get("embed")),
        "source": source,
    }


def _paginate(token: str, path: str, source: str, params: dict, pages: int = 2, list_key: str = "feed") -> list[dict]:
    cursor = None
    out: list[dict] = []
    for _ in range(max(1, pages)):
        q = dict(params)
        if cursor:
            q["cursor"] = cursor
        response = requests.get(f"{BSKY}/{path}", headers=_headers(token), params=q, timeout=30)
        _raise(response, path)
        body = response.json()
        for item in body.get(list_key) or []:
            # Timeline/author feed: {post: {...}}. searchPosts: post objects directly.
            wrapped = item if "post" in item else {"post": item}
            normalized = _normalize_feed_item(wrapped, source)
            if normalized:
                out.append(normalized)
        cursor = body.get("cursor")
        if not cursor:
            break
    return out


def list_timeline(token: str, pages: int = 2) -> list[dict]:
    return _paginate(token, "app.bsky.feed.getTimeline", "bsky_following", {"limit": 50}, pages=pages, list_key="feed")


def search_posts(token: str, query: str, pages: int = 2) -> list[dict]:
    q = (query or "").strip()
    if not q:
        raise ValueError("Add a Bluesky search query.")
    return _paginate(token, "app.bsky.feed.searchPosts", "bsky_search", {"q": q, "limit": 50}, pages=pages, list_key="posts")


def get_profile(token: str, actor: str) -> dict:
    handle = normalize_bluesky_handle(actor)
    if not handle:
        raise ValueError("Add a Bluesky @handle.")
    response = requests.get(
        f"{BSKY}/app.bsky.actor.getProfile",
        headers=_headers(token),
        params={"actor": handle},
        timeout=20,
    )
    if response.status_code == 400:
        raise ValueError(f"No Bluesky account found for @{handle.lstrip('@')}")
    _raise(response, "profile")
    data = response.json()
    if not data.get("did"):
        raise ValueError(f"No Bluesky account found for @{handle.lstrip('@')}")
    return data


def list_author_feed(token: str, actor: str, pages: int = 2) -> list[dict]:
    handle = normalize_bluesky_handle(actor)
    posts = _paginate(
        token,
        "app.bsky.feed.getAuthorFeed",
        "bsky_author",
        {"actor": handle, "limit": 50, "filter": "posts_no_replies"},
        pages=pages,
        list_key="feed",
    )
    # Fill follower counts from profile once.
    try:
        profile = get_profile(token, handle)
        followers = int(profile.get("followersCount") or 0)
        for p in posts:
            p["followers"] = followers
            if not p.get("author_name") or p["author_name"] == handle:
                p["author_name"] = profile.get("displayName") or handle
    except Exception:
        pass
    return posts


def discover_publisher(token: str, publisher: str, pages: int = 2) -> tuple[list[dict], dict]:
    profile = get_profile(token, publisher)
    handle = profile.get("handle") or normalize_bluesky_handle(publisher)
    posts = list_author_feed(token, handle, pages=pages)
    meta = {
        "id": profile.get("did"),
        "name": profile.get("displayName") or handle,
        "username": handle,
        "handle": f"@{handle}" if handle else "",
        "followers": int(profile.get("followersCount") or 0),
    }
    return posts, meta


def list_trending(token: str, pages: int = 1) -> list[dict]:
    posts: list[dict] = []
    try:
        posts.extend(list_timeline(token, pages=max(1, pages)))
    except Exception:
        pass
    for seed in _TRENDING_SEEDS:
        try:
            posts.extend(search_posts(token, seed, pages=1))
        except Exception:
            continue
    seen, out = set(), []
    for post in posts:
        eid = post.get("external_id")
        if not eid or eid in seen:
            continue
        seen.add(eid)
        out.append({**post, "source": "bsky_trending"})
    return out


def _now_iso() -> str:
    from datetime import datetime, timezone
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def get_post_strong_ref(token: str, uri: str) -> dict:
    response = requests.get(
        f"{BSKY}/app.bsky.feed.getPosts",
        headers=_headers(token),
        params={"uris": uri},
        timeout=20,
    )
    _raise(response, "getPosts")
    posts = response.json().get("posts") or []
    if not posts:
        raise ValueError("That Bluesky post could not be found.")
    post = posts[0]
    cid = post.get("cid")
    if not cid:
        raise ValueError("Bluesky did not return a post cid.")
    return {"uri": post.get("uri") or uri, "cid": cid}


def like_post(token: str, did: str, uri: str, cid: str = "") -> str:
    ref = {"uri": uri, "cid": cid} if cid else get_post_strong_ref(token, uri)
    record = {"$type": "app.bsky.feed.like", "subject": ref, "createdAt": _now_iso()}
    response = requests.post(
        f"{BSKY}/com.atproto.repo.createRecord",
        headers=_headers(token),
        json={"repo": did, "collection": "app.bsky.feed.like", "record": record},
        timeout=20,
    )
    _raise(response, "like")
    like_uri = response.json().get("uri") or ""
    if not like_uri:
        raise ValueError("Bluesky did not return a like uri")
    return like_uri


def unlike_post(token: str, did: str, like_uri: str) -> None:
    # at://did/.../app.bsky.feed.like/rkey
    parts = (like_uri or "").rstrip("/").split("/")
    if len(parts) < 2:
        raise ValueError("Missing Bluesky like record to remove.")
    rkey = parts[-1]
    response = requests.post(
        f"{BSKY}/com.atproto.repo.deleteRecord",
        headers=_headers(token),
        json={"repo": did, "collection": "app.bsky.feed.like", "rkey": rkey},
        timeout=20,
    )
    _raise(response, "unlike")


def list_mention_notifications(token: str) -> list[dict]:
    """Mentions and replies on Bluesky. These are public posts, not private chats."""
    response = requests.get(
        f"{BSKY}/app.bsky.notification.listNotifications",
        headers=_headers(token),
        params={"limit": 30},
        timeout=20,
    )
    _raise(response, "notifications")
    out = []
    for note in response.json().get("notifications") or []:
        if note.get("reason") not in ("mention", "reply", "quote"):
            continue
        uri = note.get("uri") or ""
        record = note.get("record") or {}
        text = (record.get("text") or "").strip()
        if not uri.startswith("at://") or not text:
            continue
        author = note.get("author") or {}
        handle = author.get("handle") or ""
        out.append({
            "external_id": uri,
            "cid": note.get("cid") or "",
            "kind": "reply" if note.get("reason") == "reply" else "mention",
            "author_name": author.get("displayName") or handle or "Bluesky",
            "author_handle": f"@{handle}" if handle else "",
            "text": text,
            "created_at": note.get("indexedAt") or "",
        })
    return out


def reply_post(token: str, did: str, uri: str, text: str, cid: str = "") -> str:
    body_text = (text or "").strip()
    if not body_text:
        raise ValueError("Write a reply first.")
    ref = {"uri": uri, "cid": cid} if cid else get_post_strong_ref(token, uri)
    # For top-level replies, root and parent are the same post.
    record = {
        "$type": "app.bsky.feed.post",
        "text": body_text[:300],
        "createdAt": _now_iso(),
        "reply": {"root": ref, "parent": ref},
    }
    response = requests.post(
        f"{BSKY}/com.atproto.repo.createRecord",
        headers=_headers(token),
        json={"repo": did, "collection": "app.bsky.feed.post", "record": record},
        timeout=20,
    )
    _raise(response, "reply")
    reply_uri = response.json().get("uri") or ""
    if not reply_uri:
        raise ValueError("Bluesky did not return a reply uri")
    return reply_uri
