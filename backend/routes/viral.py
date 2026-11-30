import re
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from core import audit, db, editor_ctx, get_ctx, get_owned, new_id, now_iso

router = APIRouter(prefix="/api/viral")
P = {"_id": 0}
FORMATS = ["lead_magnet", "launch", "thread", "story", "list", "question", "hot_take"]

SAMPLE = [
    ("x", "Nora Vale", "@noravale_builds", 4200, "I built a $12k/mo product in 9 months with zero ads.\n\nHere's the exact launch checklist I used (steal it):", "launch", 1.4, 890000, 6100, 1200, 430, 1.5),
    ("x", "Theo Marsh", "@theomarsh", 18000, "Comment \"GUIDE\" and I'll send you the 40-page cold email playbook that booked 212 calls last quarter.", "lead_magnet", 6, 2100000, 14200, 3100, 9800, 30),
    ("linkedin", "Ines Duarte", "ines-duarte", 9500, "We almost lost our biggest client in week two.\n\nWhat saved it wasn't a better deck. It was one question.", "story", 30, 310000, 4800, 610, 520, 72),
    ("x", "Sam Okoye", "@samokoye", 52000, "10 tools I use every day to run a one-person studio:\n\n1. Notion\n2. Linear\n3. Cal\n…", "list", 12, 640000, 7700, 1900, 310, 100),
    ("x", "Lena Fisch", "@lenafisch", 2100, "Unpopular opinion: posting every day is the fastest way to say nothing.", "hot_take", 1.2, 420000, 5100, 880, 1400, 1.2),
    ("linkedin", "Marcus Hale", "marcus-hale", 31000, "We're live. After 14 months of building in public, Atelier OS opens to everyone today.", "launch", 50, 95000, 2200, 140, 390, 160),
    ("x", "Priya Raman", "@priyaraman", 7800, "How I'd grow from 0 to 10k followers in 90 days if I started again (a thread) 🧵", "thread", 20, 1300000, 11000, 2600, 700, 48),
    ("x", "Jonah Weiss", "@jonahw", 140000, "What's one piece of advice you'd give your 22-year-old self?", "question", 3, 260000, 3300, 120, 5200, 12),
    ("linkedin", "Aya Nakamura", "aya-nakamura", 4400, "I'm giving away the brand voice template we use with every client. Comment VOICE and I'll DM it.", "lead_magnet", 70, 180000, 3900, 410, 2700, 200),
    ("x", "Ravi Mehta", "@ravimehta", 960, "Shipped my first app today. 3 users. All of them are my mum.", "launch", 0.8, 510000, 9800, 1300, 640, 0.9),
    ("x", "Clara Bell", "@clarabell", 23000, "The 4 posts that brought me clients all had one thing in common: a real opinion.", "story", 100, 88000, 1500, 210, 160, 300),
    ("linkedin", "Felix Ortega", "felix-ortega", 12500, "5 pricing mistakes I made so you don't have to:\n\n1. Charging hourly\n2. Discounting early\n…", "list", 9, 220000, 3100, 330, 280, 20),
]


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


class PresetIn(BaseModel):
    keywords: list[str] = []
    authors: list[str] = []
    sort: str = "newest"
    min_views: int = 0
    days: int = 0
    max_followers: int = 0
    min_score: float = 0
    formats: list[str] = []
    notify_enabled: bool = False
    notify_min: int = Field(2, ge=1, le=50)


def _score(views: int, followers: int) -> float:
    return round(views / max(followers, 1), 1)


async def _seed_if_needed(ws: str):
    if await db.viral_posts.count_documents({"workspace_id": ws}) or not await db.channels.count_documents({"workspace_id": ws, "is_sample": True}):
        return
    claimed = await db.workspaces.update_one({"id": ws, "viral_seeded": {"$ne": True}}, {"$set": {"viral_seeded": True}})
    if not claimed.modified_count:
        return
    now = datetime.now(timezone.utc)
    for platform, name, handle, fol, text, fmt, hours, views, likes, reposts, replies, _ in SAMPLE:
        await db.viral_posts.insert_one({"id": new_id(), "workspace_id": ws, "platform": platform, "author_name": name, "author_handle": handle,
                                         "followers": fol, "text": text, "url": "", "views": views, "likes": likes, "reposts": reposts,
                                         "replies": replies, "format": fmt, "score": _score(views, fol),
                                         "posted_at": (now - timedelta(hours=hours)).isoformat(), "is_sample": True, "created_at": now_iso()})


@router.get("")
async def list_viral(q: str = "", min_views: int = 0, days: int = 0, max_followers: int = 0, min_score: float = 0,
                     author: str = "", formats: str = "", keywords: str = "", sort: str = "newest", ctx: dict = Depends(get_ctx)):
    await _seed_if_needed(ctx["workspace_id"])
    query = {"workspace_id": ctx["workspace_id"]}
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
    terms = [t.strip() for t in [q, *keywords.split(",")] if t.strip()]
    if terms:
        query["text"] = {"$regex": "|".join(re.escape(t) for t in terms), "$options": "i"}
    order = {"newest": [("posted_at", -1)], "views": [("views", -1)], "score": [("score", -1)], "likes": [("likes", -1)]}.get(sort, [("posted_at", -1)])
    items = await db.viral_posts.find(query, P).sort(order).to_list(300)
    cutoff = (datetime.now(timezone.utc) - timedelta(hours=24)).isoformat()
    return [{**p, "trending": p["posted_at"] >= cutoff and p["views"] >= 100000} for p in items]


@router.post("")
async def save_viral(body: ViralIn, ctx: dict = Depends(editor_ctx)):
    if not body.text.strip() or not body.author_name.strip():
        raise HTTPException(status_code=422, detail="Author and text are required")
    if body.format not in FORMATS or body.platform not in ("x", "linkedin", "threads", "bluesky", "instagram"):
        raise HTTPException(status_code=422, detail="Unknown format or platform")
    doc = {"id": new_id(), "workspace_id": ctx["workspace_id"], **body.model_dump(), "score": _score(body.views, body.followers),
           "posted_at": body.posted_at or now_iso(), "is_sample": False, "created_at": now_iso()}
    await db.viral_posts.insert_one(dict(doc))
    await audit(ctx, "viral.saved", "viral_post", doc["id"])
    return await get_owned("viral_posts", ctx, doc["id"])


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
    data = {**body.model_dump(), "workspace_id": ctx["workspace_id"], "user_id": ctx["user_id"], "updated_at": now_iso()}
    await db.viral_presets.update_one({"workspace_id": ctx["workspace_id"], "user_id": ctx["user_id"]}, {"$set": data}, upsert=True)
    return await db.viral_presets.find_one({"workspace_id": ctx["workspace_id"], "user_id": ctx["user_id"]}, P)
