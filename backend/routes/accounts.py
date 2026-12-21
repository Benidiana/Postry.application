"""Automated Accounts hub: registry, groups, settings, and the assistant shell."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

import grok_client
import account_agent
import account_automations
from account_registry import (
    assign_group,
    create_group,
    delete_group,
    entitlements,
    list_accounts,
    list_groups,
    rename_group,
    require_accounts,
    save_settings,
)
from core import editor_ctx, get_ctx
from platforms import PLATFORMS, validate_post
from routes.content import PostIn, ScheduleIn, create_post, publish_now, schedule

router = APIRouter(prefix="/api/accounts")


class GroupIn(BaseModel):
    name: str


class GroupAssign(BaseModel):
    group_id: str | None = None


class GuardrailsIn(BaseModel):
    avoid_topics: list[str] = Field(default_factory=list)
    banned_words: list[str] = Field(default_factory=list)
    max_per_day: int = 3
    max_per_week: int = 14
    quiet_start: str = ""
    quiet_end: str = ""
    paused: bool = False


class SettingsIn(BaseModel):
    autonomy: str = "assist"
    guardrails: GuardrailsIn = Field(default_factory=GuardrailsIn)


class TargetsIn(BaseModel):
    account_ids: list[str]
    caption: str = ""
    scheduled_at: str = ""
    timezone: str = "UTC"


class ChatIn(BaseModel):
    message: str = ""
    account_ids: list[str] = Field(default_factory=list)


def _raw_channels(accounts: list[dict]) -> list[dict]:
    """validate_post only reads public channel fields. Drop anything secret anyway."""
    return [
        {
            "id": account["id"],
            "platform": account["platform"],
            "display_name": account.get("display_name") or "",
            "status": "paused" if account.get("health") == "paused" else account.get("status"),
        }
        for account in accounts
    ]


async def _registry(ctx: dict) -> dict:
    return {
        "entitlements": await entitlements(ctx["workspace_id"], ctx),
        "groups": await list_groups(ctx["workspace_id"]),
        "accounts": await list_accounts(ctx["workspace_id"]),
        "assistant": {"configured": grok_client.configured(), "model": grok_client.model() if grok_client.configured() else ""},
    }


@router.get("")
async def registry(ctx: dict = Depends(get_ctx)):
    return await _registry(ctx)


@router.get("/automations")
async def automations(ctx: dict = Depends(get_ctx)):
    return await account_automations.present(ctx["workspace_id"])


@router.post("/automations/run")
async def run_automations(ctx: dict = Depends(editor_ctx)):
    return await account_automations.run_workspace(ctx)


@router.post("/automations/{key}/connect")
async def connect_automation(key: str, ctx: dict = Depends(editor_ctx)):
    return await account_automations.set_connected(ctx, key, True)


@router.post("/automations/{key}/disconnect")
async def disconnect_automation(key: str, ctx: dict = Depends(editor_ctx)):
    return await account_automations.set_connected(ctx, key, False)


@router.post("/automations/posts/{post_id}/approve")
async def approve_automation_post(post_id: str, ctx: dict = Depends(editor_ctx)):
    return await account_automations.decide_post(ctx, post_id, True)


@router.post("/automations/posts/{post_id}/reject")
async def reject_automation_post(post_id: str, ctx: dict = Depends(editor_ctx)):
    return await account_automations.decide_post(ctx, post_id, False)


@router.post("/automations/replies/{comment_id}/approve")
async def approve_automation_reply(comment_id: str, ctx: dict = Depends(editor_ctx)):
    return await account_automations.decide_reply(ctx, comment_id, True)


@router.post("/automations/replies/{comment_id}/reject")
async def reject_automation_reply(comment_id: str, ctx: dict = Depends(editor_ctx)):
    return await account_automations.decide_reply(ctx, comment_id, False)


@router.post("/groups")
async def add_group(body: GroupIn, ctx: dict = Depends(editor_ctx)):
    return await create_group(ctx, body.name)


@router.patch("/groups/{group_id}")
async def edit_group(group_id: str, body: GroupIn, ctx: dict = Depends(editor_ctx)):
    return await rename_group(ctx, group_id, body.name)


@router.delete("/groups/{group_id}")
async def remove_group(group_id: str, ctx: dict = Depends(editor_ctx)):
    await delete_group(ctx, group_id)
    return {"ok": True}


@router.put("/{account_id}/settings")
async def put_settings(account_id: str, body: SettingsIn, ctx: dict = Depends(editor_ctx)):
    return await save_settings(ctx, account_id, body.autonomy, body.guardrails.model_dump())


@router.put("/{account_id}/group")
async def put_group(account_id: str, body: GroupAssign, ctx: dict = Depends(editor_ctx)):
    return await assign_group(ctx, account_id, body.group_id)


@router.post("/schedule")
async def schedule_accounts(body: TargetsIn, ctx: dict = Depends(editor_ctx)):
    accounts = await require_accounts(ctx, body.account_ids)
    if not body.caption.strip():
        raise HTTPException(status_code=422, detail="Write a caption first")
    if not body.scheduled_at:
        raise HTTPException(status_code=422, detail="Pick a time")
    post = {
        "caption": body.caption.strip(),
        "platform_captions": {},
        "channel_ids": [a["id"] for a in accounts],
        "media_ids": [],
        "scheduled_at": body.scheduled_at,
    }
    errors = validate_post(post, _raw_channels(accounts), [])
    if errors:
        raise HTTPException(status_code=422, detail={"message": "These accounts cannot take this post", "errors": errors})
    created = await create_post(PostIn(caption=post["caption"], channel_ids=post["channel_ids"], source="accounts"), ctx)
    return await schedule(created["id"], ScheduleIn(scheduled_at=body.scheduled_at, timezone=body.timezone or "UTC"), ctx)


@router.post("/publish")
async def publish_accounts(body: TargetsIn, ctx: dict = Depends(editor_ctx)):
    accounts = await require_accounts(ctx, body.account_ids)
    blocked = [a for a in accounts if not a["can_publish"]]
    if blocked:
        raise HTTPException(
            status_code=422,
            detail={
                "message": "These accounts cannot publish yet",
                "errors": [f"{a.get('display_name') or a['platform']}: {a['publish_reason']}" for a in blocked],
            },
        )
    if not body.caption.strip():
        raise HTTPException(status_code=422, detail="Write a caption first")
    post = {"caption": body.caption.strip(), "platform_captions": {}, "media_ids": []}
    errors = validate_post(post, _raw_channels(accounts), [])
    if errors:
        raise HTTPException(status_code=422, detail={"message": "These accounts cannot take this post", "errors": errors})
    created = await create_post(
        PostIn(caption=post["caption"], channel_ids=[a["id"] for a in accounts], source="accounts"),
        ctx,
    )
    return await publish_now(created["id"], ctx)


@router.post("/assistant")
async def assistant(body: ChatIn, ctx: dict = Depends(editor_ctx)):
    message = body.message.strip()
    if not message:
        raise HTTPException(status_code=422, detail="Ask something first")
    if len(message) > 4000:
        raise HTTPException(status_code=422, detail="Keep the message under 4,000 characters")
    accounts = await require_accounts(ctx, body.account_ids)
    if not grok_client.configured():
        names = ", ".join(
            f"{a.get('display_name') or a['platform']} on {PLATFORMS.get(a['platform'], {}).get('name', a['platform'])}"
            for a in accounts
        )
        reply = (
            f"I'm looking at {names}. The assistant model is not switched on yet — add GROK_API_KEY on the server. "
            "Nothing is published from this chat."
        )
        await account_agent.remember_turn(ctx, accounts, message, reply)
        return {"configured": False, "model": "", "reply": reply}
    return await account_agent.run_turn(ctx, accounts, message)


@router.get("/assistant/history")
async def assistant_history(account_ids: str = "", ctx: dict = Depends(get_ctx)):
    ids = [item for item in account_ids.split(",") if item]
    await require_accounts(ctx, ids)
    return await account_agent.history(ctx, ids)


@router.post("/actions/{action_id}/approve")
async def approve_action(action_id: str, ctx: dict = Depends(editor_ctx)):
    return await account_agent.decide_action(ctx, action_id, True)


@router.post("/actions/{action_id}/reject")
async def reject_action(action_id: str, ctx: dict = Depends(editor_ctx)):
    return await account_agent.decide_action(ctx, action_id, False)
