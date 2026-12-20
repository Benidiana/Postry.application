import re
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from starlette.concurrency import run_in_threadpool

from core import audit, db, decrypt, editor_ctx, get_ctx, get_owned, new_id, now_iso
import facebook_api
import instagram_api
import mastodon_api
import threads_api
import youtube_api
from bluesky_api import (
    like_post as bsky_like_post,
    reply_post as bsky_reply_post,
    session_from_channel as bsky_session_from_channel,
    unlike_post as bsky_unlike_post,
)
from channel_tokens import bearer as channel_bearer
from publisher import x_bearer, youtube_bearer
from public_discover import discover_public, merge_official_and_public
from viral_capabilities import (
    LIVE_PLATFORMS,
    REPLY_LIMITS,
    all_capabilities,
    can_like,
    can_reply,
    capability,
    like_blocked_detail,
    reply_blocked_detail,
)
from viral_networks import fetch_discover, fetch_import
from viral_stream import fetch_media as proxy_fetch_media
from x_api import (
    build_search_query,
    is_handle_query,
    like_tweet,
    parse_publisher,
    reply_tweet,
    unlike_tweet,
    user_me,
)

router = APIRouter(prefix="/api/viral")
P = {"_id": 0}
FORMATS = ["lead_magnet", "launch", "thread", "story", "list", "question", "hot_take"]
PLATFORMS = ("x", "linkedin", "threads", "bluesky", "instagram", "tiktok", "youtube", "facebook", "mastodon")
MEDIA_KINDS = ("image", "video")

IMG = [
    "https://images.unsplash.com/photo-1549298222-1c31e8915347?w=1200&q=80",
    "https://images.pexels.com/photos/30384266/pexels-photo-30384266.jpeg?auto=compress&w=1200",
    "https://images.unsplash.com/photo-1601993957728-1e56ab70c5a8?w=1200&q=80",
    "https://images.unsplash.com/photo-1636837955417-2d8a4e49368f?w=1200&q=80",
    "https://images.unsplash.com/photo-1611162616475-46b635cb6868?w=1200&q=80",
    "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1200&q=80",
    "https://images.unsplash.com/photo-1558655146-d09347e92766?w=1200&q=80",
    "https://images.unsplash.com/photo-1460925895917-afdab827c52f?w=1200&q=80",
]
VID = [
    {"url": "https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4",
     "poster": "https://images.unsplash.com/photo-1611162616475-46b635cb6868?w=1200&q=80"},
    {"url": "https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4",
     "poster": "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1200&q=80"},
    {"url": "https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoyrides.mp4",
     "poster": "https://images.unsplash.com/photo-1558655146-d09347e92766?w=1200&q=80"},
]

# platform, name, handle, followers, text, format, hours, views, likes, reposts, replies, media
SAMPLE = [
    ("x", "Nora Vale", "@noravale_builds", 4200,
     "I built a $12k/mo product in 9 months with zero ads.\n\nHere's the exact launch checklist I used (steal it):",
     "launch", 1.4, 890000, 6100, 1200, 430,
     [{"kind": "image", "url": IMG[0]}, {"kind": "image", "url": IMG[1]}]),
    ("x", "Theo Marsh", "@theomarsh", 18000,
     "Comment \"GUIDE\" and I'll send you the 40-page cold email playbook that booked 212 calls last quarter.",
     "lead_magnet", 6, 2100000, 14200, 3100, 9800,
     [{"kind": "image", "url": IMG[2]}]),
    ("linkedin", "Ines Duarte", "ines-duarte", 9500,
     "We almost lost our biggest client in week two.\n\nWhat saved it wasn't a better deck. It was one question.",
     "story", 30, 310000, 4800, 610, 520,
     [{"kind": "image", "url": IMG[3]}]),
    ("tiktok", "Sam Okoye", "@samokoye", 52000,
     "10 tools I use every day to run a one-person studio.",
     "list", 12, 640000, 7700, 1900, 310,
     [{"kind": "video", "url": VID[0]["url"], "poster": VID[0]["poster"]}]),
    ("x", "Lena Fisch", "@lenafisch", 2100,
     "Unpopular opinion: posting every day is the fastest way to say nothing.",
     "hot_take", 1.2, 420000, 5100, 880, 1400,
     [{"kind": "image", "url": IMG[4]}]),
    ("youtube", "Marcus Hale", "marcus-hale", 31000,
     "We're live. After 14 months of building in public, Atelier OS opens to everyone today.",
     "launch", 50, 95000, 2200, 140, 390,
     [{"kind": "video", "url": VID[1]["url"], "poster": VID[1]["poster"]}]),
    ("instagram", "Priya Raman", "@priyaraman", 7800,
     "How I'd grow from 0 to 10k followers in 90 days if I started again.",
     "thread", 20, 1300000, 11000, 2600, 700,
     [{"kind": "image", "url": IMG[5]}, {"kind": "image", "url": IMG[6]}, {"kind": "image", "url": IMG[7]}]),
    ("x", "Jonah Weiss", "@jonahw", 140000,
     "What's one piece of advice you'd give your 22-year-old self?",
     "question", 3, 260000, 3300, 120, 5200, []),
    ("linkedin", "Aya Nakamura", "aya-nakamura", 4400,
     "I'm giving away the brand voice template we use with every client. Comment VOICE and I'll DM it.",
     "lead_magnet", 70, 180000, 3900, 410, 2700,
     [{"kind": "image", "url": IMG[1]}]),
    ("instagram", "Ravi Mehta", "@ravimehta", 960,
     "Shipped my first app today. 3 users. All of them are my mum.",
     "launch", 0.8, 510000, 9800, 1300, 640,
     [{"kind": "video", "url": VID[2]["url"], "poster": VID[2]["poster"]}]),
    ("x", "Clara Bell", "@clarabell", 23000,
     "The 4 posts that brought me clients all had one thing in common: a real opinion.",
     "story", 100, 88000, 1500, 210, 160,
     [{"kind": "image", "url": IMG[2]}, {"kind": "image", "url": IMG[0]}]),
    ("linkedin", "Felix Ortega", "felix-ortega", 12500,
     "5 pricing mistakes I made so you don't have to:\n\n1. Charging hourly\n2. Discounting early\n…",
     "list", 9, 220000, 3100, 330, 280,
     [{"kind": "image", "url": IMG[7]}]),
]


class MediaIn(BaseModel):
    kind: str = "image"
    url: str
    poster: str = ""


class ViralIn(BaseModel):
    platform: str = "x"
    author_name: str
    author_handle: str = ""
    followers: int = Field(0, ge=0)
    text: str
    url: str = ""
    views: int = Field(0, ge=0)
    likes: int = Field(0, ge=0)
    reposts: int = Field(0, ge=0)
    replies: int = Field(0, ge=0)
    format: str = "story"
    posted_at: str | None = None
    media: list[MediaIn] = []


