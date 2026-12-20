"""Public Facebook Page, LinkedIn, and TikTok discovery without partner APIs.

Uses public web search (Google News RSS, with Bing RSS and DuckDuckGo HTML
fallbacks) plus public metadata on the canonical post URL. TikTok videos are
enriched with the public oEmbed endpoint and the public video page. Results
are real fetched posts only — never mock or hardcoded samples.
"""
from __future__ import annotations

import hashlib
import html
import json
import re
import threading
import time
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser
from typing import Any
from urllib.parse import parse_qs, unquote, urlparse

import requests

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
TIMEOUT = 8
CACHE_TTL = 90
RESOLVE_CACHE_TTL = 900
MAX_RESULTS = 40
RESOLVE_WORKERS = 3
_GOOGLE_BLOCKED_UNTIL = 0.0

FACEBOOK_HOSTS = {"facebook.com", "www.facebook.com", "m.facebook.com", "web.facebook.com", "fb.com", "www.fb.com"}
LINKEDIN_HOSTS = {"linkedin.com", "www.linkedin.com"}
TIKTOK_HOSTS = {
    "tiktok.com", "www.tiktok.com", "m.tiktok.com", "vm.tiktok.com", "vt.tiktok.com",
    "www.vm.tiktok.com", "www.vt.tiktok.com",
}
FACEBOOK_SKIP_PATHS = {
    "login", "login.php", "recover", "watch", "marketplace", "gaming", "ads",
    "business", "privacy", "policies", "help", "settings", "bookmarks",
}
TIKTOK_SKIP_PATHS = {
    "login", "signup", "foryou", "following", "live", "upload", "explore",
    "messages", "setting", "settings", "about", "legal", "privacy",
}
GENERIC_IMAGE_MARKERS = (
    "static.licdn.com/aero-v1/",
    "static.xx.fbcdn.net/rsrc.php",
)

_CACHE: dict[str, tuple[float, Any]] = {}
_CACHE_LOCK = threading.Lock()

_TAG_RE = re.compile(r"<[^>]+>")
_WS_RE = re.compile(r"\s+")
_FB_POST_ID_RE = re.compile(
    r"(?:/posts/|/videos/|/photos/[^/]+/|/permalink/|story_fbid=|fbid=|/reel/)(\d{5,})",
    re.I,
)
_FB_TRAILING_ID_RE = re.compile(r"/(\d{8,})/?$")
_LI_ACTIVITY_RE = re.compile(r"(?:activity|ugcPost|share)[-:](\d{5,})", re.I)
_LI_POST_HANDLE_RE = re.compile(r"/posts/([^/_?]+)", re.I)
_TT_VIDEO_RE = re.compile(r"/(?:video|photo)/(\d{5,})", re.I)
_TT_HANDLE_RE = re.compile(r"/@([^/?#]+)", re.I)
_TT_PLAYER_RE = re.compile(r"tiktok\.com/(?:player/v1|embed(?:/v2)?)/(\d{5,})", re.I)
_HASHTAG_RE = re.compile(r"^#([\w.]+)$")
_TT_VIDEO_URL_RE = re.compile(
    r"https://(?:www\.)?tiktok\.com/@[^/\s\"')]+/(?:video|photo)/\d{5,}",
    re.I,
)
_COUNT_RE = re.compile(
    r"([\d,.]+)\s*([KMB])?\s*(likes?|reactions?|comments?|replies|shares?|reposts?|views?)",
    re.I,
)


def clear_cache() -> None:
    global _GOOGLE_BLOCKED_UNTIL
    with _CACHE_LOCK:
        _CACHE.clear()
    _GOOGLE_BLOCKED_UNTIL = 0.0


def _cache_get(key: str) -> Any | None:
    now = time.time()
    with _CACHE_LOCK:
        hit = _CACHE.get(key)
        if not hit:
            return None
        expires, value = hit
        if expires < now:
            _CACHE.pop(key, None)
            return None
        return value


def _cache_set(key: str, value: Any, ttl: int = CACHE_TTL) -> None:
    with _CACHE_LOCK:
        _CACHE[key] = (time.time() + ttl, value)


def _google_blocked() -> bool:
    return time.time() < _GOOGLE_BLOCKED_UNTIL


def _mark_google_blocked(seconds: int = 120) -> None:
    global _GOOGLE_BLOCKED_UNTIL
    _GOOGLE_BLOCKED_UNTIL = time.time() + seconds


def _headers(accept: str = "*/*") -> dict[str, str]:
    return {
        "User-Agent": USER_AGENT,
        "Accept": accept,
        "Accept-Language": "en-US,en;q=0.9",
    }


def _http_get(url: str, *, params: dict | None = None, accept: str = "*/*", timeout: int = TIMEOUT) -> requests.Response:
    return requests.get(
        url,
        params=params,
        headers=_headers(accept),
        timeout=timeout,
        allow_redirects=True,
    )


def _http_post(url: str, *, data: dict, timeout: int = TIMEOUT) -> requests.Response:
    return requests.post(
        url,
        data=data,
        headers={**_headers("*/*"), "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8"},
        timeout=timeout,
        allow_redirects=True,
    )


def _strip_html(value: str) -> str:
    text = html.unescape(_TAG_RE.sub(" ", value or ""))
    return _WS_RE.sub(" ", text).strip()


def _parse_count(raw: str, suffix: str | None) -> int:
    try:
        number = float((raw or "0").replace(",", ""))
    except ValueError:
        return 0
    factor = {"": 1, "K": 1_000, "M": 1_000_000, "B": 1_000_000_000}.get((suffix or "").upper(), 1)
    return int(number * factor)


def parse_engagement(text: str) -> dict[str, int]:
    likes = comments = shares = views = 0
    for raw, suffix, kind in _COUNT_RE.findall(text or ""):
        value = _parse_count(raw, suffix)
        key = kind.lower()
        if key.startswith("like") or key.startswith("reaction"):
            likes = max(likes, value)
        elif key.startswith("comment") or key.startswith("repl"):
            comments = max(comments, value)
        elif key.startswith("share") or key.startswith("repost"):
            shares = max(shares, value)
        elif key.startswith("view"):
            views = max(views, value)
    return {"likes": likes, "replies": comments, "reposts": shares, "views": views}


def _rfc822_iso(value: str) -> str:
    raw = (value or "").strip()
    if not raw:
        return ""
    try:
        parsed = parsedate_to_datetime(raw)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        return parsed.astimezone(timezone.utc).isoformat()
    except Exception:
        return ""


def _host(url: str) -> str:
    try:
        return (urlparse(url).hostname or "").lower()
    except Exception:
        return ""


