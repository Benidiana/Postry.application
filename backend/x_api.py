"""X (Twitter) API v2: OAuth 2.0 with PKCE, media upload, and posts."""
import base64
import hashlib
import os
import re
import secrets
import time
from datetime import datetime, timedelta, timezone
from urllib.parse import quote, urlencode

import requests
from requests.auth import HTTPBasicAuth

from platforms import PLATFORMS

API = "https://api.x.com/2"
TOKEN_URL = "https://api.x.com/2/oauth2/token"
CHUNK = 4 * 1024 * 1024


def client_id() -> str:
    return os.environ.get("X_CLIENT_ID", "")


def client_secret() -> str:
    return os.environ.get("X_CLIENT_SECRET", "")


def pkce_verifier() -> str:
    return secrets.token_urlsafe(64)[:96]


def code_challenge(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode()).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode()


def authorize_url(redirect_uri: str, state: str, verifier: str) -> str:
    params = {
        "response_type": "code",
        "client_id": client_id(),
        "redirect_uri": redirect_uri,
        "scope": PLATFORMS["x"]["scope"],
        "state": state,
        "code_challenge": code_challenge(verifier),
        "code_challenge_method": "S256",
    }
    return f"{PLATFORMS['x']['auth_url']}?{urlencode(params, quote_via=quote)}"


def _error(response: requests.Response) -> str:
    try:
        body = response.json()
    except Exception:
        return f"X returned {response.status_code}"
    errors = body.get("errors")
    if isinstance(errors, list) and errors:
        return errors[0].get("message") or errors[0].get("detail") or f"X returned {response.status_code}"
    detail = body.get("detail") or body.get("error_description") or body.get("title")
    if detail:
        return detail
    data = body.get("data") or {}
    processing = data.get("processing_info") or body.get("processing_info") or {}
    err = processing.get("error") or {}
    if err:
        return err.get("message") or err.get("name") or f"X returned {response.status_code}"
    return f"X returned {response.status_code}"


def _token(data: dict) -> dict:
    response = requests.post(TOKEN_URL, data=data, auth=HTTPBasicAuth(client_id(), client_secret()), timeout=20)
    if response.status_code != 200:
        raise ValueError(_error(response))
    body = response.json()
    if not body.get("access_token"):
        raise ValueError("X did not return an access token")
    return body


def exchange_code(code: str, verifier: str, redirect_uri: str) -> dict:
    return _token({
        "grant_type": "authorization_code",
        "code": code,
        "redirect_uri": redirect_uri,
        "code_verifier": verifier,
    })


def refresh_token(token: str) -> dict:
    return _token({"grant_type": "refresh_token", "refresh_token": token})


def expiry_iso(token: dict) -> str:
    seconds = max(60, int(token.get("expires_in") or 7200) - 120)
    return (datetime.now(timezone.utc) + timedelta(seconds=seconds)).isoformat()