class DiscoverPostIn(ViralIn):
    external_id: str = ""
    source: str = "x_search"
    cid: str = ""


class PresetIn(BaseModel):
    keywords: list[str] = []
    authors: list[str] = []
    sort: str = "newest"
    min_views: int = 0
    days: int = 0
    max_followers: int = 0
    min_score: float = 0
    formats: list[str] = []
    media_type: str = ""
    notify_enabled: bool = False
    notify_min: int = Field(2, ge=1, le=50)


IMPORT_SOURCES = ("following", "search", "bookmarks", "likes")
TOPIC_SUGGESTIONS = [
    "cold email", "SaaS pricing", "product launch", "creator economy",
    "LinkedIn growth", "AI agents", "founder story", "content marketing",
]
AUTHOR_SUGGESTIONS = [
    "@noravale_builds", "@theomarsh", "@lenafisch", "Ines Duarte", "Priya Raman",
]


class ImportIn(BaseModel):
    sources: list[str] = ["following", "search"]
    query: str = ""
    min_likes: int = Field(20, ge=0, le=1000000)
    pages: int = Field(2, ge=1, le=5)


class DiscoverSaveIn(BaseModel):
    posts: list[DiscoverPostIn] = []


class EngageLikeIn(BaseModel):
    external_id: str
    liked: bool = True
    platform: str = "x"
    cid: str = ""
    like_uri: str = ""


class EngageReplyIn(BaseModel):
    external_id: str
    text: str = Field(..., min_length=1, max_length=5000)
    platform: str = "x"
    cid: str = ""


def _score(views: int, followers: int) -> float:
    return round(views / max(followers, 1), 1)


def _clean_media(items: list) -> list[dict]:
    cleaned = []
    for item in items[:8]:
        if isinstance(item, MediaIn):
            item = item.model_dump()
        kind = (item.get("kind") or "image").lower()
        url = (item.get("url") or "").strip()
        if kind not in MEDIA_KINDS or not url.startswith(("http://", "https://")):
            continue
        cleaned.append({"kind": kind, "url": url, "poster": (item.get("poster") or "").strip()})
    return cleaned


def _sample_doc(ws: str, row: tuple, now: datetime) -> dict:
    platform, name, handle, fol, text, fmt, hours, views, likes, reposts, replies, media = row
    return {
        "id": new_id(), "workspace_id": ws, "platform": platform, "author_name": name, "author_handle": handle,
        "followers": fol, "text": text, "url": "", "views": views, "likes": likes, "reposts": reposts,
        "replies": replies, "format": fmt, "score": _score(views, fol),
        "posted_at": (now - timedelta(hours=hours)).isoformat(), "media": media,
        "is_sample": True, "created_at": now_iso(),
    }


async def _seed_if_needed(ws: str):
    """Ensure the workspace has viral posts to show when live X pulls are empty.

    Older workspaces that connected a real X account never got sample rows because
    seeding required sample channels. That left Discover blank whenever X search
    returned nothing — so we always seed an empty library now.
    """
    existing = await db.viral_posts.count_documents({"workspace_id": ws})
    if existing:
        with_media = await db.viral_posts.count_documents({"workspace_id": ws, "is_sample": True, "media.0": {"$exists": True}})
        samples = await db.viral_posts.count_documents({"workspace_id": ws, "is_sample": True})
        if with_media or not samples:
            return
        await db.viral_posts.delete_many({"workspace_id": ws, "is_sample": True})
        await db.workspaces.update_one({"id": ws}, {"$set": {"viral_seeded": False}})
    claimed = await db.workspaces.update_one({"id": ws, "viral_seeded": {"$ne": True}}, {"$set": {"viral_seeded": True}})
    if not claimed.modified_count and await db.viral_posts.count_documents({"workspace_id": ws}):
        return
    now = datetime.now(timezone.utc)
    docs = [_sample_doc(ws, row, now) for row in SAMPLE]
    if docs:
        await db.viral_posts.insert_many(docs)