def _path(url: str) -> str:
    try:
        return urlparse(url).path or ""
    except Exception:
        return ""


def is_facebook_url(url: str) -> bool:
    host = _host(url)
    return host in FACEBOOK_HOSTS or host.endswith(".facebook.com")


def is_linkedin_url(url: str) -> bool:
    host = _host(url)
    return host in LINKEDIN_HOSTS or host.endswith(".linkedin.com")


def is_tiktok_url(url: str) -> bool:
    host = _host(url)
    return host in TIKTOK_HOSTS or host.endswith(".tiktok.com")


def canonical_facebook_url(url: str) -> str:
    raw = (url or "").strip()
    if not raw:
        return ""
    parsed = urlparse(raw if "://" in raw else f"https://{raw}")
    host = (parsed.hostname or "").lower()
    if host not in FACEBOOK_HOSTS and not host.endswith(".facebook.com"):
        return ""
    path = parsed.path or "/"
    query = parse_qs(parsed.query or "")
    if path.rstrip("/").endswith("permalink.php") or path.rstrip("/").endswith("story.php"):
        story = (query.get("story_fbid") or query.get("fbid") or [""])[0]
        page = (query.get("id") or [""])[0]
        if story and page:
            return f"https://www.facebook.com/{page}/posts/{story}"
        if story:
            return f"https://www.facebook.com/permalink.php?story_fbid={story}"
    clean = path.rstrip("/") or "/"
    return f"https://www.facebook.com{clean}"


def canonical_linkedin_url(url: str) -> str:
    raw = (url or "").strip()
    if not raw:
        return ""
    parsed = urlparse(raw if "://" in raw else f"https://{raw}")
    host = (parsed.hostname or "").lower()
    if host not in LINKEDIN_HOSTS and not host.endswith(".linkedin.com"):
        return ""
    path = (parsed.path or "/").rstrip("/") or "/"
    return f"https://www.linkedin.com{path}"


def canonical_tiktok_url(url: str) -> str:
    raw = (url or "").strip()
    if not raw:
        return ""
    parsed = urlparse(raw if "://" in raw else f"https://{raw}")
    host = (parsed.hostname or "").lower()
    if host not in TIKTOK_HOSTS and not host.endswith(".tiktok.com"):
        return ""
    path = parsed.path or "/"
    video = _TT_VIDEO_RE.search(path)
    handle = _TT_HANDLE_RE.search(path)
    kind = "photo" if "/photo/" in path.lower() else "video"
    if video and handle:
        return f"https://www.tiktok.com/@{handle.group(1)}/{kind}/{video.group(1)}"
    if video:
        return f"https://www.tiktok.com/{kind}/{video.group(1)}"
    clean = path.rstrip("/") or "/"
    return f"https://www.tiktok.com{clean}"


def looks_like_facebook_post(url: str) -> bool:
    canon = canonical_facebook_url(url)
    if not canon:
        return False
    path = _path(canon).strip("/").lower()
    if not path:
        return False
    first = path.split("/", 1)[0]
    if first in FACEBOOK_SKIP_PATHS:
        return False
    lowered = canon.lower()
    return any(token in lowered for token in (
        "/posts/", "/videos/", "/photos/", "/permalink.php", "/reel/",
        "/share/", "story_fbid=", "/photo.php",
    )) or bool(_FB_TRAILING_ID_RE.search(_path(canon)))


def looks_like_linkedin_post(url: str) -> bool:
    canon = canonical_linkedin_url(url)
    if not canon:
        return False
    path = _path(canon).lower()
    return any(token in path for token in ("/posts/", "/pulse/", "/feed/update/"))


def looks_like_tiktok_post(url: str) -> bool:
    raw = (url or "").strip()
    if not raw:
        return False
    if _TT_PLAYER_RE.search(raw):
        return True
    canon = canonical_tiktok_url(raw)
    if not canon:
        return False
    path = _path(canon).strip("/").lower()
    if not path:
        return False
    first = path.split("/", 1)[0]
    if first in TIKTOK_SKIP_PATHS:
        return False
    return bool(_TT_VIDEO_RE.search(_path(canon)))


def facebook_external_id(url: str) -> str:
    canon = canonical_facebook_url(url) or url
    match = _FB_POST_ID_RE.search(canon) or _FB_TRAILING_ID_RE.search(_path(canon))
    if match:
        return match.group(1)
    return hashlib.sha1(canon.encode("utf-8")).hexdigest()[:16]


def linkedin_external_id(url: str) -> str:
    canon = canonical_linkedin_url(url) or url
    match = _LI_ACTIVITY_RE.search(canon)
    if match:
        return f"li-{match.group(1)}"
    slug = _path(canon).strip("/").replace("/", "-")
    return slug[:80] or hashlib.sha1(canon.encode("utf-8")).hexdigest()[:16]


def tiktok_external_id(url: str) -> str:
    raw = url or ""
    match = _TT_VIDEO_RE.search(raw) or _TT_PLAYER_RE.search(raw) or _TT_VIDEO_RE.search(canonical_tiktok_url(raw) or "")
    if match:
        return match.group(1)
    canon = canonical_tiktok_url(raw) or raw
    return hashlib.sha1(canon.encode("utf-8")).hexdigest()[:16]


def facebook_author_from_url(url: str) -> tuple[str, str]:
    path = _path(canonical_facebook_url(url) or url).strip("/")
    parts = [p for p in path.split("/") if p]
    if not parts:
        return "Facebook Page", ""
    if parts[0].lower() in {"permalink.php", "story.php", "photo.php", "watch"}:
        return "Facebook Page", ""
    handle = parts[0]
    name = handle.replace(".", " ").replace("-", " ").strip() or "Facebook Page"
    return name, handle


def tiktok_author_from_url(url: str) -> tuple[str, str]:
    path = _path(canonical_tiktok_url(url) or url)
    match = _TT_HANDLE_RE.search(path)
    if match:
        handle = match.group(1)
        name = handle.replace(".", " ").replace("_", " ").strip() or "TikTok"
        return name, handle
    return "TikTok", ""


def linkedin_author_from_url(url: str) -> tuple[str, str]:
    canon = canonical_linkedin_url(url) or url
    match = _LI_POST_HANDLE_RE.search(canon)
    if match:
        handle = match.group(1)
        name = handle.replace("-", " ").strip() or "LinkedIn"
        return name, handle
    path = _path(canon).strip("/")
    if path.startswith("pulse/"):
        slug = path.split("/", 1)[-1]
        bits = [b for b in slug.split("-") if b]
        if len(bits) >= 2:
            handle = "-".join(bits[-3:-1]) if len(bits) > 3 else bits[-2]
            return handle.replace("-", " "), handle
    return "LinkedIn", ""


