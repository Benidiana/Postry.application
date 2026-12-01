import os
import re
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

import ai
from core import db, now_iso

router = APIRouter(prefix="/api/public")
HOURLY_LIMIT = 6
GLOBAL_HOURLY_LIMIT = 300


class DemoIn(BaseModel):
    text: str = Field(min_length=8, max_length=1200)


def _client_ip(request: Request) -> str:
    # Ingress appends the real client last; earlier hops are client-controlled.
    hops = [h.strip() for h in (request.headers.get("x-forwarded-for") or "").split(",") if h.strip()]
    try:
        trusted = max(0, int(os.environ.get("TRUSTED_PROXY_HOPS", "2")))
    except ValueError:
        trusted = 2
    if len(hops) > trusted:
        return hops[-(trusted + 1)]
    if hops:
        return hops[0]
    return request.client.host if request.client else ""


def _clip(text: str, n: int) -> str:
    t = " ".join((text or "").split()).strip()
    if len(t) <= n:
        return t
    cut = t[: max(0, n - 1)].rstrip(" ,.;:—-")
    return (cut or t[:n]).rstrip() + "…"


def demo_fallback(text: str) -> dict:
    """Deterministic posts so the marketing demo works without a live AI key."""
    note = " ".join((text or "").split()).strip()
    first = re.split(r"(?<=[.!?])\s+", note, maxsplit=1)[0].strip() or note
    linkedin = _clip(f"{note}\n\nThat's the part I keep coming back to.", 700)
    x = _clip(first if len(first) >= 12 else note, 270)
    thread = [
        _clip(first, 180),
        _clip(note, 200),
        "The version I almost didn't post was the honest one.",
        "What would you have done?",
    ]
    return {"linkedin": linkedin, "x": x[:280], "thread": thread[:4]}


@router.post("/voice-demo")
async def voice_demo(body: DemoIn, request: Request):
    ip = _client_ip(request)
    since = (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()
    if await db.demo_hits.count_documents({"created_at": {"$gte": since}}) >= GLOBAL_HOURLY_LIMIT:
        raise HTTPException(status_code=429, detail="The demo is busy right now. Create a free account to keep going.")
    if await db.demo_hits.count_documents({"ip": ip, "created_at": {"$gte": since}}) >= HOURLY_LIMIT:
        raise HTTPException(status_code=429, detail="You've tried the demo a few times. Create a free account to keep going.")
    await db.demo_hits.insert_one({"ip": ip, "created_at": now_iso()})

    if not ai.configured():
        return demo_fallback(body.text)

    ctx = {"workspace_id": "public-demo", "user_id": ip}
    try:
        out = await ai.complete_json(
            ctx,
            "public.voice_demo",
            "You are Postry, a senior social media writer. Write like a real person: specific, no clichés, no emojis, no hashtags.",
            "Turn this rough note into three ready-to-post versions.\n"
            "Return JSON: {\"linkedin\": \"story-led LinkedIn post, short lines, max 700 chars\", "
            "\"x\": \"punchy X post, max 270 chars\", \"thread\": [\"3 to 4 short thread posts\"]}\n\nNote:\n" + body.text,
        )
    except HTTPException as exc:
        # Keep the landing demo usable when the provider is down or misconfigured.
        if exc.status_code in (502, 503):
            return demo_fallback(body.text)
        raise
    except Exception:
        return demo_fallback(body.text)

    thread = out.get("thread") or []
    return {
        "linkedin": out.get("linkedin", "") or demo_fallback(body.text)["linkedin"],
        "x": (out.get("x", "") or demo_fallback(body.text)["x"])[:280],
        "thread": [t for t in thread if isinstance(t, str)][:4] or demo_fallback(body.text)["thread"],
    }
