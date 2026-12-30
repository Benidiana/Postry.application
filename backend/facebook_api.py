"""Facebook Page OAuth, publishing, comments, and token refresh."""
from __future__ import annotations

import os
import re
from typing import Any
from urllib.parse import urlencode, urlparse

import requests

GRAPH = "https://graph.facebook.com/v21.0"
AUTH_URL = "https://www.facebook.com/v21.0/dialog/oauth"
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


def refresh_token(access_token: str, page_id: str = "") -> dict[str, Any]:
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
    fresh = response.json()
    if page_id:
        # Stored credential is a Page token; exchange returns a user token.
        # Re-fetch the Page token so publishing keeps Page identity.
        pages = requests.get(
            f"{GRAPH}/me/accounts",
            params={"fields": "id,access_token", "access_token": fresh["access_token"]},
            timeout=25,
        )
        if pages.status_code == 200:
            for page in pages.json().get("data") or []:
                if str(page.get("id")) == str(page_id) and page.get("access_token"):
                    return {**fresh, "access_token": page["access_token"]}
        raise PermissionError("Facebook Page token could not be refreshed. Reconnect the Page.")
    return fresh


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


POST_FIELDS = (
    "id,message,story,created_time,permalink_url,full_picture,shares,"
    "likes.summary(true),comments.summary(true),reactions.summary(true),from,"
    "attachments{media_type,media,url,subattachments}"
)
PUBLIC_FEED_NOTE = (
    "Facebook Page Public Content Access is required to read other Pages’ posts. "
    "Postry can still load this Page’s own posts and engagement."
)
PAGE_PATH_SKIP = {"profile.php", "watch", "groups", "events", "reel", "share", "photo.php", "permalink.php"}
PAGE_REF_RE = re.compile(r"^[A-Za-z0-9.]{2,75}$")


def _graph_error(response: requests.Response, fallback: str) -> str:
    try:
        err = (response.json() or {}).get("error") or {}
        if isinstance(err, dict):
            return err.get("message") or fallback
        return str(err) or fallback
    except Exception:
        return fallback


def _raise_fb(response: requests.Response, fallback: str) -> None:
    if response.status_code in (401, 403):
        raise PermissionError(_graph_error(response, fallback) or "Facebook needs to be reconnected.")
    if response.status_code == 429:
        raise TimeoutError("Facebook rate limit. Try again shortly.")
    if response.status_code >= 400:
        raise ValueError(_graph_error(response, fallback))


def _summary_count(block: dict | None) -> int:
    return int(((block or {}).get("summary") or {}).get("total_count") or 0)


def _fb_media(post: dict) -> list[dict]:
    out = []
    picture = (post.get("full_picture") or "").strip()
    attachments = ((post.get("attachments") or {}).get("data")) or []
    for attachment in attachments:
        media_type = (attachment.get("media_type") or attachment.get("type") or "").lower()
        media = attachment.get("media") or {}
        image = ((media.get("image") or {}).get("src") or "").strip()
        source = (media.get("source") or "").strip()
        if media_type in ("video", "video_inline") and (source or image or picture):
            out.append({"kind": "video", "url": source or image or picture, "poster": image or picture})
        elif image or picture:
            out.append({"kind": "image", "url": image or picture, "poster": image or picture})
        for child in ((attachment.get("subattachments") or {}).get("data")) or []:
            child_media = child.get("media") or {}
            child_image = ((child_media.get("image") or {}).get("src") or "").strip()
            if child_image:
                out.append({"kind": "image", "url": child_image, "poster": child_image})
    if not out and picture:
        out.append({"kind": "image", "url": picture, "poster": picture})
    return out[:8]


def normalize_post(post: dict, source: str, page_name: str = "", followers: int = 0) -> dict | None:
    post_id = str(post.get("id") or "").strip()
    text = (post.get("message") or post.get("story") or "").strip()
    if not post_id or not text:
        return None
    author = post.get("from") or {}
    likes = _summary_count(post.get("likes")) or _summary_count(post.get("reactions"))
    comments = _summary_count(post.get("comments"))
    shares = int((post.get("shares") or {}).get("count") or 0)
    views = max(likes * 25 + shares * 50 + comments * 10, likes, shares)
    name = author.get("name") or page_name or "Facebook Page"
    return {
        "external_id": post_id,
        "cid": post_id,
        "platform": "facebook",
        "author_name": name,
        "author_handle": name,
        "followers": int(followers or 0),
        "text": text,
        "url": post.get("permalink_url") or f"https://www.facebook.com/{post_id}",
        "views": views,
        "likes": likes,
        "reposts": shares,
        "replies": comments,
        "format": "story",
        "posted_at": post.get("created_time") or "",
        "media": _fb_media(post),
        "source": source,
    }