def _clean_title(title: str, platform: str) -> str:
    text = _strip_html(title)
    suffixes = (
        " - Facebook", " | Facebook", " · Facebook", " Facebook",
        " - LinkedIn", " | LinkedIn", " · LinkedIn", " LinkedIn",
        " - TikTok", " | TikTok", " · TikTok", " TikTok",
    )
    changed = True
    while changed and text:
        changed = False
        for suffix in suffixes:
            if text.endswith(suffix):
                text = text[: -len(suffix)].strip(" -|·")
                changed = True
    if platform == "facebook" and ". ." in text:
        # Google News often prefixes "Author. . post text"
        text = text.split(". .", 1)[-1].strip() or text
    return text


def _author_from_title(title: str, platform: str) -> str:
    text = _strip_html(title)
    if platform == "facebook" and ". ." in text:
        return text.split(". .", 1)[0].strip()
    if platform == "linkedin" and text.endswith(" - LinkedIn"):
        body = text[: -len(" - LinkedIn")]
        if " on LinkedIn:" in body:
            return body.split(" on LinkedIn:", 1)[0].strip()
        if body.endswith("’s Post") or body.endswith("'s Post"):
            return re.sub(r"[’']s Post$", "", body).strip()
    if platform == "linkedin" and " | " in text:
        return text.rsplit(" | ", 1)[-1].replace(" - LinkedIn", "").strip()
    if platform == "tiktok":
        tagged = re.search(r"^(.*?)\s*\(@([^)]+)\)\s*$", text.replace(" - TikTok", "").strip())
        if tagged:
            return tagged.group(1).strip()
    return ""


def _views_from_engagement(likes: int, replies: int, reposts: int, views: int) -> int:
    if views:
        return views
    derived = likes * 25 + reposts * 50 + replies * 10
    return max(derived, likes, reposts)


def normalize_public_post(
    *,
    platform: str,
    url: str,
    title: str,
    snippet: str,
    published: str = "",
    source: str,
    media: list[dict] | None = None,
    likes: int = 0,
    replies: int = 0,
    reposts: int = 0,
    views: int = 0,
    author_name: str = "",
    author_handle: str = "",
    author_avatar: str = "",
) -> dict | None:
    if platform == "facebook":
        canon = canonical_facebook_url(url)
        if not canon or not looks_like_facebook_post(canon):
            return None
        external_id = facebook_external_id(canon)
        default_name, default_handle = facebook_author_from_url(canon)
    elif platform == "linkedin":
        canon = canonical_linkedin_url(url)
        if not canon or not looks_like_linkedin_post(canon):
            return None
        external_id = linkedin_external_id(canon)
        default_name, default_handle = linkedin_author_from_url(canon)
    elif platform == "tiktok":
        canon = canonical_tiktok_url(url) or url
        if _TT_PLAYER_RE.search(url or ""):
            video_id = tiktok_external_id(url)
            handle = (author_handle or "").lstrip("@")
            canon = f"https://www.tiktok.com/@{handle}/video/{video_id}" if handle else f"https://www.tiktok.com/video/{video_id}"
        if not canon or not looks_like_tiktok_post(canon):
            return None
        external_id = tiktok_external_id(canon)
        default_name, default_handle = tiktok_author_from_url(canon)
    else:
        return None

    text = _clean_title(title, platform) or _clean_title(snippet, platform)
    snippet_text = _clean_title(snippet, platform)
    if snippet_text and snippet_text not in text and len(snippet_text) > len(text):
        text = snippet_text
    if not text:
        return None

    parsed = parse_engagement(f"{title} {snippet}")
    likes = likes or parsed["likes"]
    replies = replies or parsed["replies"]
    reposts = reposts or parsed["reposts"]
    views = _views_from_engagement(likes, replies, reposts, views or parsed["views"])
    name = (author_name or _author_from_title(title, platform) or default_name).strip() or default_name
    handle = (author_handle or default_handle or name).strip()
    cleaned_media = []
    for item in media or []:
        media_url = (item.get("url") or "").strip()
        if not media_url.startswith("https://"):
            continue
        if any(marker in media_url for marker in GENERIC_IMAGE_MARKERS):
            continue
        cleaned_media.append({
            "kind": item.get("kind") if item.get("kind") in ("image", "video") else "image",
            "url": media_url,
            "poster": (item.get("poster") or media_url).strip(),
        })
    return {
        "external_id": external_id,
        "cid": external_id,
        "platform": platform,
        "author_name": name,
        "author_handle": handle,
        "followers": 0,
        "text": text[:4000],
        "url": canon,
        "views": views,
        "likes": likes,
        "reposts": reposts,
        "replies": replies,
        "format": "story",
        "posted_at": published or "",
        "media": cleaned_media[:8],
        "source": source,
        "remote_engage": False,
        "author_avatar": (author_avatar or "").strip(),
    }


def dedupe_public_posts(items: list[dict]) -> list[dict]:
    seen_ids: set[str] = set()
    seen_urls: set[str] = set()
    out: list[dict] = []
    for item in items:
        platform = item.get("platform") or ""
        external_id = str(item.get("external_id") or "").strip()
        url = (item.get("url") or "").strip().rstrip("/").lower()
        id_key = f"{platform}:{external_id}" if external_id else ""
        if id_key and id_key in seen_ids:
            continue
        if url and url in seen_urls:
            continue
        if id_key:
            seen_ids.add(id_key)
        if url:
            seen_urls.add(url)
        out.append(item)
    return out


def merge_official_and_public(official: list[dict], public: list[dict]) -> list[dict]:
    """Keep official API posts first, then add public posts that are not duplicates."""
    merged = dedupe_public_posts(list(official or []))
    seen_ids = {f"{p.get('platform')}:{p.get('external_id')}" for p in merged if p.get("external_id")}
    seen_urls = {(p.get("url") or "").strip().rstrip("/").lower() for p in merged if p.get("url")}
    for item in public or []:
        id_key = f"{item.get('platform')}:{item.get('external_id')}"
        url = (item.get("url") or "").strip().rstrip("/").lower()
        if item.get("external_id") and id_key in seen_ids:
            continue
        if url and url in seen_urls:
            continue
        merged.append(item)
        if item.get("external_id"):
            seen_ids.add(id_key)
        if url:
            seen_urls.add(url)
    return merged


