"""Free AI Feed routes: daily stream, weekly trends + career plan.

No filter = Muse Feed concept stream (onboarding interests + Feed
prompt). ?field=<id> filters to one main field.
"""
from fastapi import APIRouter, Depends
from pydantic import BaseModel

import feed_ai
from core import get_ctx
from onboarding import user_onboarding_record

router = APIRouter(prefix="/api")


async def _interests(ctx):
    record = await user_onboarding_record(ctx["user_id"])
    return (record.get("preferences") or {}).get("interests") or []


@router.get("/feed/today")
async def feed_today(field: str = "", ctx: dict = Depends(get_ctx)):
    return await feed_ai.daily_feed(ctx, await _interests(ctx), field_id=field)


@router.post("/feed/today/regenerate")
async def feed_today_regenerate(field: str = "", ctx: dict = Depends(get_ctx)):
    return await feed_ai.daily_feed(ctx, await _interests(ctx), field_id=field, force=True)


@router.get("/feed/weekly")
async def feed_weekly(ctx: dict = Depends(get_ctx)):
    return await feed_ai.weekly_report(ctx, await _interests(ctx))


@router.post("/feed/weekly/regenerate")
async def feed_weekly_regenerate(ctx: dict = Depends(get_ctx)):
    return await feed_ai.weekly_report(ctx, await _interests(ctx), force=True)


class FeedPrompt(BaseModel):
    prompt: str = ""


@router.get("/feed/prompt")
async def feed_prompt(ctx: dict = Depends(get_ctx)):
    return {"prompt": await feed_ai.get_feed_prompt(ctx["user_id"])}


@router.put("/feed/prompt")
async def feed_prompt_update(body: FeedPrompt, ctx: dict = Depends(get_ctx)):
    return {"prompt": await feed_ai.set_feed_prompt(ctx["user_id"], body.prompt)}