def page_followers(token: str, page_id: str) -> int:
    if not page_id:
        return 0
    response = requests.get(
        f"{GRAPH}/{page_id}",
        params={"fields": "followers_count,fan_count,name", "access_token": token},
        timeout=20,
    )
    if response.status_code != 200:
        return 0
    data = response.json() or {}
    return int(data.get("followers_count") or data.get("fan_count") or 0)


def parse_page_ref(value: str) -> str:
    raw = (value or "").strip()
    if not raw:
        return ""
    raw = raw.lstrip("@").strip()
    if "facebook.com" in raw.lower() or "fb.com" in raw.lower():
        parsed = urlparse(raw if "://" in raw else f"https://{raw}")
        parts = [p for p in (parsed.path or "").split("/") if p]
        if parts and parts[0].lower() == "pages" and len(parts) >= 3:
            raw = parts[-1]
        elif parts:
            raw = parts[0]
        else:
            raw = ""
    raw = raw.strip().strip("/")
    if not raw or raw.lower() in PAGE_PATH_SKIP:
        return ""
    return raw


def looks_like_page_ref(value: str) -> bool:
    raw = (value or "").strip()
    ref = parse_page_ref(raw)
    if not ref or " " in ref:
        return False
    if raw.startswith("@") or "facebook.com" in raw.lower() or "fb.com" in raw.lower() or ref.isdigit():
        return True
    return bool(PAGE_REF_RE.fullmatch(ref))


def lookup_page(token: str, value: str) -> dict:
    ref = parse_page_ref(value)
    if not ref:
        raise ValueError("Add a Facebook Page handle or ID.")
    response = requests.get(
        f"{GRAPH}/{ref}",
        params={"fields": "id,name,username,fan_count,followers_count", "access_token": token},
        timeout=20,
    )
    if response.status_code in (400, 403, 404):
        raise PermissionError(PUBLIC_FEED_NOTE)
    _raise_fb(response, "Facebook Page lookup failed")
    data = response.json() or {}
    page_id = str(data.get("id") or "")
    if not page_id:
        raise PermissionError(PUBLIC_FEED_NOTE)
    username = data.get("username") or ref
    return {
        "id": page_id,
        "name": data.get("name") or username,
        "username": username,
        "handle": username,
        "followers": int(data.get("followers_count") or data.get("fan_count") or 0),
    }


def list_page_posts(
    token: str,
    page_id: str,
    pages: int = 2,
    source: str = "facebook_following",
    page_name: str = "",
    *,
    public: bool = False,
) -> list[dict]:
    if not page_id:
        raise ValueError("Facebook Page id is missing. Reconnect the account.")
    followers = page_followers(token, page_id)
    out: list[dict] = []
    url = f"{GRAPH}/{page_id}/posts"
    params = {"fields": POST_FIELDS, "access_token": token, "limit": 25}
    for _ in range(max(1, pages)):
        response = requests.get(url, params=params, timeout=25)
        if response.status_code >= 400 and url.endswith("/posts"):
            url = f"{GRAPH}/{page_id}/feed"
            response = requests.get(url, params=params, timeout=25)
        if public and response.status_code in (400, 403, 404):
            raise PermissionError(PUBLIC_FEED_NOTE)
        _raise_fb(response, "Facebook Page posts could not be loaded")
        body = response.json()
        for post in body.get("data") or []:
            normalized = normalize_post(post, source, page_name=page_name, followers=followers)
            if normalized:
                out.append(normalized)
        next_url = ((body.get("paging") or {}).get("next")) or ""
        if not next_url:
            break
        url = next_url
        params = None
    return out


def fetch_public_page_posts(token: str, value: str, pages: int = 1, source: str = "facebook_search") -> tuple[list[dict], dict]:
    page = lookup_page(token, value)
    posts = list_page_posts(
        token,
        page["id"],
        pages=max(1, pages),
        source=source,
        page_name=page.get("name") or "",
        public=True,
    )
    for post in posts:
        if page.get("followers"):
            post["followers"] = page["followers"]
        if page.get("name"):
            post["author_name"] = page["name"]
            post["author_handle"] = page.get("handle") or page["name"]
    return posts, page