class _DDGParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.results: list[dict] = []
        self._href = ""
        self._capture = False
        self._text: list[str] = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        href = attrs.get("href") or ""
        cls = attrs.get("class") or ""
        if tag == "a" and ("result__a" in cls or "result-link" in cls or href.startswith("http")):
            self._href = href
            self._capture = True
            self._text = []

    def handle_endtag(self, tag):
        if tag == "a" and self._capture:
            title = _WS_RE.sub(" ", "".join(self._text)).strip()
            href = self._href
            if "uddg=" in href:
                qs = parse_qs(urlparse(href).query)
                href = unquote((qs.get("uddg") or [href])[0])
            if title and href.startswith("http"):
                self.results.append({"title": title, "url": href, "snippet": "", "published": ""})
            self._capture = False
            self._href = ""
            self._text = []

    def handle_data(self, data):
        if self._capture:
            self._text.append(data)


def _parse_google_news_rss(xml_text: str) -> list[dict]:
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError:
        return []
    out = []
    for item in root.findall(".//item"):
        title = item.findtext("title") or ""
        link = item.findtext("link") or ""
        guid = item.findtext("guid") or ""
        snippet = _strip_html(item.findtext("description") or "")
        published = _rfc822_iso(item.findtext("pubDate") or "")
        source = item.find("source")
        source_url = (source.attrib.get("url") if source is not None else "") or ""
        article_id = guid or ""
        if "/articles/" in link:
            article_id = link.split("/articles/", 1)[-1].split("?", 1)[0]
        if not title or not article_id:
            continue
        out.append({
            "title": title,
            "url": link,
            "snippet": snippet,
            "published": published,
            "article_id": article_id,
            "source_url": source_url,
            "provider": "google_news",
        })
    return out


def _parse_bing_rss(xml_text: str) -> list[dict]:
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError:
        return []
    out = []
    for item in root.findall(".//item"):
        title = item.findtext("title") or ""
        link = item.findtext("link") or ""
        snippet = _strip_html(item.findtext("description") or "")
        published = _rfc822_iso(item.findtext("pubDate") or "")
        if title and link:
            out.append({
                "title": title,
                "url": link,
                "snippet": snippet,
                "published": published,
                "article_id": "",
                "provider": "bing",
            })
    return out


def search_google_news(query: str, limit: int = MAX_RESULTS) -> list[dict]:
    response = _http_get(
        "https://news.google.com/rss/search",
        params={"q": query, "hl": "en-US", "gl": "US", "ceid": "US:en"},
        accept="application/rss+xml, application/xml, text/xml, */*",
    )
    if response.status_code == 429 or not (response.text or "").strip():
        # RSS is usually still available when article pages are challenged.
        try:
            mirror = _http_get(
                "https://r.jina.ai/https://news.google.com/rss/search",
                params={"q": query, "hl": "en-US", "gl": "US", "ceid": "US:en"},
                accept="text/plain",
                timeout=20,
            )
            parsed = _parse_google_news_rss(mirror.text or "")
            if parsed:
                return parsed[: max(limit * 2, limit)]
        except Exception:
            pass
        raise TimeoutError("Google News rate limit")
    if response.status_code >= 400:
        raise ValueError(f"Google News returned {response.status_code}")
    return _parse_google_news_rss(response.text)[: max(limit * 2, limit)]


def search_bing_rss(query: str, limit: int = MAX_RESULTS) -> list[dict]:
    response = _http_get(
        "https://www.bing.com/search",
        params={"q": query, "format": "rss"},
        accept="application/rss+xml, application/xml, text/xml, */*",
    )
    if response.status_code == 429:
        raise TimeoutError("Bing rate limit")
    if response.status_code >= 400:
        raise ValueError(f"Bing returned {response.status_code}")
    return _parse_bing_rss(response.text)[: max(limit * 2, limit)]


def search_ddg_html(query: str, limit: int = MAX_RESULTS) -> list[dict]:
    response = _http_get(
        "https://html.duckduckgo.com/html/",
        params={"q": query},
        accept="text/html,application/xhtml+xml",
    )
    if response.status_code == 429:
        raise TimeoutError("DuckDuckGo rate limit")
    if response.status_code >= 400:
        raise ValueError(f"DuckDuckGo returned {response.status_code}")
    parser = _DDGParser()
    parser.feed(response.text or "")
    return parser.results[: max(limit * 2, limit)]


def search_with_fallback(query: str, limit: int = MAX_RESULTS) -> list[dict]:
    cache_key = f"search:{query}:{limit}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached
    errors: list[str] = []
    for provider in (search_google_news, search_bing_rss, search_ddg_html):
        try:
            hits = provider(query, limit=limit)
        except Exception as exc:
            errors.append(f"{provider.__name__}: {exc}")
            continue
        if hits:
            _cache_set(cache_key, hits)
            return hits
    return []


def _extract_resolved_url(text: str, platform_hint: str = "") -> str:
    raw = text or ""
    final = re.search(r"Final URL:\s+(https://\S+)", raw)
    candidates = []
    if final:
        candidates.append(final.group(1).rstrip(").,]>\"'"))
    candidates.extend(re.findall(r"https://(?:www\.)?(?:facebook|linkedin)\.com/[^\s)\"']+", raw))
    candidates.extend(_TT_VIDEO_URL_RE.findall(raw))
    candidates.extend(re.findall(r"https://(?:vm|vt)\.tiktok\.com/[^\s)\"']+", raw))
    for candidate in candidates:
        if looks_like_facebook_post(candidate) or looks_like_linkedin_post(candidate) or looks_like_tiktok_post(candidate):
            return candidate
        if platform_hint == "facebook" and is_facebook_url(candidate):
            return candidate
        if platform_hint == "linkedin" and is_linkedin_url(candidate):
            return candidate
        if platform_hint == "tiktok" and is_tiktok_url(candidate):
            return candidate
    return ""


def resolve_via_jina(article_id: str) -> str:
    article_id = (article_id or "").strip()
    if not article_id:
        return ""
    target = f"https://news.google.com/rss/articles/{article_id}"
    try:
        response = _http_get(f"https://r.jina.ai/{target}", accept="text/plain", timeout=12)
    except Exception:
        return ""
    if response.status_code >= 400:
        return ""
    return _extract_resolved_url(response.text or "")