def _bearer(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def user_me(token: str) -> dict:
    response = requests.get(f"{API}/users/me", headers=_bearer(token), params={"user.fields": "id,name,username,profile_image_url"}, timeout=20)
    if response.status_code == 401:
        raise PermissionError("X rejected the access token")
    if response.status_code != 200:
        raise ValueError(_error(response))
    data = response.json().get("data") or {}
    if not data.get("id") or not data.get("username"):
        raise ValueError("X did not return the signed-in account")
    return data


def media_category(content_type: str, kind: str = "") -> str:
    ctype = (content_type or "").lower()
    if ctype == "image/gif" or kind == "gif":
        return "tweet_gif"
    if ctype.startswith("video/") or kind == "video":
        return "tweet_video"
    return "tweet_image"


def _raise_upload(response: requests.Response) -> None:
    if response.status_code == 401:
        raise PermissionError("X rejected the access token")
    if response.status_code == 403:
        raise PermissionError("X needs media permission. Reconnect the channel in Postry.")
    if response.status_code == 429:
        raise TimeoutError("X rate limit. Postry will try again shortly.")
    if response.status_code not in (200, 201, 202, 204):
        raise ValueError(_error(response))


def _wait_ready(token: str, media_id: str, processing: dict | None) -> None:
    info = processing or {}
    while info.get("state") in ("pending", "in_progress"):
        time.sleep(max(1, int(info.get("check_after_secs") or 2)))
        response = requests.get(f"{API}/media/upload", headers=_bearer(token),
                                params={"command": "STATUS", "media_id": media_id}, timeout=30)
        _raise_upload(response)
        body = response.json() if response.content else {}
        info = (body.get("data") or {}).get("processing_info") or body.get("processing_info") or {}
        if info.get("state") == "failed":
            raise ValueError((info.get("error") or {}).get("message") or "X could not process the attachment")
    if info.get("state") == "failed":
        raise ValueError((info.get("error") or {}).get("message") or "X could not process the attachment")


def upload_media(token: str, data: bytes, content_type: str, kind: str = "") -> str:
    """Upload image, GIF, or video bytes and return an X media id."""
    if not data:
        raise ValueError("Attachment is empty")
    category = media_category(content_type, kind)
    ctype = content_type or ("video/mp4" if category == "tweet_video" else "image/jpeg")
    init = requests.post(
        f"{API}/media/upload/initialize",
        headers={**_bearer(token), "Content-Type": "application/json"},
        json={"media_type": ctype, "total_bytes": len(data), "media_category": category},
        timeout=30,
    )
    _raise_upload(init)
    media_id = ((init.json().get("data") or {}).get("id") or init.json().get("media_id_string") or init.json().get("media_id"))
    if not media_id:
        raise ValueError("X did not return a media id")
    media_id = str(media_id)

    index = 0
    for start in range(0, len(data), CHUNK):
        chunk = data[start:start + CHUNK]
        append = requests.post(
            f"{API}/media/upload/{media_id}/append",
            headers=_bearer(token),
            data={"segment_index": str(index)},
            files={"media": ("blob", chunk, ctype)},
            timeout=120,
        )
        _raise_upload(append)
        index += 1

    final = requests.post(f"{API}/media/upload/{media_id}/finalize", headers=_bearer(token), timeout=60)
    _raise_upload(final)
    body = final.json() if final.content else {}
    processing = (body.get("data") or {}).get("processing_info") or body.get("processing_info")
    _wait_ready(token, media_id, processing)
    return media_id


def post_tweet(token: str, text: str, media_ids: list[str] | None = None) -> str:
    payload = {"text": text}
    if media_ids:
        payload["media"] = {"media_ids": [str(mid) for mid in media_ids]}
    response = requests.post(f"{API}/tweets", json=payload, headers=_bearer(token), timeout=20)
    if response.status_code == 401:
        raise PermissionError("X rejected the access token")
    if response.status_code == 429:
        raise TimeoutError("X rate limit. Postry will try again shortly.")
    if response.status_code not in (200, 201):
        raise ValueError(_error(response))
    tweet_id = (response.json().get("data") or {}).get("id")
    if not tweet_id:
        raise ValueError("X did not return a post id")
    return tweet_id


_TIMELINE_PARAMS = {
    "max_results": 50,
    "tweet.fields": "id,text,note_tweet,author_id,created_at,public_metrics,attachments",
    "expansions": "author_id,attachments.media_keys",
    "user.fields": "id,name,username,public_metrics,profile_image_url",
    "media.fields": "media_key,type,url,preview_image_url,variants,alt_text",
}


def _raise_read(response: requests.Response, kind: str = "read") -> None:
    if response.status_code == 401:
        raise PermissionError("X rejected the access token")
    if response.status_code == 403:
        if kind == "bookmarks":
            raise PermissionError("X needs bookmark permission. Reconnect the channel in Postry.")
        if kind == "likes":
            raise PermissionError("X needs like permission. Reconnect the channel in Postry.")
        if kind == "search":
            raise PermissionError("X search is not available for this app yet. Import from Following instead, or raise the X API access level.")
        raise PermissionError("X denied that request. Reconnect the channel in Postry.")
    if response.status_code == 429:
        raise TimeoutError("X rate limit. Postry will try again shortly.")
    if response.status_code != 200:
        raise ValueError(_error(response))


def _video_url(item: dict) -> str:
    variants = [v for v in (item.get("variants") or []) if v.get("content_type", "").startswith("video/") and v.get("url")]
    if not variants:
        return ""
    variants.sort(key=lambda v: int(v.get("bit_rate") or 0), reverse=True)
    return variants[0]["url"]


def _media_items(keys: list[str], by_key: dict) -> list[dict]:
    out = []
    for key in keys:
        item = by_key.get(key) or {}
        kind = item.get("type") or ""
        if kind == "photo" and item.get("url"):
            out.append({"kind": "image", "url": item["url"], "poster": ""})
        elif kind in ("video", "animated_gif"):
            url = _video_url(item)
            if url:
                out.append({"kind": "video", "url": url, "poster": item.get("preview_image_url") or ""})
    return out


def _normalize_timeline(body: dict, source: str) -> list[dict]:
    includes = body.get("includes") or {}
    users = {u["id"]: u for u in includes.get("users") or [] if u.get("id")}
    media = {m["media_key"]: m for m in includes.get("media") or [] if m.get("media_key")}
    posts = []
    for tweet in body.get("data") or []:
        author = users.get(tweet.get("author_id") or "", {})
        metrics = tweet.get("public_metrics") or {}
        note = ((tweet.get("note_tweet") or {}).get("text") or "").strip()
        text = note or (tweet.get("text") or "").strip()
        followers = int((author.get("public_metrics") or {}).get("followers_count") or 0)
        views = int(metrics.get("impression_count") or 0)
        likes = int(metrics.get("like_count") or 0)
        reposts = int(metrics.get("retweet_count") or 0) + int(metrics.get("quote_count") or 0)
        replies = int(metrics.get("reply_count") or 0)
        username = author.get("username") or ""
        posts.append({
            "external_id": str(tweet.get("id") or ""),
            "platform": "x",
            "author_name": author.get("name") or username or "X account",
            "author_handle": f"@{username}" if username else "",
            "followers": followers,
            "text": text,
            "url": f"https://x.com/{username}/status/{tweet.get('id')}" if username and tweet.get("id") else "",
            "views": views,
            "likes": likes,
            "reposts": reposts,
            "replies": replies,
            "format": "story",
            "posted_at": tweet.get("created_at") or "",
            "media": _media_items((tweet.get("attachments") or {}).get("media_keys") or [], media),
            "source": source,
        })
    return [p for p in posts if p["external_id"] and p["text"]]


def _paged_timeline(token: str, path: str, source: str, pages: int = 2, kind: str = "read", extra_params: dict | None = None) -> list[dict]:
    posts, token_page = [], None
    for _ in range(max(1, pages)):
        params = dict(_TIMELINE_PARAMS)
        if extra_params:
            params.update(extra_params)
        if token_page:
            params["pagination_token"] = token_page
        response = requests.get(f"{API}{path}", headers=_bearer(token), params=params, timeout=30)
        _raise_read(response, kind)
        body = response.json()
        posts.extend(_normalize_timeline(body, source))
        token_page = (body.get("meta") or {}).get("next_token")
        if not token_page:
            break
    return posts


def list_bookmarks(token: str, user_id: str, pages: int = 2) -> list[dict]:
    return _paged_timeline(token, f"/users/{user_id}/bookmarks", "x_bookmarks", pages, kind="bookmarks")


def list_liked(token: str, user_id: str, pages: int = 2) -> list[dict]:
    return _paged_timeline(token, f"/users/{user_id}/liked_tweets", "x_likes", pages, kind="likes")


def list_following_feed(token: str, user_id: str, pages: int = 2) -> list[dict]:
    return _paged_timeline(
        token,
        f"/users/{user_id}/timelines/reverse_chronological",
        "x_following",
        pages,
        kind="following",
        extra_params={"exclude": "replies,retweets"},
    )


def build_search_query(query: str = "", keywords: list[str] | None = None) -> str:
    raw = (query or "").strip()
    if raw:
        base = raw
    else:
        terms = [t.strip() for t in (keywords or []) if t and t.strip()]
        if not terms:
            return ""
        if len(terms) == 1:
            base = terms[0]
        else:
            joined = " OR ".join(f'"{t}"' if " " in t else t for t in terms[:8])
            base = f"({joined})"
    if "-is:retweet" not in base:
        base = f"{base} -is:retweet"
    return base[:512]


def parse_publisher(value: str) -> str:
    raw = (value or "").strip()
    if not raw:
        return ""
    lower = raw.lower()
    if lower.startswith("from:"):
        raw = raw.split(":", 1)[1].strip()
    raw = raw.lstrip("@").strip()
    raw = raw.split("/")[-1].strip()
    if "x.com/" in lower or "twitter.com/" in lower:
        parts = raw.rstrip("/").split("/")
        raw = parts[-1]
    return raw.strip().lstrip("@")


def is_handle_query(value: str) -> bool:
    raw = (value or "").strip()
    if not raw:
        return False
    if raw.startswith("@") or raw.lower().startswith("from:"):
        return True
    handle = parse_publisher(raw)
    if not handle or " " in handle:
        return False
    if re.fullmatch(r"[A-Za-z0-9_]{1,15}", handle):
        return True
    # Bluesky handles include dots, e.g. name.bsky.social
    return re.fullmatch(r"[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+", handle) is not None


def search_recent(token: str, query: str, pages: int = 2, sort: str = "relevancy", *, plain: bool = False) -> list[dict]:
    raw = (query or "").strip()
    q = raw if plain else build_search_query(query)
    if not q:
        raise ValueError("Add a search query or save keywords in your Viral preset first.")
    order = sort if sort in ("relevancy", "recency") else "relevancy"
    return _paged_timeline(
        token,
        "/tweets/search/recent",
        "x_search",
        pages,
        kind="search",
        extra_params={"query": q, "max_results": 50, "sort_order": order},
    )


def search_recent_safe(token: str, query: str, pages: int = 1, sort: str = "relevancy") -> list[dict]:
    """Try operator query, then a plain keyword search for free/basic X apps."""
    try:
        return search_recent(token, query, pages=pages, sort=sort)
    except Exception:
        try:
            return search_recent(token, query, pages=pages, sort=sort, plain=True)
        except Exception:
            return []


_TRENDING_SEEDS = ("startup", "marketing", "AI", "founder", "SaaS", "creator", "growth")


def list_trending(token: str, user_id: str = "", pages: int = 1) -> list[dict]:
    """Collect recent posts without premium search operators, then rank locally.

    X free/basic packages reject operators like min_faves. We pull the following
    feed, likes, and a few plain keyword searches and let Postry score them.
    """
    posts: list[dict] = []
    if user_id:
        for loader in (list_following_feed, list_liked):
            try:
                posts.extend(loader(token, user_id, pages=max(1, pages)))
            except Exception:
                pass
    for seed in _TRENDING_SEEDS:
        posts.extend(search_recent_safe(token, seed, pages=1, sort="relevancy"))
    seen, out = set(), []
    for post in posts:
        eid = post.get("external_id")
        if not eid or eid in seen:
            continue
        # Drop pure retweets when we had to use a plain search without -is:retweet.
        text = (post.get("text") or "").lstrip()
        if text.startswith("RT @"):
            continue
        seen.add(eid)
        out.append({**post, "source": "x_trending"})
    return out


def lookup_username(token: str, username: str) -> dict:
    handle = parse_publisher(username)
    if not handle:
        raise ValueError("Add a publisher @handle or name.")
    response = requests.get(
        f"{API}/users/by/username/{handle}",
        headers=_bearer(token),
        params={"user.fields": "id,name,username,public_metrics,profile_image_url"},
        timeout=20,
    )
    if response.status_code == 404:
        raise ValueError(f"No X account found for @{handle}")
    _raise_read(response, kind="lookup")
    data = response.json().get("data") or {}
    if not data.get("id"):
        raise ValueError(f"No X account found for @{handle}")
    return data


def search_users(token: str, query: str, limit: int = 5) -> list[dict]:
    q = (query or "").strip()
    if not q:
        return []
    response = requests.get(
        f"{API}/users/search",
        headers=_bearer(token),
        params={"query": q, "max_results": max(1, min(limit, 10)), "user.fields": "id,name,username,public_metrics,profile_image_url"},
        timeout=20,
    )
    if response.status_code in (404, 400):
        return []
    if response.status_code == 403:
        raise PermissionError("X user search is not available for this app yet. Try an exact @handle instead.")
    _raise_read(response, kind="lookup")
    return [u for u in (response.json().get("data") or []) if u.get("id") and u.get("username")]


def list_user_tweets(token: str, user_id: str, pages: int = 2) -> list[dict]:
    return _paged_timeline(
        token,
        f"/users/{user_id}/tweets",
        "x_author",
        pages,
        kind="lookup",
        extra_params={"exclude": "replies,retweets"},
    )


def discover_publisher(token: str, publisher: str, pages: int = 2) -> tuple[list[dict], dict]:
    handle = parse_publisher(publisher)
    profile = None
    if handle and " " not in handle:
        try:
            profile = lookup_username(token, handle)
        except ValueError:
            profile = None
    if not profile:
        matches = search_users(token, publisher, limit=5)
        if not matches:
            raise ValueError(f"No publisher found for “{publisher}”. Try their exact @handle.")
        profile = matches[0]
    posts = list_user_tweets(token, profile["id"], pages)
    # Also pull recent search from:handle in case timeline access is thin.
    username = profile.get("username") or handle
    if username:
        try:
            posts.extend(search_recent(token, f"from:{username}", pages=1, sort="relevancy"))
        except Exception:
            pass
    seen, out = set(), []
    for post in posts:
        eid = post.get("external_id")
        if not eid or eid in seen:
            continue
        seen.add(eid)
        out.append({**post, "source": "x_author"})
    meta = {
        "id": profile.get("id"),
        "name": profile.get("name") or username,
        "username": username,
        "handle": f"@{username}" if username else "",
        "followers": int((profile.get("public_metrics") or {}).get("followers_count") or 0),
    }
    return out, meta


def fetch_tweet(token: str, tweet_id: str) -> dict | None:
    params = dict(_TIMELINE_PARAMS)
    params.pop("max_results", None)
    response = requests.get(f"{API}/tweets/{tweet_id}", headers=_bearer(token), params=params, timeout=30)
    _raise_read(response, kind="lookup")
    posts = _normalize_timeline(response.json(), "x_lookup")
    return posts[0] if posts else None


def like_tweet(token: str, user_id: str, tweet_id: str) -> None:
    response = requests.post(
        f"{API}/users/{user_id}/likes",
        headers={**_bearer(token), "Content-Type": "application/json"},
        json={"tweet_id": str(tweet_id)},
        timeout=20,
    )
    if response.status_code == 401:
        raise PermissionError("X rejected the access token")
    if response.status_code == 403:
        raise PermissionError("X needs like permission. Reconnect the channel in Postry.")
    if response.status_code == 429:
        raise TimeoutError("X rate limit. Postry will try again shortly.")
    if response.status_code not in (200, 201):
        raise ValueError(_error(response))


def unlike_tweet(token: str, user_id: str, tweet_id: str) -> None:
    response = requests.delete(f"{API}/users/{user_id}/likes/{tweet_id}", headers=_bearer(token), timeout=20)
    if response.status_code == 401:
        raise PermissionError("X rejected the access token")
    if response.status_code == 403:
        raise PermissionError("X needs like permission. Reconnect the channel in Postry.")
    if response.status_code == 429:
        raise TimeoutError("X rate limit. Postry will try again shortly.")
    if response.status_code not in (200, 204):
        raise ValueError(_error(response))


def list_mentions(token: str, user_id: str) -> list[dict]:
    """Recent posts that mention this X account. Public replies, not private DMs."""
    response = requests.get(
        f"{API}/users/{user_id}/mentions",
        headers=_bearer(token),
        params={
            "max_results": 20,
            "tweet.fields": "created_at,author_id,text,conversation_id",
            "expansions": "author_id",
            "user.fields": "name,username",
        },
        timeout=20,
    )
    _raise_read(response, kind="mentions")
    body = response.json()
    posts = _normalize_timeline(body, "x_mentions")
    created = {str(tweet.get("id") or ""): tweet.get("created_at") or "" for tweet in body.get("data") or []}
    for post in posts:
        post["created_at"] = created.get(post["external_id"]) or ""
        post["kind"] = "mention"
        post["cid"] = ""
    return [post for post in posts if post.get("external_id") and post.get("text")]


def reply_tweet(token: str, tweet_id: str, text: str) -> str:
    body = {"text": text.strip(), "reply": {"in_reply_to_tweet_id": str(tweet_id)}}
    response = requests.post(
        f"{API}/tweets",
        headers={**_bearer(token), "Content-Type": "application/json"},
        json=body,
        timeout=20,
    )
    if response.status_code == 401:
        raise PermissionError("X rejected the access token")
    if response.status_code == 403:
        raise PermissionError("X denied that reply. Reconnect the channel in Postry.")
    if response.status_code == 429:
        raise TimeoutError("X rate limit. Postry will try again shortly.")
    if response.status_code not in (200, 201):
        raise ValueError(_error(response))
    reply_id = (response.json().get("data") or {}).get("id")
    if not reply_id:
        raise ValueError("X did not return a reply id")
    return str(reply_id)