@router.get("")
async def list_viral(q: str = "", min_views: int = 0, days: int = 0, max_followers: int = 0, min_score: float = 0,
                     author: str = "", formats: str = "", keywords: str = "", media_type: str = "",
                     platform: str = "", sort: str = "newest", ctx: dict = Depends(get_ctx)):
    await _seed_if_needed(ctx["workspace_id"])
    query = {"workspace_id": ctx["workspace_id"]}
    if platform and platform in PLATFORMS:
        query["platform"] = platform
    if min_views:
        query["views"] = {"$gte": min_views}
    if days:
        query["posted_at"] = {"$gte": (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()}
    if max_followers:
        query["followers"] = {"$lte": max_followers}
    if min_score:
        query["score"] = {"$gte": min_score}
    if author:
        names = [re.escape(a.strip()) for a in author.split(",") if a.strip()]
        if names:
            query["$or"] = [{f: {"$regex": n, "$options": "i"}} for n in names for f in ("author_handle", "author_name")]
    if formats:
        query["format"] = {"$in": [x.strip() for x in formats.split(",") if x.strip()]}
    if media_type == "image":
        query["media.kind"] = "image"
    elif media_type == "video":
        query["media.kind"] = "video"
    elif media_type == "any":
        query["media.0"] = {"$exists": True}
    elif media_type == "none":
        query["$or"] = [{"media": {"$exists": False}}, {"media": []}]
    terms = [t.strip() for t in [q, *keywords.split(",")] if t.strip()]
    if terms:
        query["text"] = {"$regex": "|".join(re.escape(t) for t in terms), "$options": "i"}
    order = {"newest": [("posted_at", -1)], "views": [("views", -1)], "score": [("score", -1)], "likes": [("likes", -1)]}.get(sort, [("posted_at", -1)])
    items = await db.viral_posts.find(query, P).sort(order).to_list(300)
    cutoff = (datetime.now(timezone.utc) - timedelta(hours=24)).isoformat()
    out = []
    for p in items:
        media = p.get("media") or []
        out.append({
            **p,
            "media": media,
            "has_video": any(m.get("kind") == "video" for m in media),
            "has_image": any(m.get("kind") == "image" for m in media),
            "trending": p["posted_at"] >= cutoff and p["views"] >= 100000,
        })
    return out


def _decorate(item: dict, saved_ids: set[str] | None = None) -> dict:
    media = item.get("media") or []
    score = item.get("score")
    if score is None:
        score = _score(int(item.get("views") or 0), int(item.get("followers") or 0))
    external_id = str(item.get("external_id") or "")
    return {
        **item,
        "id": item.get("id") or f"{item.get('platform') or 'x'}-{external_id}" or new_id(),
        "score": score,
        "media": media,
        "has_video": any(m.get("kind") == "video" for m in media),
        "has_image": any(m.get("kind") == "image" for m in media),
        "trending": False,
        "is_sample": False,
        "saved": bool(external_id and saved_ids is not None and external_id in saved_ids),
        "remote_engage": item.get("remote_engage", not str(item.get("source") or "").endswith("_public")),
    }


def _rank_viral(items: list[dict], min_likes: int = 0, min_score: float = 0, max_followers: int = 0) -> list[dict]:
    out = []
    for item in items:
        views = int(item.get("views") or 0)
        likes = int(item.get("likes") or 0)
        followers = int(item.get("followers") or 0)
        score = _score(views, followers)
        if likes < min_likes and views < max(min_likes * 20, 500 if min_likes else 0):
            continue
        if min_score and score < min_score:
            continue
        if max_followers and followers > max_followers:
            continue
        out.append({**item, "score": score, "views": views, "likes": likes, "followers": followers})
    out.sort(key=lambda p: (p["score"], p["likes"], p["views"], p.get("reposts") or 0, p.get("posted_at") or ""), reverse=True)
    return out


async def _saved_external_ids(workspace_id: str) -> set[str]:
    return {
        d["external_id"]
        for d in await db.viral_posts.find(
            {"workspace_id": workspace_id, "external_id": {"$exists": True, "$ne": ""}},
            {"_id": 0, "external_id": 1},
        ).to_list(2000)
        if d.get("external_id")
    }


async def _auto_import(workspace_id: str, items: list[dict], limit: int = 10) -> tuple[list[dict], int]:
    """Persist the strongest posts into the library and return decorated docs."""
    imported = 0
    out = []
    for item in items[:limit]:
        external_id = str(item.get("external_id") or "").strip()
        platform = item.get("platform") if item.get("platform") in PLATFORMS else "x"
        media = _clean_media(item.get("media") or [])
        existing = None
        if external_id:
            existing = await db.viral_posts.find_one(
                {"workspace_id": workspace_id, "platform": platform, "external_id": external_id},
                P,
            )
        if existing:
            out.append({**_decorate(existing), "saved": True})
            continue
        doc = {
            "id": new_id(),
            "workspace_id": workspace_id,
            "platform": platform,
            "author_name": item.get("author_name") or f"{platform} account",
            "author_handle": item.get("author_handle") or "",
            "followers": int(item.get("followers") or 0),
            "text": item.get("text") or "",
            "url": item.get("url") or "",
            "views": int(item.get("views") or 0),
            "likes": int(item.get("likes") or 0),
            "reposts": int(item.get("reposts") or 0),
            "replies": int(item.get("replies") or 0),
            "format": item.get("format") if item.get("format") in FORMATS else "story",
            "score": item.get("score") if item.get("score") is not None else _score(int(item.get("views") or 0), int(item.get("followers") or 0)),
            "posted_at": item.get("posted_at") or now_iso(),
            "media": media,
            "external_id": external_id,
            "cid": item.get("cid") or "",
            "source": item.get("source") or f"{platform}_trending",
            "remote_engage": item.get("remote_engage", not str(item.get("source") or "").endswith("_public")),
            "is_sample": False,
            "created_at": now_iso(),
        }
        if not doc["text"]:
            continue
        await db.viral_posts.insert_one(dict(doc))
        imported += 1
        out.append({**_decorate(doc), "saved": True})
    return out, imported


async def _connected_channel(ctx: dict, platform: str) -> dict | None:
    return await db.channels.find_one(
        {"workspace_id": ctx["workspace_id"], "platform": platform, "status": "connected", "is_sample": False},
        {"_id": 0},
    )


def _dedupe_posts(items: list[dict]) -> list[dict]:
    seen, out = set(), []
    for item in items:
        key = f"{item.get('platform')}:{item.get('external_id')}"
        if not item.get("external_id") or key in seen:
            continue
        seen.add(key)
        out.append(item)
    return out


@router.post("")
async def save_viral(body: ViralIn, ctx: dict = Depends(editor_ctx)):
    if not body.text.strip() or not body.author_name.strip():
        raise HTTPException(status_code=422, detail="Author and text are required")
    if body.format not in FORMATS or body.platform not in PLATFORMS:
        raise HTTPException(status_code=422, detail="Unknown format or platform")
    media = _clean_media(body.media)
    payload = body.model_dump()
    payload["media"] = media
    doc = {"id": new_id(), "workspace_id": ctx["workspace_id"], **payload, "score": _score(body.views, body.followers),
           "posted_at": body.posted_at or now_iso(), "is_sample": False, "created_at": now_iso()}
    await db.viral_posts.insert_one(dict(doc))
    await audit(ctx, "viral.saved", "viral_post", doc["id"])
    return await get_owned("viral_posts", ctx, doc["id"])


def _filter_media(items: list[dict], media_type: str) -> list[dict]:
    mt = (media_type or "").strip().lower()
    if not mt:
        return items
    out = []
    for item in items:
        media = item.get("media") or []
        has_video = bool(item.get("has_video")) or any(m.get("kind") == "video" for m in media)
        has_image = bool(item.get("has_image")) or any(m.get("kind") == "image" for m in media)
        has_any = bool(media) or has_video or has_image
        if mt == "video" and has_video:
            out.append(item)
        elif mt == "image" and has_image and not has_video:
            out.append(item)
        elif mt == "any" and has_any:
            out.append(item)
        elif mt == "none" and not has_any:
            out.append(item)
    return out


async def _live_channels(ctx: dict, platform: str = "") -> list[dict]:
    query = {"workspace_id": ctx["workspace_id"], "status": "connected", "is_sample": False}
    if platform:
        query["platform"] = platform
    rows = await db.channels.find(query, {"_id": 0}).to_list(50)
    return [row for row in rows if (row.get("platform") or "") in LIVE_PLATFORMS]


@router.get("/capabilities")
async def viral_capabilities(ctx: dict = Depends(get_ctx)):
    live = {row.get("platform") for row in await _live_channels(ctx)}
    return [{**row, "connected": row["platform"] in live} for row in all_capabilities()]


@router.get("/discover")
async def discover_topic(
    topic: str = "",
    author: str = "",
    min_likes: int = 20,
    min_score: float = 0,
    max_followers: int = 0,
    media_type: str = "",
    platform: str = "",
    pages: int = 2,
    limit: int = 10,
    ctx: dict = Depends(get_ctx),
):
    topic = (topic or "").strip()
    author = (author or "").strip()
    # Allow typing "@handle" in the topic box as a publisher search.
    if not author and topic and is_handle_query(topic):
        author, topic = topic, ""
    pages = max(1, min(pages, 5))
    limit = max(1, min(limit, 40))
    platform = (platform or "").strip().lower()
    await _seed_if_needed(ctx["workspace_id"])
    live_channels = await _live_channels(ctx, platform if platform in LIVE_PLATFORMS else "")
    saved = await _saved_external_ids(ctx["workspace_id"])
    mode = "author" if author else ("topic" if topic else "trending")
    warning = None
    # Trending should fill the feed even when the Filter default is untouched.
    rank_likes = min_likes if mode != "trending" else max(0, min_likes if min_likes != 20 else 0)
    query = author or topic or "trending"
    publisher = None

    async def _library_fallback(detail: str | None = None):
        local_q = {"workspace_id": ctx["workspace_id"]}
        if author:
            handle = parse_publisher(author)
            names = [re.escape(x) for x in [author, handle, f"@{handle}"] if x]
            local_q["$or"] = [{f: {"$regex": n, "$options": "i"}} for n in names for f in ("author_handle", "author_name")]
        if topic:
            local_q["text"] = {"$regex": re.escape(topic), "$options": "i"}
        if platform and platform in PLATFORMS:
            local_q["platform"] = platform
        local = await db.viral_posts.find(local_q, P).to_list(300)
        ranked_local = _filter_media(
            _rank_viral(local, min_likes=rank_likes, min_score=min_score, max_followers=max_followers),
            media_type,
        )
        return {
            "topic": topic,
            "author": author,
            "query": query,
            "posts": [{**_decorate(p, saved), "saved": True} for p in ranked_local[:limit]],
            "mode": mode,
            "source": "library",
            "imported": 0,
            "warning": detail,
        }

    public_platforms = []
    if platform in ("", "facebook"):
        public_platforms.append("facebook")
    if platform in ("", "linkedin"):
        public_platforms.append("linkedin")
    if platform in ("", "tiktok"):
        public_platforms.append("tiktok")

    if not live_channels and not public_platforms:
        detail = (
            f"Connect {capability(platform).get('name') or platform} in Channels to pull live posts."
            if platform
            else "Connect a live channel in Channels to pull live trending posts."
        )
        return await _library_fallback(detail)

    fetched: list[dict] = []
    warnings: list[str] = []
    sources_hit: list[str] = []

    for channel in live_channels:
        if channel.get("is_sample"):
            continue
        try:
            posts_for, pub, warn = await fetch_discover(channel, mode=mode, topic=topic, author=author, pages=pages)
            if pub and not publisher:
                publisher = pub
            if warn:
                warnings.append(warn if warn.startswith(channel.get("platform") or "") else f"{channel.get('platform')}: {warn}")
            fetched.extend(posts_for)
            if posts_for:
                sources_hit.append(channel.get("platform") or "")
            await db.channels.update_one({"id": channel["id"]}, {"$set": {"last_sync_at": now_iso()}})
        except PermissionError as exc:
            detail = str(exc)
            if "Reconnect" in detail:
                await db.channels.update_one({"id": channel["id"]}, {"$set": {"status": "needs_reconnect"}})
            warnings.append(detail)
        except TimeoutError as exc:
            raise HTTPException(status_code=429, detail=str(exc)) from exc
        except Exception as exc:
            warnings.append(f"{channel.get('platform')}: {str(exc)[:180]}")

    public_fetched: list[dict] = []
    for public_platform in public_platforms:
        try:
            found = await run_in_threadpool(
                discover_public, public_platform, mode=mode, topic=topic, author=author, limit=max(limit, 10),
            )
        except Exception as exc:
            warnings.append(f"{public_platform}: {str(exc)[:180]}")
            found = []
        if found:
            public_fetched.extend(found)
            sources_hit.append(public_platform)
    if public_fetched:
        fetched = merge_official_and_public(fetched, public_fetched)
        # Public posts filled the feed, so a partner-scope warning is no longer the headline.
        warnings = [
            w for w in warnings
            if "Public Content Access" not in w
            and "Community Management" not in w
            and "video.list" not in w
        ]

    if mode == "author" and publisher:
        query = publisher.get("handle") or publisher.get("username") or author
    elif mode == "topic":
        query = topic
    else:
        query = "trending"

    fetched = _dedupe_posts(fetched)
    if platform and platform in PLATFORMS:
        fetched = [p for p in fetched if p.get("platform") == platform]
    ranked = _filter_media(
        _rank_viral(fetched, min_likes=rank_likes, min_score=min_score, max_followers=max_followers),
        media_type,
    )
    if not ranked:
        detail = "; ".join(warnings) if warnings else None
        if fetched:
            detail = (
                f"Live networks returned {len(fetched)} posts, but none passed your filters. "
                "Showing your library instead — lower Filter likes/score, or search a topic."
            )
        elif not detail:
            detail = (
                "Connected networks returned no posts. Showing your library instead — "
                "try Import, or search a topic / @publisher."
            )
        return await _library_fallback(detail)

    top = ranked[:limit]
    imported = 0
    if mode == "trending":
        posts, imported = await _auto_import(ctx["workspace_id"], top, limit=limit)
        if imported:
            await audit(ctx, "viral.trending_imported", "viral_post", "", {"imported": imported, "mode": mode, "query": query})
    else:
        fresh_saved = await _saved_external_ids(ctx["workspace_id"])
        posts = [_decorate(p, fresh_saved) for p in top]
    warning = "; ".join(dict.fromkeys(warnings)) if warnings else None
    source = "+".join(dict.fromkeys([s for s in sources_hit if s])) or "library"
    await audit(ctx, "viral.discovered", "viral_post", "", {"topic": topic, "author": author, "mode": mode, "fetched": len(fetched), "ranked": len(ranked), "imported": imported, "source": source})
    return {
        "topic": topic,
        "author": author,
        "publisher": publisher,
        "query": query,
        "posts": posts,
        "mode": mode,
        "source": source,
        "fetched": len(fetched),
        "filtered": max(0, len(fetched) - len(ranked)),
        "imported": imported,
        "warning": warning,
        "platform": platform,
    }


@router.post("/discover/save")
async def save_discovered(body: DiscoverSaveIn, ctx: dict = Depends(editor_ctx)):
    if not body.posts:
        raise HTTPException(status_code=422, detail="Nothing to save")
    imported, skipped = 0, 0
    saved_docs = []
    for raw in body.posts[:40]:
        if not raw.text.strip() or not raw.author_name.strip():
            skipped += 1
            continue
        if raw.format not in FORMATS or raw.platform not in PLATFORMS:
            skipped += 1
            continue
        payload = raw.model_dump()
        media = _clean_media(raw.media)
        external_id = (payload.pop("external_id", "") or "").strip()
        source = payload.pop("source", "") or "x_search"
        payload["media"] = media
        if not external_id:
            m = re.search(r"/status/(\d+)", payload.get("url") or "")
            if m:
                external_id = m.group(1)
        platform = raw.platform if raw.platform in PLATFORMS else "x"
        if external_id:
            existing = await db.viral_posts.find_one(
                {"workspace_id": ctx["workspace_id"], "platform": platform, "external_id": external_id},
                {"_id": 0, "id": 1},
            )
            if existing:
                skipped += 1
                continue
        doc = {
            "id": new_id(),
            "workspace_id": ctx["workspace_id"],
            **payload,
            "platform": platform,
            "score": _score(raw.views, raw.followers),
            "posted_at": raw.posted_at or now_iso(),
            "external_id": external_id,
            "source": source,
            "remote_engage": not str(source or "").endswith("_public"),
            "is_sample": False,
            "created_at": now_iso(),
        }
        await db.viral_posts.insert_one(dict(doc))
        saved_docs.append(doc["id"])
        imported += 1
    await audit(ctx, "viral.discover_saved", "viral_post", "", {"imported": imported, "skipped": skipped})
    return {"imported": imported, "skipped": skipped, "ids": saved_docs}


async def _connected_x(ctx: dict) -> dict:
    channel = await db.channels.find_one({"workspace_id": ctx["workspace_id"], "platform": "x", "status": "connected", "is_sample": False}, {"_id": 0})
    if not channel:
        raise HTTPException(status_code=412, detail="Connect an X account in Channels first.")
    return channel


async def _guard_live_engage(ctx: dict, platform: str, external_id: str) -> dict:
    stored = await db.viral_posts.find_one(
        {"workspace_id": ctx["workspace_id"], "platform": platform, "external_id": external_id},
        {"_id": 0, "is_sample": 1, "like_uri": 1, "cid": 1, "source": 1, "remote_engage": 1, "url": 1},
    )
    if stored and stored.get("is_sample"):
        raise HTTPException(status_code=422, detail="Sample posts stay inside Postry.")
    if stored and (stored.get("remote_engage") is False or str(stored.get("source") or "").endswith("_public")):
        name = capability(platform).get("name") or platform
        raise HTTPException(
            status_code=409,
            detail=f"Open this post on {name} to like or reply. Postry can still remix, repurpose, or draft from it.",
        )
    channel = await _connected_channel(ctx, platform)
    if not channel:
        name = capability(platform).get("name") or platform
        raise HTTPException(status_code=412, detail=f"Connect a {name} account in Channels first.")
    if channel.get("is_sample"):
        raise HTTPException(status_code=422, detail="Sample channels stay inside Postry.")
    return channel


def _engage_http_error(channel: dict, exc: Exception) -> HTTPException:
    if isinstance(exc, HTTPException):
        return exc
    if isinstance(exc, PermissionError):
        detail = str(exc)
        if "Reconnect" in detail or "reconnect" in detail:
            return HTTPException(status_code=403, detail=detail)
        return HTTPException(status_code=409, detail=detail)
    if isinstance(exc, TimeoutError):
        return HTTPException(status_code=429, detail=str(exc))
    return HTTPException(status_code=502, detail=str(exc)[:240])


@router.post("/engage/like")
async def engage_like(body: EngageLikeIn, ctx: dict = Depends(editor_ctx)):
    external_id = (body.external_id or "").strip()
    platform = (body.platform or "x").strip().lower()
    if platform not in LIVE_PLATFORMS:
        raise HTTPException(status_code=422, detail="Likes aren’t supported for this network.")
    if not can_like(platform):
        raise HTTPException(status_code=409, detail=like_blocked_detail(platform))
    if not external_id:
        raise HTTPException(status_code=422, detail="This post can’t be liked from Postry.")
    like_uri = ""
    channel = await _guard_live_engage(ctx, platform, external_id)
    try:
        if platform == "x":
            if not external_id.isdigit():
                raise HTTPException(status_code=422, detail="This post can’t be liked from Postry.")
            token = await x_bearer(channel)
            profile = await run_in_threadpool(user_me, token)
            if body.liked:
                await run_in_threadpool(like_tweet, token, profile["id"], external_id)
            else:
                await run_in_threadpool(unlike_tweet, token, profile["id"], external_id)
        elif platform == "bluesky":
            if not external_id.startswith("at://"):
                raise HTTPException(status_code=422, detail="This Bluesky post can’t be liked from Postry.")
            session = await run_in_threadpool(
                bsky_session_from_channel,
                channel.get("handle") or "",
                decrypt(channel["credentials"]),
            )
            token, did = session["accessJwt"], session["did"]
            if body.liked:
                like_uri = await run_in_threadpool(bsky_like_post, token, did, external_id, body.cid or "")
            else:
                stored = await db.viral_posts.find_one(
                    {"workspace_id": ctx["workspace_id"], "platform": "bluesky", "external_id": external_id},
                    {"_id": 0, "like_uri": 1},
                ) or {}
                target = (body.like_uri or stored.get("like_uri") or "").strip()
                if not target:
                    raise HTTPException(status_code=422, detail="Like this Bluesky post once before unliking it.")
                await run_in_threadpool(bsky_unlike_post, token, did, target)
        elif platform == "youtube":
            token = await youtube_bearer(channel)
            await run_in_threadpool(youtube_api.rate_video, token, external_id, body.liked)
        elif platform == "facebook":
            token = await channel_bearer(channel)
            page_id = str(channel.get("external_id") or "")
            if "_" not in external_id and page_id and not external_id.startswith(page_id):
                raise HTTPException(
                    status_code=409,
                    detail="Open this post on Facebook to like or reply. Postry can still remix, repurpose, or draft from it.",
                )
            if body.liked:
                await run_in_threadpool(facebook_api.like_object, token, external_id)
            else:
                await run_in_threadpool(facebook_api.unlike_object, token, external_id)
        elif platform == "mastodon":
            token = await channel_bearer(channel)
            instance = channel.get("instance") or "mastodon.social"
            if body.liked:
                await run_in_threadpool(mastodon_api.favourite_status, instance, token, external_id)
            else:
                await run_in_threadpool(mastodon_api.unfavourite_status, instance, token, external_id)
        else:
            raise HTTPException(status_code=409, detail=like_blocked_detail(platform))
    except HTTPException:
        raise
    except Exception as exc:
        err = _engage_http_error(channel, exc)
        if err.status_code == 403 and ("Reconnect" in str(exc) or "reconnect" in str(exc)):
            await db.channels.update_one({"id": channel["id"]}, {"$set": {"status": "needs_reconnect"}})
        raise err from exc
    await audit(ctx, "viral.liked" if body.liked else "viral.unliked", "viral_post", external_id, {"platform": platform})
    fields = {"liked_by_me": body.liked}
    if platform == "bluesky":
        fields["like_uri"] = like_uri if body.liked else ""
        if body.cid:
            fields["cid"] = body.cid
    await db.viral_posts.update_one(
        {"workspace_id": ctx["workspace_id"], "platform": platform, "external_id": external_id},
        {"$inc": {"likes": 1 if body.liked else -1}, "$set": fields},
    )
    return {"ok": True, "liked": body.liked, "external_id": external_id, "platform": platform, "like_uri": like_uri}


@router.post("/engage/reply")
async def engage_reply(body: EngageReplyIn, ctx: dict = Depends(editor_ctx)):
    external_id = (body.external_id or "").strip()
    text = (body.text or "").strip()
    platform = (body.platform or "x").strip().lower()
    if platform not in LIVE_PLATFORMS:
        raise HTTPException(status_code=422, detail="Replies aren’t supported for this network.")
    if not can_reply(platform):
        raise HTTPException(status_code=409, detail=reply_blocked_detail(platform))
    if not text:
        raise HTTPException(status_code=422, detail="Write a reply first.")
    limit = REPLY_LIMITS.get(platform) or 500
    if len(text) > limit:
        raise HTTPException(status_code=422, detail=f"Keep the reply under {limit} characters.")
    if not external_id:
        raise HTTPException(status_code=422, detail="This post can’t be replied to from Postry.")
    reply_id = ""
    channel = await _guard_live_engage(ctx, platform, external_id)
    try:
        if platform == "x":
            if not external_id.isdigit():
                raise HTTPException(status_code=422, detail="This post can’t be replied to from Postry.")
            token = await x_bearer(channel)
            reply_id = await run_in_threadpool(reply_tweet, token, external_id, text)
        elif platform == "bluesky":
            if not external_id.startswith("at://"):
                raise HTTPException(status_code=422, detail="This Bluesky post can’t be replied to from Postry.")
            session = await run_in_threadpool(
                bsky_session_from_channel,
                channel.get("handle") or "",
                decrypt(channel["credentials"]),
            )
            reply_id = await run_in_threadpool(
                bsky_reply_post,
                session["accessJwt"],
                session["did"],
                external_id,
                text,
                body.cid or "",
            )
        elif platform == "youtube":
            token = await youtube_bearer(channel)
            reply_id = await run_in_threadpool(youtube_api.insert_video_comment, token, external_id, text)
        elif platform == "threads":
            token = await channel_bearer(channel)
            reply_id = await run_in_threadpool(threads_api.reply_to, token, channel.get("external_id") or "", external_id, text)
        elif platform == "facebook":
            token = await channel_bearer(channel)
            page_id = str(channel.get("external_id") or "")
            if "_" not in external_id and page_id and not external_id.startswith(page_id):
                raise HTTPException(
                    status_code=409,
                    detail="Open this post on Facebook to like or reply. Postry can still remix, repurpose, or draft from it.",
                )
            reply_id = await run_in_threadpool(facebook_api.comment_on_post, token, external_id, text)
        elif platform == "mastodon":
            token = await channel_bearer(channel)
            reply_id = await run_in_threadpool(
                mastodon_api.reply_status, channel.get("instance") or "mastodon.social", token, external_id, text,
            )
        elif platform == "instagram":
            token = await channel_bearer(channel)
            reply_id = await run_in_threadpool(instagram_api.comment_on_media, token, external_id, text)
        else:
            raise HTTPException(status_code=409, detail=reply_blocked_detail(platform))
    except HTTPException:
        raise
    except Exception as exc:
        err = _engage_http_error(channel, exc)
        if err.status_code == 403 and ("Reconnect" in str(exc) or "reconnect" in str(exc)):
            await db.channels.update_one({"id": channel["id"]}, {"$set": {"status": "needs_reconnect"}})
        raise err from exc
    await audit(ctx, "viral.replied", "viral_post", external_id, {"reply_id": reply_id, "platform": platform})
    reply_update = {"$inc": {"replies": 1}}
    if body.cid:
        reply_update["$set"] = {"cid": body.cid}
    await db.viral_posts.update_one(
        {"workspace_id": ctx["workspace_id"], "platform": platform, "external_id": external_id},
        reply_update,
    )
    return {"ok": True, "reply_id": reply_id, "external_id": external_id, "platform": platform}


@router.post("/import/x")
async def import_from_x(body: ImportIn, ctx: dict = Depends(editor_ctx)):
    sources = [s for s in body.sources if s in IMPORT_SOURCES]
    if not sources:
        raise HTTPException(status_code=422, detail="Choose at least one source")
    channel = await db.channels.find_one({"workspace_id": ctx["workspace_id"], "platform": "x", "status": "connected", "is_sample": False}, {"_id": 0})
    if not channel:
        raise HTTPException(status_code=412, detail="Connect an X account in Channels first.")
    preset = await db.viral_presets.find_one({"workspace_id": ctx["workspace_id"], "user_id": ctx["user_id"]}, P) or {}
    search_q = build_search_query(body.query, preset.get("keywords") or [])
    if "search" in sources and not search_q:
        raise HTTPException(status_code=422, detail="Add a search query, or save keywords in your Viral preset.")
    warnings = []
    try:
        token = await x_bearer(channel)
        profile = await run_in_threadpool(user_me, token)
        user_id = profile["id"]
        fetched = []

        async def _pull(label: str, fn, *args):
            try:
                fetched.extend(await run_in_threadpool(fn, *args))
            except PermissionError as exc:
                detail = str(exc)
                if "Reconnect" in detail and label in ("bookmarks", "likes", "following"):
                    await db.channels.update_one({"id": channel["id"]}, {"$set": {"status": "needs_reconnect"}})
                    raise
                warnings.append(f"{label}: {detail}")
            except TimeoutError as exc:
                raise HTTPException(status_code=429, detail=str(exc)) from exc
            except ValueError as exc:
                warnings.append(f"{label}: {exc}")
            except Exception as exc:
                warnings.append(f"{label}: {str(exc)[:180]}")

        if "following" in sources:
            await _pull("following", list_following_feed, token, user_id, body.pages)
        if "search" in sources:
            await _pull("search", search_recent, token, search_q, body.pages)
        if "bookmarks" in sources:
            await _pull("bookmarks", list_bookmarks, token, user_id, body.pages)
        if "likes" in sources:
            await _pull("likes", list_liked, token, user_id, body.pages)
        if not fetched and warnings:
            raise HTTPException(status_code=403 if any("Reconnect" in w or "not available" in w for w in warnings) else 502, detail="; ".join(warnings))
    except HTTPException:
        raise
    except PermissionError as exc:
        detail = str(exc)
        if "Reconnect" in detail:
            await db.channels.update_one({"id": channel["id"]}, {"$set": {"status": "needs_reconnect"}})
        raise HTTPException(status_code=403, detail=detail) from exc
    except TimeoutError as exc:
        raise HTTPException(status_code=429, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)[:240]) from exc

    # Bookmarks/likes are already curated; following/search keep posts that look worth studying.
    curated = {"x_bookmarks", "x_likes"}
    ranked = []
    for item in fetched:
        if item["source"] in curated or item["likes"] >= body.min_likes or item["views"] >= max(body.min_likes * 20, 500):
            ranked.append(item)
    ranked.sort(key=lambda p: (p["likes"], p["views"], p["reposts"]), reverse=True)

    imported, skipped, filtered = 0, 0, len(fetched) - len(ranked)
    seen = set()
    for item in ranked:
        external_id = item["external_id"]
        if external_id in seen:
            skipped += 1
            continue
        seen.add(external_id)
        existing = await db.viral_posts.find_one({"workspace_id": ctx["workspace_id"], "platform": "x", "external_id": external_id}, {"_id": 0, "id": 1})
        if existing:
            skipped += 1
            continue
        doc = {
            "id": new_id(),
            "workspace_id": ctx["workspace_id"],
            "platform": "x",
            "author_name": item["author_name"],
            "author_handle": item["author_handle"],
            "followers": item["followers"],
            "text": item["text"],
            "url": item["url"],
            "views": item["views"],
            "likes": item["likes"],
            "reposts": item["reposts"],
            "replies": item["replies"],
            "format": item["format"],
            "score": _score(item["views"], item["followers"]),
            "posted_at": item["posted_at"] or now_iso(),
            "media": item["media"],
            "external_id": external_id,
            "source": item["source"],
            "is_sample": False,
            "created_at": now_iso(),
        }
        await db.viral_posts.insert_one(dict(doc))
        imported += 1
    await audit(ctx, "viral.imported", "viral_post", "", {"platform": "x", "imported": imported, "skipped": skipped, "sources": sources, "query": search_q})
    await db.channels.update_one({"id": channel["id"]}, {"$set": {"last_sync_at": now_iso()}})
    return {
        "imported": imported,
        "skipped": skipped,
        "filtered": filtered,
        "fetched": len(fetched),
        "sources": sources,
        "query": search_q,
        "warnings": warnings,
    }