def resolve_google_news_url(article_id: str) -> str:
    article_id = (article_id or "").strip()
    if not article_id:
        return ""
    cache_key = f"gnews:{article_id}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached
    url = ""
    if not _google_blocked():
        for _attempt in range(2):
            try:
                page = _http_get(f"https://news.google.com/rss/articles/{article_id}", accept="text/html")
                if page.status_code == 429 or "google.com/sorry" in str(page.url or "") or "data-n-a-sg" not in (page.text or ""):
                    page = _http_get(f"https://news.google.com/articles/{article_id}", accept="text/html")
                if page.status_code == 429 or "google.com/sorry" in str(page.url or ""):
                    _mark_google_blocked()
                    break
                if page.status_code >= 400:
                    continue
                sig = re.search(r'data-n-a-sg="([^"]+)"', page.text or "")
                ts = re.search(r'data-n-a-ts="([^"]+)"', page.text or "")
                if not (sig and ts):
                    continue
                payload = [[
                    [
                        "Fbv4je",
                        json.dumps([
                            "garturlreq",
                            [[
                                "en-US", "US", ["FINANCE_TOP_INDICES", "WEB_TEST_1_0_0"], None, None, 1, 1,
                                "US:en", None, 180, None, None, None, None, None, 0, None, None,
                                [int(ts.group(1)), 0],
                            ], "en-US", "US", 1, [2, 3, 4, 8], 1, 0, "655000234", 0, 0, None, 0],
                            article_id,
                            int(ts.group(1)),
                            sig.group(1),
                        ]),
                        None,
                        "generic",
                    ]
                ]]
                resolved = _http_post(
                    "https://news.google.com/_/DotsSplashUi/data/batchexecute",
                    data={"f.req": json.dumps(payload)},
                )
                match = re.search(r'garturlres\\",\\"(https:[^\\]+)', resolved.text or "")
                url = match.group(1) if match else ""
                if url:
                    break
            except Exception:
                continue
    if not url:
        url = resolve_via_jina(article_id)
    if url:
        _cache_set(cache_key, url, ttl=RESOLVE_CACHE_TTL)
    return url


def _extract_json_ld(html_text: str) -> list[dict]:
    out = []
    for raw in re.findall(r'<script[^>]*type="application/ld\+json"[^>]*>(.*?)</script>', html_text or "", re.I | re.S):
        try:
            data = json.loads(raw)
        except Exception:
            continue
        if isinstance(data, list):
            out.extend([row for row in data if isinstance(row, dict)])
        elif isinstance(data, dict):
            out.append(data)
    return out


def _og_map(html_text: str) -> dict[str, str]:
    found = {}
    for key, value in re.findall(r'property="og:([^"]+)" content="([^"]*)"', html_text or ""):
        found[key] = html.unescape(value)
    for key, value in re.findall(r'content="([^"]*)" property="og:([^"]+)"', html_text or ""):
        found[value] = html.unescape(key)
    return found


def fetch_public_metadata(url: str) -> dict:
    cache_key = f"meta:{url}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached
    meta: dict[str, Any] = {}
    response = None
    for _attempt in range(2):
        try:
            response = _http_get(url, accept="text/html,application/xhtml+xml", timeout=TIMEOUT)
            if response.status_code < 400:
                break
        except Exception:
            response = None
    if response is None:
        return meta
    final = str(response.url or url)
    if response.status_code >= 400 or "login" in final.lower():
        _cache_set(cache_key, meta)
        return meta
    og = _og_map(response.text)
    if og.get("title"):
        meta["title"] = og["title"]
    if og.get("description"):
        meta["snippet"] = og["description"]
    image = (og.get("image") or "").strip()
    if image.startswith("https://") and not any(marker in image for marker in GENERIC_IMAGE_MARKERS):
        meta["media"] = [{"kind": "image", "url": image, "poster": image}]
    for block in _extract_json_ld(response.text):
        body = (block.get("articleBody") or block.get("headline") or block.get("description") or "").strip()
        if body and len(body) > len(meta.get("snippet") or ""):
            meta["snippet"] = body
        if block.get("datePublished") and not meta.get("published"):
            meta["published"] = str(block.get("datePublished"))
        author = block.get("author")
        if isinstance(author, dict) and author.get("name"):
            meta["author_name"] = author["name"]
        elif isinstance(author, list) and author and isinstance(author[0], dict) and author[0].get("name"):
            meta["author_name"] = author[0]["name"]
        stats = block.get("interactionStatistic") or []
        if isinstance(stats, dict):
            stats = [stats]
        likes = replies = reposts = 0
        for stat in stats:
            if not isinstance(stat, dict):
                continue
            kind = str(stat.get("interactionType") or "")
            count = int(stat.get("userInteractionCount") or 0)
            if "Like" in kind:
                likes = max(likes, count)
            elif "Comment" in kind:
                replies = max(replies, count)
            elif "Share" in kind:
                reposts = max(reposts, count)
        if block.get("commentCount"):
            replies = max(replies, int(block.get("commentCount") or 0))
        if likes:
            meta["likes"] = likes
        if replies:
            meta["replies"] = replies
        if reposts:
            meta["reposts"] = reposts
    if meta:
        _cache_set(cache_key, meta)
    return meta


def _resolve_hit_url(hit: dict, platform: str) -> str:
    url = (hit.get("url") or "").strip()
    if platform == "facebook" and looks_like_facebook_post(url):
        return canonical_facebook_url(url)
    if platform == "linkedin" and looks_like_linkedin_post(url):
        return canonical_linkedin_url(url)
    if platform == "tiktok":
        resolved_tt = resolve_tiktok_url(url)
        if resolved_tt:
            return resolved_tt
    article_id = (hit.get("article_id") or "").strip()
    if article_id:
        resolved = resolve_google_news_url(article_id)
        if platform == "facebook" and looks_like_facebook_post(resolved):
            return canonical_facebook_url(resolved)
        if platform == "linkedin" and looks_like_linkedin_post(resolved):
            return canonical_linkedin_url(resolved)
        if platform == "tiktok":
            resolved_tt = resolve_tiktok_url(resolved)
            if resolved_tt:
                return resolved_tt
    return ""


def _hits_to_posts(hits: list[dict], platform: str, source: str, limit: int) -> list[dict]:
    resolved: list[tuple[dict, str]] = []

    def _one(hit: dict) -> tuple[dict, str]:
        return hit, _resolve_hit_url(hit, platform)

    with ThreadPoolExecutor(max_workers=RESOLVE_WORKERS) as pool:
        futures = [pool.submit(_one, hit) for hit in hits[: max(limit + 4, limit)]]
        for future in as_completed(futures):
            try:
                resolved.append(future.result())
            except Exception:
                continue

    # Preserve search rank rather than completion order.
    order = {id(hit): idx for idx, hit in enumerate(hits)}
    resolved.sort(key=lambda pair: order.get(id(pair[0]), 999))

    posts: list[dict] = []
    for hit, url in resolved:
        if not url:
            continue
        if platform == "tiktok":
            meta = fetch_tiktok_enrichment(url)
        elif platform == "linkedin":
            meta = fetch_public_metadata(url)
        else:
            meta = {}
        post = normalize_public_post(
            platform=platform,
            url=url,
            title=meta.get("title") or hit.get("title") or "",
            snippet=meta.get("snippet") or hit.get("snippet") or "",
            published=meta.get("published") or hit.get("published") or "",
            source=source,
            media=meta.get("media") or [],
            likes=int(meta.get("likes") or 0),
            replies=int(meta.get("replies") or 0),
            reposts=int(meta.get("reposts") or 0),
            views=int(meta.get("views") or 0),
            author_name=meta.get("author_name") or "",
            author_handle=meta.get("author_handle") or "",
            author_avatar=meta.get("author_avatar") or "",
        )
        if post:
            posts.append(post)
        if len(posts) >= limit:
            break
    return dedupe_public_posts(posts)