def search_page_posts(token: str, query: str, pages: int = 1) -> list[dict]:
    q = (query or "").strip()
    if not q:
        raise ValueError("Add a Facebook search query.")
    if looks_like_page_ref(q):
        posts, _page = fetch_public_page_posts(token, q, pages=pages, source="facebook_search")
        if posts:
            return posts
    response = requests.get(
        f"{GRAPH}/pages/search",
        params={"q": q, "fields": "id,name,fan_count", "access_token": token, "limit": 5},
        timeout=25,
    )
    if response.status_code in (400, 403):
        raise PermissionError(PUBLIC_FEED_NOTE)
    _raise_fb(response, "Facebook Page search failed")
    posts: list[dict] = []
    for page in response.json().get("data") or []:
        page_id = str(page.get("id") or "")
        if not page_id:
            continue
        try:
            found = list_page_posts(
                token,
                page_id,
                pages=max(1, pages),
                source="facebook_search",
                page_name=page.get("name") or "",
                public=True,
            )
        except Exception:
            continue
        needle = q.lower()
        posts.extend([p for p in found if needle in (p.get("text") or "").lower() or needle in (p.get("author_name") or "").lower() or looks_like_page_ref(q)])
    if not posts:
        raise PermissionError(PUBLIC_FEED_NOTE)
    return posts


def discover_publisher(token: str, publisher: str, page_id: str = "", pages: int = 1, page_name: str = "") -> tuple[list[dict], dict]:
    target_id = page_id
    name = page_name or publisher
    ref = parse_page_ref(publisher)
    connected_names = {(page_name or "").lower(), (page_id or "").lower(), (page_name or "").lstrip("@").lower()}
    if ref and ref.lower() not in connected_names:
        try:
            posts, page = fetch_public_page_posts(token, ref, pages=pages, source="facebook_author")
            if posts:
                return posts, page
        except PermissionError:
            pass
        try:
            found = search_page_posts(token, publisher, pages=pages)
            if found:
                return found, {
                    "id": found[0].get("cid") or "",
                    "name": found[0].get("author_name") or publisher,
                    "handle": found[0].get("author_handle") or publisher,
                    "followers": found[0].get("followers") or 0,
                }
        except PermissionError:
            pass
    posts = list_page_posts(token, target_id, pages=pages, source="facebook_author", page_name=name)
    needle = (publisher or "").strip().lower()
    if needle:
        filtered = [p for p in posts if needle in (p.get("text") or "").lower() or needle in (p.get("author_name") or "").lower()]
        posts = filtered or posts
    return posts, {"id": target_id, "name": name, "handle": name, "followers": page_followers(token, target_id)}


def list_trending(token: str, page_id: str, pages: int = 1, page_name: str = "") -> list[dict]:
    posts: list[dict] = []
    try:
        posts.extend(list_page_posts(token, page_id, pages=max(1, pages), source="facebook_trending", page_name=page_name))
    except Exception:
        pass
    for seed in ("startup", "marketing", "AI"):
        try:
            posts.extend(search_page_posts(token, seed, pages=1))
        except Exception:
            continue
    seen, out = set(), []
    for post in posts:
        eid = post.get("external_id")
        if not eid or eid in seen:
            continue
        seen.add(eid)
        out.append({**post, "source": "facebook_trending"})
    return out


def comment_on_post(token: str, post_id: str, text: str) -> str:
    if not post_id:
        raise ValueError("This Facebook post can’t be commented on from Postry.")
    response = requests.post(
        f"{GRAPH}/{post_id}/comments",
        data={"message": text, "access_token": token},
        timeout=25,
    )
    if response.status_code in (401, 403):
        raise PermissionError(_graph_error(response, "Facebook restricted commenting on this post."))
    if response.status_code != 200 or not response.json().get("id"):
        raise ValueError(_graph_error(response, "Facebook rejected the comment"))
    return str(response.json()["id"])


def like_object(token: str, object_id: str) -> None:
    if not object_id:
        raise ValueError("This Facebook post can’t be liked from Postry.")
    response = requests.post(
        f"{GRAPH}/{object_id}/likes",
        data={"access_token": token},
        timeout=20,
    )
    if response.status_code in (401, 403):
        raise PermissionError(_graph_error(response, "Facebook restricted liking this post with the Page token."))
    if response.status_code != 200:
        raise ValueError(_graph_error(response, "Facebook rejected the like"))


def unlike_object(token: str, object_id: str) -> None:
    if not object_id:
        raise ValueError("This Facebook post can’t be unliked from Postry.")
    response = requests.delete(
        f"{GRAPH}/{object_id}/likes",
        params={"access_token": token},
        timeout=20,
    )
    if response.status_code in (401, 403):
        raise PermissionError(_graph_error(response, "Facebook restricted unliking this post with the Page token."))
    if response.status_code not in (200, 204):
        raise ValueError(_graph_error(response, "Facebook rejected the unlike"))