BSKY_IMPORT_SOURCES = ("following", "search")


@router.post("/import/bluesky")
async def import_from_bluesky(body: ImportIn, ctx: dict = Depends(editor_ctx)):
    sources = [s for s in body.sources if s in BSKY_IMPORT_SOURCES]
    if not sources:
        raise HTTPException(status_code=422, detail="Choose Following and/or Search for Bluesky")
    channel = await _connected_channel(ctx, "bluesky")
    if not channel:
        raise HTTPException(status_code=412, detail="Connect a Bluesky account in Channels first.")
    preset = await db.viral_presets.find_one({"workspace_id": ctx["workspace_id"], "user_id": ctx["user_id"]}, P) or {}
    search_q = (body.query or "").strip() or " ".join((preset.get("keywords") or [])[:6]).strip()
    if "search" in sources and not search_q:
        raise HTTPException(status_code=422, detail="Add a search query, or save keywords in your Viral preset.")
    warnings = []
    try:
        session = await run_in_threadpool(
            bsky_session_from_channel,
            channel.get("handle") or "",
            decrypt(channel["credentials"]),
        )
        token = session["accessJwt"]
        fetched = []

        async def _pull(label: str, fn, *args):
            try:
                fetched.extend(await run_in_threadpool(fn, *args))
            except PermissionError as exc:
                detail = str(exc)
                if "Reconnect" in detail:
                    await db.channels.update_one({"id": channel["id"]}, {"$set": {"status": "needs_reconnect"}})
                    raise
                warnings.append(f"{label}: {detail}")
            except TimeoutError as exc:
                raise HTTPException(status_code=429, detail=str(exc)) from exc
            except ValueError as exc:
                warnings.append(f"{label}: {exc}")
            except Exception as exc:
                warnings.append(f"{label}: {str(exc)[:180]}")

        if "following" in sources:
            await _pull("following", bsky_list_timeline, token, body.pages)
        if "search" in sources:
            await _pull("search", bsky_search_posts, token, search_q, body.pages)
        if not fetched and warnings:
            raise HTTPException(status_code=403 if any("Reconnect" in w for w in warnings) else 502, detail="; ".join(warnings))
    except HTTPException:
        raise
    except PermissionError as exc:
        detail = str(exc)
        if "Reconnect" in detail:
            await db.channels.update_one({"id": channel["id"]}, {"$set": {"status": "needs_reconnect"}})
        raise HTTPException(status_code=403, detail=detail) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)[:240]) from exc

    ranked = []
    for item in fetched:
        if item["likes"] >= body.min_likes or item["views"] >= max(body.min_likes * 20, 500 if body.min_likes else 0):
            ranked.append(item)
    ranked.sort(key=lambda p: (p["likes"], p["views"], p["reposts"]), reverse=True)

    imported, skipped, filtered = 0, 0, len(fetched) - len(ranked)
    seen = set()
    for item in ranked:
        external_id = item["external_id"]
        if external_id in seen:
            skipped += 1
            continue
        seen.add(external_id)
        existing = await db.viral_posts.find_one(
            {"workspace_id": ctx["workspace_id"], "platform": "bluesky", "external_id": external_id},
            {"_id": 0, "id": 1},
        )
        if existing:
            skipped += 1
            continue
        doc = {
            "id": new_id(),
            "workspace_id": ctx["workspace_id"],
            "platform": "bluesky",
            "author_name": item["author_name"],
            "author_handle": item["author_handle"],
            "followers": item["followers"],
            "text": item["text"],
            "url": item["url"],
            "views": item["views"],
            "likes": item["likes"],
            "reposts": item["reposts"],
            "replies": item["replies"],
            "format": item["format"],
            "score": _score(item["views"], item["followers"]),
            "posted_at": item["posted_at"] or now_iso(),
            "media": item["media"],
            "external_id": external_id,
            "source": item["source"],
            "is_sample": False,
            "created_at": now_iso(),
        }
        await db.viral_posts.insert_one(dict(doc))
        imported += 1
    await audit(ctx, "viral.imported", "viral_post", "", {"platform": "bluesky", "imported": imported, "skipped": skipped, "sources": sources, "query": search_q})
    await db.channels.update_one({"id": channel["id"]}, {"$set": {"last_sync_at": now_iso()}})
    return {
        "imported": imported,
        "skipped": skipped,
        "filtered": filtered,
        "fetched": len(fetched),
        "sources": sources,
        "query": search_q,
        "warnings": warnings,
    }