def _facebook_queries(mode: str, topic: str, author: str) -> list[str]:
    topic = (topic or "").strip()
    author = (author or "").strip()
    queries = []
    target = author or topic
    if target and (is_facebook_url(target) or "facebook.com" in target.lower() or "fb.com" in target.lower()):
        canon = canonical_facebook_url(target) or target
        if looks_like_facebook_post(canon):
            queries.append(canon)
        else:
            handle = _path(canon).strip("/").split("/")[0]
            if handle:
                queries.append(f"site:facebook.com/{handle}")
    elif author:
        handle = author.lstrip("@").strip()
        queries.append(f"site:facebook.com/{handle}")
        if topic:
            queries.append(f"site:facebook.com/{handle} {topic}")
    elif topic:
        queries.append(f"site:facebook.com {topic}")
        queries.append(f"site:facebook.com/posts {topic}")
    else:
        queries.append("site:facebook.com when:7d")
        queries.append("site:facebook.com")
    return queries


def _linkedin_queries(mode: str, topic: str, author: str) -> list[str]:
    topic = (topic or "").strip()
    author = (author or "").strip()
    queries = []
    target = author or topic
    if target and (is_linkedin_url(target) or "linkedin.com" in target.lower()):
        canon = canonical_linkedin_url(target) or target
        if looks_like_linkedin_post(canon):
            queries.append(canon)
        else:
            path = _path(canon).strip("/")
            queries.append(f"site:linkedin.com/{path}" if path else "site:linkedin.com/posts")
    elif author:
        handle = author.lstrip("@").strip().strip("/")
        queries.append(f"site:linkedin.com/posts/{handle}")
        queries.append(f"site:linkedin.com/in/{handle}")
        if topic:
            queries.append(f"site:linkedin.com/posts {handle} {topic}")
    elif topic:
        queries.append(f"site:linkedin.com/posts {topic}")
        queries.append(f"site:linkedin.com/pulse {topic}")
    else:
        queries.append("site:linkedin.com/posts when:7d")
        queries.append("site:linkedin.com/pulse when:7d")
    return queries


def resolve_tiktok_url(url: str) -> str:
    raw = (url or "").strip()
    if not raw:
        return ""
    if looks_like_tiktok_post(raw):
        canon = canonical_tiktok_url(raw)
        if canon and "/@/" not in canon:
            return canon
        video_id = tiktok_external_id(raw)
        return f"https://www.tiktok.com/video/{video_id}" if video_id else canon
    if not (is_tiktok_url(raw) or "tiktok.com" in raw.lower()):
        return ""
    host = _host(raw if "://" in raw else f"https://{raw}")
    if host not in {"vm.tiktok.com", "vt.tiktok.com", "www.vm.tiktok.com", "www.vt.tiktok.com"}:
        return ""
    cache_key = f"ttshort:{raw}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached
    try:
        response = _http_get(raw if "://" in raw else f"https://{raw}", accept="text/html", timeout=TIMEOUT)
    except Exception:
        return ""
    final = str(response.url or "")
    resolved = canonical_tiktok_url(final) if looks_like_tiktok_post(final) else ""
    if resolved:
        _cache_set(cache_key, resolved, ttl=RESOLVE_CACHE_TTL)
    return resolved


def fetch_tiktok_oembed(url: str) -> dict:
    canon = resolve_tiktok_url(url) or canonical_tiktok_url(url) or url
    if not canon:
        return {}
    cache_key = f"ttoembed:{canon}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached
    meta: dict[str, Any] = {}
    try:
        response = _http_get(
            "https://www.tiktok.com/oembed",
            params={"url": canon},
            accept="application/json, text/javascript, */*",
            timeout=TIMEOUT,
        )
    except Exception:
        return meta
    if response.status_code >= 400:
        return meta
    try:
        payload = response.json() if hasattr(response, "json") else json.loads(response.text or "{}")
    except Exception:
        try:
            payload = json.loads(response.text or "{}")
        except Exception:
            payload = {}
    if not isinstance(payload, dict):
        return meta
    if payload.get("title"):
        meta["title"] = str(payload.get("title") or "").strip()
        meta["snippet"] = meta["title"]
    if payload.get("author_name"):
        meta["author_name"] = str(payload.get("author_name") or "").strip()
    author_url = str(payload.get("author_url") or "")
    handle_match = _TT_HANDLE_RE.search(author_url)
    if handle_match:
        meta["author_handle"] = handle_match.group(1)
    thumb = str(payload.get("thumbnail_url") or "").strip()
    video_id = str(payload.get("embed_product_id") or tiktok_external_id(canon) or "")
    media = _tiktok_media(video_id, thumb)
    if media:
        meta["media"] = media
    if meta:
        _cache_set(cache_key, meta, ttl=RESOLVE_CACHE_TTL)
    return meta


def _tiktok_media(video_id: str, thumbnail: str = "", play_url: str = "") -> list[dict]:
    thumb = (thumbnail or "").strip()
    play = (play_url or "").strip()
    video_id = (video_id or "").strip()
    media_url = f"https://www.tiktok.com/player/v1/{video_id}" if video_id else ""
    if not media_url and play.startswith("https://"):
        media_url = play
    if not media_url and thumb.startswith("https://"):
        media_url = thumb
    if not media_url:
        return []
    poster = thumb if thumb.startswith("https://") else media_url
    return [{"kind": "video", "url": media_url, "poster": poster}]


def fetch_tiktok_page_metadata(url: str) -> dict:
    canon = resolve_tiktok_url(url) or canonical_tiktok_url(url) or url
    if not canon:
        return {}
    cache_key = f"ttpage:{canon}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached
    meta: dict[str, Any] = {}
    try:
        response = _http_get(canon, accept="text/html,application/xhtml+xml", timeout=TIMEOUT)
    except Exception:
        return meta
    if response.status_code >= 400:
        return meta
    html_text = response.text or ""
    match = re.search(r'<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>(.*?)</script>', html_text, re.S)
    item = {}
    if match:
        try:
            data = json.loads(match.group(1))
            detail = ((data.get("__DEFAULT_SCOPE__") or {}).get("webapp.video-detail") or {})
            item = ((detail.get("itemInfo") or {}).get("itemStruct") or {})
        except Exception:
            item = {}
    if isinstance(item, dict) and item:
        desc = (item.get("desc") or "").strip()
        if desc:
            meta["title"] = desc
            meta["snippet"] = desc
        author = item.get("author") or {}
        if isinstance(author, dict):
            if author.get("nickname"):
                meta["author_name"] = str(author.get("nickname") or "").strip()
            if author.get("uniqueId"):
                meta["author_handle"] = str(author.get("uniqueId") or "").strip()
            avatar = (author.get("avatarThumb") or author.get("avatarMedium") or "").strip()
            if avatar.startswith("https://"):
                meta["author_avatar"] = avatar
        stats = item.get("stats") or {}
        if isinstance(stats, dict):
            meta["likes"] = int(stats.get("diggCount") or 0)
            meta["replies"] = int(stats.get("commentCount") or 0)
            meta["reposts"] = int(stats.get("shareCount") or 0)
            meta["views"] = int(stats.get("playCount") or 0)
        video = item.get("video") or {}
        cover = ""
        play = ""
        if isinstance(video, dict):
            cover = (video.get("cover") or video.get("originCover") or video.get("dynamicCover") or "").strip()
            play = (video.get("playAddr") or video.get("downloadAddr") or "").strip()
        video_id = str(item.get("id") or tiktok_external_id(canon) or "")
        media = _tiktok_media(video_id, cover, play)
        if media:
            meta["media"] = media
        created = item.get("createTime")
        if created:
            try:
                meta["published"] = datetime.fromtimestamp(int(created), tz=timezone.utc).isoformat()
            except Exception:
                pass
        handle = meta.get("author_handle") or ""
        if handle and video_id:
            meta["url"] = f"https://www.tiktok.com/@{handle}/video/{video_id}"
    if not meta:
        og = _og_map(html_text)
        if og.get("title"):
            meta["title"] = og["title"]
        if og.get("description"):
            meta["snippet"] = og["description"]
        image = (og.get("image") or "").strip()
        media = _tiktok_media(tiktok_external_id(canon), image)
        if media:
            meta["media"] = media
    if meta:
        _cache_set(cache_key, meta, ttl=RESOLVE_CACHE_TTL)
    return meta


def fetch_tiktok_enrichment(url: str) -> dict:
    oembed = fetch_tiktok_oembed(url)
    page = fetch_tiktok_page_metadata(url)
    merged = dict(oembed)
    for key, value in page.items():
        if value in ("", None, [], 0) and merged.get(key) not in ("", None, [], 0):
            continue
        if value not in ("", None, []):
            merged[key] = value
    if not merged.get("media"):
        merged["media"] = _tiktok_media(tiktok_external_id(url), "")
    return merged


def _parse_tiktok_jina_hits(text: str) -> list[dict]:
    hits = []
    seen = set()
    raw = text or ""
    for match in _TT_VIDEO_URL_RE.finditer(raw):
        url = match.group(0).rstrip(").,]>\"'")
        canon = canonical_tiktok_url(url)
        if not canon or canon in seen or not looks_like_tiktok_post(canon):
            continue
        seen.add(canon)
        window = raw[max(0, match.start() - 280): match.end() + 80]
        title = ""
        titled = re.search(r'\[([^\]]{8,220})\]\(' + re.escape(url), raw)
        if titled:
            title = titled.group(1)
        if not title:
            alt = re.search(r"!\[Image[^\]]*:\s*([^\]]+)\]", window)
            if alt:
                title = alt.group(1)
        hits.append({
            "title": _strip_html(title) or canon,
            "url": canon,
            "snippet": _strip_html(title),
            "published": "",
            "article_id": "",
            "provider": "tiktok_public_page",
        })
    return hits


def search_tiktok_public_page(page_url: str, limit: int = MAX_RESULTS) -> list[dict]:
    page_url = (page_url or "").strip()
    if not page_url:
        return []
    cache_key = f"ttpagehits:{page_url}:{limit}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached
    hits: list[dict] = []
    try:
        response = _http_get(f"https://r.jina.ai/{page_url}", accept="text/plain", timeout=20)
        if response.status_code < 400:
            hits = _parse_tiktok_jina_hits(response.text or "")
    except Exception:
        hits = []
    if not hits:
        try:
            response = _http_get(page_url, accept="text/html,application/xhtml+xml", timeout=TIMEOUT)
            if response.status_code < 400:
                hits = _parse_tiktok_jina_hits(response.text or "")
        except Exception:
            hits = []
    hits = hits[: max(limit * 2, limit)]
    if hits:
        _cache_set(cache_key, hits)
    return hits


def _tiktok_hashtag(value: str) -> str:
    raw = (value or "").strip()
    match = _HASHTAG_RE.match(raw)
    if match:
        return match.group(1)
    if is_tiktok_url(raw) or "tiktok.com/tag/" in raw.lower():
        path = _path(canonical_tiktok_url(raw) or raw)
        if path.lower().startswith("/tag/"):
            return path.split("/", 2)[-1].strip("/")
    return ""


def _tiktok_profile_handle(value: str) -> str:
    raw = (value or "").strip()
    if not raw:
        return ""
    if is_tiktok_url(raw) or "tiktok.com/" in raw.lower():
        if looks_like_tiktok_post(raw) or _tiktok_hashtag(raw):
            return ""
        match = _TT_HANDLE_RE.search(_path(canonical_tiktok_url(raw) or raw) or raw)
        return (match.group(1) if match else "").strip()
    if raw.startswith("@"):
        return raw.lstrip("@").strip().strip("/")
    return ""


def _tiktok_queries(mode: str, topic: str, author: str) -> list[str]:
    topic = (topic or "").strip()
    author = (author or "").strip()
    queries = []
    target = author or topic
    if target and (is_tiktok_url(target) or "tiktok.com" in target.lower()):
        resolved = resolve_tiktok_url(target)
        if resolved:
            queries.append(resolved)
        else:
            handle = _tiktok_profile_handle(target)
            tag = _tiktok_hashtag(target)
            if handle:
                queries.append(f"site:tiktok.com/@{handle}")
            elif tag:
                queries.append(f"site:tiktok.com/tag/{tag}")
                queries.append(f"site:tiktok.com #{tag}")
    elif author:
        handle = author.lstrip("@").strip().strip("/")
        queries.append(f"site:tiktok.com/@{handle}")
        if topic:
            queries.append(f"site:tiktok.com/@{handle} {topic}")
    elif topic:
        tag = _tiktok_hashtag(topic)
        if tag:
            queries.append(f"site:tiktok.com/tag/{tag}")
            queries.append(f"site:tiktok.com #{tag}")
        else:
            queries.append(f"site:tiktok.com {topic}")
            queries.append(f"site:tiktok.com/video {topic}")
    else:
        queries.append("site:tiktok.com when:7d")
        queries.append("site:tiktok.com/video")
    return queries