async def _persist_imported(workspace_id: str, platform: str, fetched: list[dict], min_likes: int) -> tuple[int, int, int]:
    ranked = []
    for item in fetched:
        likes = int(item.get("likes") or 0)
        views = int(item.get("views") or 0)
        if likes >= min_likes or views >= max(min_likes * 20, 500 if min_likes else 0):
            ranked.append(item)
    ranked.sort(key=lambda p: (p.get("likes") or 0, p.get("views") or 0, p.get("reposts") or 0), reverse=True)
    imported, skipped = 0, 0
    seen = set()
    for item in ranked:
        external_id = str(item.get("external_id") or "")
        if not external_id or external_id in seen:
            skipped += 1
            continue
        seen.add(external_id)
        existing = await db.viral_posts.find_one(
            {"workspace_id": workspace_id, "platform": platform, "external_id": external_id},
            {"_id": 0, "id": 1},
        )
        if existing:
            skipped += 1
            continue
        text = (item.get("text") or "").strip()
        if not text:
            skipped += 1
            continue
        doc = {
            "id": new_id(),
            "workspace_id": workspace_id,
            "platform": platform,
            "author_name": item.get("author_name") or f"{platform} account",
            "author_handle": item.get("author_handle") or "",
            "followers": int(item.get("followers") or 0),
            "text": text,
            "url": item.get("url") or "",
            "views": int(item.get("views") or 0),
            "likes": int(item.get("likes") or 0),
            "reposts": int(item.get("reposts") or 0),
            "replies": int(item.get("replies") or 0),
            "format": item.get("format") if item.get("format") in FORMATS else "story",
            "score": _score(int(item.get("views") or 0), int(item.get("followers") or 0)),
            "posted_at": item.get("posted_at") or now_iso(),
            "media": _clean_media(item.get("media") or []),
            "external_id": external_id,
            "cid": item.get("cid") or "",
            "source": item.get("source") or f"{platform}_search",
            "is_sample": False,
            "created_at": now_iso(),
        }
        await db.viral_posts.insert_one(dict(doc))
        imported += 1
    return imported, skipped, max(0, len(fetched) - len(ranked))