def _tiktok_public_pages(mode: str, topic: str, author: str) -> list[str]:
    pages = []
    tag = _tiktok_hashtag(topic) or _tiktok_hashtag(author)
    handle = _tiktok_profile_handle(author) or _tiktok_profile_handle(topic)
    if not handle and author:
        handle = author.lstrip("@").strip().strip("/")
    if handle and mode == "author":
        pages.append(f"https://www.tiktok.com/@{handle}")
    if tag:
        pages.append(f"https://www.tiktok.com/tag/{tag}")
    return pages


def _direct_url_post(platform: str, value: str, source: str) -> dict | None:
    raw = (value or "").strip()
    if platform == "facebook" and (is_facebook_url(raw) or "facebook.com" in raw.lower()):
        canon = canonical_facebook_url(raw)
        if looks_like_facebook_post(canon):
            meta = fetch_public_metadata(canon)
            return normalize_public_post(
                platform="facebook",
                url=canon,
                title=meta.get("title") or "",
                snippet=meta.get("snippet") or "",
                published=meta.get("published") or "",
                source=source,
                media=meta.get("media") or [],
                likes=int(meta.get("likes") or 0),
                replies=int(meta.get("replies") or 0),
                author_name=meta.get("author_name") or "",
            )
    if platform == "linkedin" and (is_linkedin_url(raw) or "linkedin.com" in raw.lower()):
        canon = canonical_linkedin_url(raw)
        if looks_like_linkedin_post(canon):
            meta = fetch_public_metadata(canon)
            return normalize_public_post(
                platform="linkedin",
                url=canon,
                title=meta.get("title") or "",
                snippet=meta.get("snippet") or "",
                published=meta.get("published") or "",
                source=source,
                media=meta.get("media") or [],
                likes=int(meta.get("likes") or 0),
                replies=int(meta.get("replies") or 0),
                reposts=int(meta.get("reposts") or 0),
                author_name=meta.get("author_name") or "",
            )
    if platform == "tiktok" and (is_tiktok_url(raw) or "tiktok.com" in raw.lower() or _TT_PLAYER_RE.search(raw)):
        canon = resolve_tiktok_url(raw)
        if canon:
            meta = fetch_tiktok_enrichment(canon)
            return normalize_public_post(
                platform="tiktok",
                url=meta.get("url") or canon,
                title=meta.get("title") or "",
                snippet=meta.get("snippet") or "",
                published=meta.get("published") or "",
                source=source,
                media=meta.get("media") or [],
                likes=int(meta.get("likes") or 0),
                replies=int(meta.get("replies") or 0),
                reposts=int(meta.get("reposts") or 0),
                views=int(meta.get("views") or 0),
                author_name=meta.get("author_name") or "",
                author_handle=meta.get("author_handle") or "",
                author_avatar=meta.get("author_avatar") or "",
            )
    return None


def discover_facebook_public(*, mode: str, topic: str = "", author: str = "", limit: int = MAX_RESULTS) -> list[dict]:
    source = "facebook_public" if mode != "trending" else "facebook_public"
    direct = _direct_url_post("facebook", author or topic, source)
    if direct:
        return [direct]
    posts: list[dict] = []
    for query in _facebook_queries(mode, topic, author):
        hits = search_with_fallback(query, limit=limit)
        posts.extend(_hits_to_posts(hits, "facebook", source, limit))
        posts = dedupe_public_posts(posts)
        if len(posts) >= limit:
            break
    if topic and mode == "author":
        needle = topic.lower()
        posts = [p for p in posts if needle in (p.get("text") or "").lower() or needle in (p.get("author_name") or "").lower()] or posts
    return posts[:limit]


def discover_linkedin_public(*, mode: str, topic: str = "", author: str = "", limit: int = MAX_RESULTS) -> list[dict]:
    source = "linkedin_public"
    direct = _direct_url_post("linkedin", author or topic, source)
    if direct:
        return [direct]
    posts: list[dict] = []
    for query in _linkedin_queries(mode, topic, author):
        hits = search_with_fallback(query, limit=limit)
        posts.extend(_hits_to_posts(hits, "linkedin", source, limit))
        posts = dedupe_public_posts(posts)
        if len(posts) >= limit:
            break
    if topic and mode == "author":
        needle = topic.lower()
        posts = [p for p in posts if needle in (p.get("text") or "").lower() or needle in (p.get("author_name") or "").lower()] or posts
    return posts[:limit]


def discover_tiktok_public(*, mode: str, topic: str = "", author: str = "", limit: int = MAX_RESULTS) -> list[dict]:
    source = "tiktok_public"
    direct = _direct_url_post("tiktok", author or topic, source)
    if direct:
        return [direct]
    posts: list[dict] = []
    for query in _tiktok_queries(mode, topic, author):
        hits = search_with_fallback(query, limit=limit)
        posts.extend(_hits_to_posts(hits, "tiktok", source, limit))
        posts = dedupe_public_posts(posts)
        if len(posts) >= limit:
            break
    if len(posts) < limit:
        for page in _tiktok_public_pages(mode, topic, author):
            hits = search_tiktok_public_page(page, limit=limit)
            posts.extend(_hits_to_posts(hits, "tiktok", source, limit))
            posts = dedupe_public_posts(posts)
            if len(posts) >= limit:
                break
    if topic and mode == "author":
        needle = topic.lower()
        posts = [p for p in posts if needle in (p.get("text") or "").lower() or needle in (p.get("author_name") or "").lower()] or posts
    return posts[:limit]


def discover_public(platform: str, *, mode: str, topic: str = "", author: str = "", limit: int = MAX_RESULTS) -> list[dict]:
    key = (platform or "").strip().lower()
    cache_key = f"discover:{key}:{mode}:{topic}:{author}:{limit}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached
    if key == "facebook":
        posts = discover_facebook_public(mode=mode, topic=topic, author=author, limit=limit)
    elif key == "linkedin":
        posts = discover_linkedin_public(mode=mode, topic=topic, author=author, limit=limit)
    elif key == "tiktok":
        posts = discover_tiktok_public(mode=mode, topic=topic, author=author, limit=limit)
    else:
        posts = []
    if posts:
        _cache_set(cache_key, posts)
    return posts