@router.post("/import/{platform}")
async def import_from_platform(platform: str, body: ImportIn, ctx: dict = Depends(editor_ctx)):
    platform = (platform or "").strip().lower()
    if platform in ("x", "bluesky"):
        if platform == "x":
            return await import_from_x(body, ctx)
        return await import_from_bluesky(body, ctx)
    cap = capability(platform)
    if platform not in LIVE_PLATFORMS or not cap.get("import"):
        raise HTTPException(status_code=422, detail=f"Import isn’t available for {cap.get('name') or platform}.")
    allowed = tuple(cap.get("import_sources") or ("following", "search"))
    sources = [s for s in body.sources if s in allowed]
    if not sources:
        raise HTTPException(status_code=422, detail="Choose at least one source")
    channel = await _connected_channel(ctx, platform)
    if not channel:
        raise HTTPException(status_code=412, detail=f"Connect a {cap.get('name') or platform} account in Channels first.")
    if channel.get("is_sample"):
        raise HTTPException(status_code=422, detail="Sample channels stay inside Postry.")
    preset = await db.viral_presets.find_one({"workspace_id": ctx["workspace_id"], "user_id": ctx["user_id"]}, P) or {}
    search_q = (body.query or "").strip() or " ".join((preset.get("keywords") or [])[:6]).strip()
    if "search" in sources and not search_q:
        raise HTTPException(status_code=422, detail="Add a search query, or save keywords in your Viral preset.")
    try:
        fetched, warnings = await fetch_import(channel, sources=sources, query=search_q, pages=body.pages)
    except PermissionError as exc:
        detail = str(exc)
        if "Reconnect" in detail:
            await db.channels.update_one({"id": channel["id"]}, {"$set": {"status": "needs_reconnect"}})
        raise HTTPException(status_code=403, detail=detail) from exc
    except TimeoutError as exc:
        raise HTTPException(status_code=429, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)[:240]) from exc
    if not fetched and warnings:
        raise HTTPException(
            status_code=403 if any("Reconnect" in w or "partner" in w.lower() or "scope" in w.lower() or "permission" in w.lower() for w in warnings) else 502,
            detail="; ".join(warnings),
        )
    imported, skipped, filtered = await _persist_imported(ctx["workspace_id"], platform, fetched, body.min_likes)
    await audit(ctx, "viral.imported", "viral_post", "", {"platform": platform, "imported": imported, "skipped": skipped, "sources": sources, "query": search_q})
    await db.channels.update_one({"id": channel["id"]}, {"$set": {"last_sync_at": now_iso()}})
    return {
        "imported": imported,
        "skipped": skipped,
        "filtered": filtered,
        "fetched": len(fetched),
        "sources": sources,
        "query": search_q,
        "warnings": warnings,
    }


@router.get("/stream")
async def stream_viral_media(url: str, request: Request):
    """Same-origin proxy so network media can play inside the app."""
    return await run_in_threadpool(proxy_fetch_media, url, request.headers.get("range"))


@router.delete("/{post_id}")
async def remove_viral(post_id: str, ctx: dict = Depends(editor_ctx)):
    await get_owned("viral_posts", ctx, post_id)
    await db.viral_posts.delete_one({"id": post_id, "workspace_id": ctx["workspace_id"]})
    return {"ok": True}


@router.get("/preset")
async def get_preset(ctx: dict = Depends(get_ctx)):
    doc = await db.viral_presets.find_one({"workspace_id": ctx["workspace_id"], "user_id": ctx["user_id"]}, P)
    return doc or PresetIn().model_dump()


@router.put("/preset")
async def put_preset(body: PresetIn, ctx: dict = Depends(get_ctx)):
    if any(f not in FORMATS for f in body.formats) or body.sort not in ("newest", "views", "score", "likes"):
        raise HTTPException(status_code=422, detail="Unknown format")
    if body.media_type and body.media_type not in ("", "any", "image", "video", "none"):
        raise HTTPException(status_code=422, detail="Unknown media filter")
    data = {**body.model_dump(), "workspace_id": ctx["workspace_id"], "user_id": ctx["user_id"], "updated_at": now_iso()}
    await db.viral_presets.update_one({"workspace_id": ctx["workspace_id"], "user_id": ctx["user_id"]}, {"$set": data}, upsert=True)
    return await db.viral_presets.find_one({"workspace_id": ctx["workspace_id"], "user_id": ctx["user_id"]}, P)
