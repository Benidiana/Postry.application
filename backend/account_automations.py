"""Ready-made automations for Automated Accounts.

Connecting one turns it on for every account that is already connected.
Networks with no connected account stay in a waiting state. Drafts and reply
drafts never go out until a person approves them.
"""
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from fastapi import HTTPException

import grok_client
from account_agent import in_quiet
from account_registry import list_accounts
from core import audit, db, new_id, now_iso
from network_adapters import can_reply
from network_replies import channel_for, deliver_reply, sync_mentions
from platforms import PLATFORMS

KEYS = ("weekly_drafts", "mention_replies", "quiet_hold", "cap_watch", "fresh_version")

CATALOG = {
    "weekly_drafts": {
        "name": "Automation drafts",
        "summary": "Draft posts once a week. Approve marks a draft ready; it does not schedule it.",
    },
    "mention_replies": {
        "name": "Mention replies",
        "summary": "Draft replies to mentions.",
    },
    "quiet_hold": {
        "name": "Quiet-hours hold",
        "summary": "Hold times that fall in quiet hours.",
    },
    "cap_watch": {
        "name": "Cap watch",
        "summary": "Stop proposals when a cap is reached.",
    },
    "fresh_version": {
        "name": "Fresh version of an older post",
        "summary": "Draft a new version of an older post.",
    },
}


def _aware(stamp: str) -> datetime | None:
    if not stamp:
        return None
    try:
        value = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
    except ValueError:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value


async def _flags(workspace_id: str) -> dict:
    rows = await db.account_automations.find({"workspace_id": workspace_id}, {"_id": 0}).to_list(20)
    return {row["key"]: row for row in rows if row.get("key") in KEYS}


async def is_on(workspace_id: str, key: str) -> bool:
    row = await db.account_automations.find_one({"workspace_id": workspace_id, "key": key}, {"_id": 0, "connected": 1})
    return bool(row and row.get("connected"))


def _live_accounts(accounts: list[dict]) -> list[dict]:
    return [account for account in accounts if account.get("health") == "connected" and not account.get("is_sample")]


def _waiting_platforms(accounts: list[dict]) -> list[str]:
    live = {account.get("platform") for account in _live_accounts(accounts)}
    return [meta["name"] for key, meta in PLATFORMS.items() if key not in live]


async def present(workspace_id: str) -> dict:
    accounts = await list_accounts(workspace_id)
    flags = await _flags(workspace_id)
    live = _live_accounts(accounts)
    waiting = _waiting_platforms(accounts)
    pending_posts = await db.posts.find(
        {"workspace_id": workspace_id, "source": "automation", "review": "pending"},
        {"_id": 0, "id": 1, "caption": 1, "channel_ids": 1, "automation": 1, "created_at": 1},
    ).sort("created_at", -1).to_list(30)
    pending_replies = await db.comments.find(
        {"workspace_id": workspace_id, "reply_review": "pending"},
        {"_id": 0, "id": 1, "text": 1, "reply_draft": 1, "platform": 1, "author": 1, "channel_id": 1},
    ).sort("created_at", -1).to_list(20)
    items = []
    for key in KEYS:
        row = flags.get(key) or {}
        connected = bool(row.get("connected"))
        if not connected:
            status = "off"
        elif not live:
            status = "waiting"
        else:
            status = "active"
        note = row.get("last_note") or ""
        if connected and not live:
            note = "Waiting"
        items.append({
            "key": key,
            "name": CATALOG[key]["name"],
            "summary": CATALOG[key]["summary"],
            "connected": connected,
            "status": status,
            "waiting_for": waiting if connected else [],
            "active_accounts": [
                {"id": account["id"], "name": account.get("display_name") or account.get("platform"), "platform": account.get("platform")}
                for account in live
            ] if connected else [],
            "note": note,
            "last_run_at": row.get("last_run_at") or "",
        })
    return {
        "automations": items,
        "pending_posts": pending_posts,
        "pending_replies": pending_replies,
        "model_ready": grok_client.configured(),
    }


async def set_connected(ctx: dict, key: str, connected: bool) -> dict:
    if key not in CATALOG:
        raise HTTPException(status_code=404, detail="Unknown automation")
    now = now_iso()
    await db.account_automations.update_one(
        {"workspace_id": ctx["workspace_id"], "key": key},
        {"$set": {
            "workspace_id": ctx["workspace_id"],
            "key": key,
            "connected": connected,
            "updated_at": now,
            "connected_at": now if connected else "",
            "last_note": "Waiting" if connected else "",
        }},
        upsert=True,
    )
    await audit(ctx, "automation.connected" if connected else "automation.disconnected", "automation", key)
    if connected:
        await run_workspace(ctx, only=key)
    return await present(ctx["workspace_id"])


async def _save_note(workspace_id: str, key: str, note: str, *, ran: bool = False) -> None:
    fields = {"last_note": note, "updated_at": now_iso()}
    if ran:
        fields["last_run_at"] = now_iso()
    await db.account_automations.update_one({"workspace_id": workspace_id, "key": key}, {"$set": fields})


async def _write(system: str, prompt: str, ctx: dict | None = None,
                 automation: str = "automation") -> str:
    if not grok_client.configured():
        raise HTTPException(status_code=503, detail="Add GROK_API_KEY on the server to turn on these automations.")
    # Automations debit the same ai_credits pool as everything else;
    # provider usage is never unmetered. 402 propagates as a saved note.
    import usage_ledger
    entry = None
    if ctx and ctx.get("workspace_id"):
        entry = await usage_ledger.reserve_for(
            ctx, "ai_credits", f"automation.{automation}", provider="grok",
            model=grok_client.model())
    try:
        text = await grok_client.complete(system, prompt)
    except Exception:
        if entry:
            await usage_ledger.release(entry)
        raise
    if entry:
        await usage_ledger.settle(entry)
    return (text or "").strip()


async def _recent_captions(workspace_id: str) -> list[str]:
    rows = await db.posts.find(
        {"workspace_id": workspace_id, "caption": {"$nin": ["", None]}},
        {"_id": 0, "caption": 1},
    ).sort("updated_at", -1).to_list(6)
    return [row["caption"] for row in rows if row.get("caption")]


async def _draft_post(ctx: dict, account: dict, caption: str, automation: str) -> dict:
    doc = {
        "id": new_id(),
        "workspace_id": ctx["workspace_id"],
        "caption": caption[:4000],
        "platform_captions": {},
        "channel_ids": [account["id"]],
        "media_ids": [],
        "status": "draft",
        "scheduled_at": None,
        "timezone": "UTC",
        "review": "pending",
        "source": "automation",
        "automation": automation,
        "deliveries": [],
        "engagement": None,
        "is_sample": False,
        "created_by": ctx["user_id"],
        "created_at": now_iso(),
        "updated_at": now_iso(),
    }
    await db.posts.insert_one(dict(doc))
    return doc


def _due(row: dict, hours: int) -> bool:
    last = _aware(row.get("last_run_at") or "")
    if not last:
        return True
    return datetime.now(timezone.utc) - last >= timedelta(hours=hours)


async def _run_weekly(ctx: dict, accounts: list[dict], row: dict) -> None:
    if not _due(row, 24 * 7):
        return
    if not accounts:
        await _save_note(ctx["workspace_id"], "weekly_drafts", "Waiting")
        return
    recent = await _recent_captions(ctx["workspace_id"])
    made = 0
    for account in accounts[:5]:
        name = PLATFORMS.get(account["platform"], {}).get("name") or account["platform"]
        caption = await _write(
            "You draft one social post. Return only the post text. Do not say it was published.",
            f"Write one post for {account.get('display_name')} on {name}, in this writer's voice.\n"
            + ("Recent posts:\n" + "\n---\n".join(recent) if recent else "No recent posts yet."),
            ctx=ctx, automation="weekly_drafts",
        )
        if caption:
            await _draft_post(ctx, account, caption, "weekly_drafts")
            made += 1
    await _save_note(ctx["workspace_id"], "weekly_drafts", f"{made} draft{'s' if made != 1 else ''} waiting for approval.", ran=True)


async def _run_fresh(ctx: dict, accounts: list[dict], row: dict) -> None:
    if not _due(row, 24):
        return
    if not accounts:
        await _save_note(ctx["workspace_id"], "fresh_version", "Waiting")
        return
    source = await db.posts.find_one(
        {"workspace_id": ctx["workspace_id"], "caption": {"$nin": ["", None]}, "status": {"$in": ["published", "scheduled", "draft"]}},
        {"_id": 0, "caption": 1, "channel_ids": 1},
        sort=[("updated_at", -1)],
    )
    if not source:
        await _save_note(ctx["workspace_id"], "fresh_version", "No earlier post to rewrite yet.", ran=True)
        return
    account = next((item for item in accounts if item["id"] not in (source.get("channel_ids") or [])), accounts[0])
    name = PLATFORMS.get(account["platform"], {}).get("name") or account["platform"]
    caption = await _write(
        "Rewrite the post. Return only the new post text. Do not say it was published.",
        f"Write a fresh version of this post for {account.get('display_name')} on {name}:\n{source['caption'][:1500]}",
        ctx=ctx, automation="fresh_version",
    )
    if caption:
        await _draft_post(ctx, account, caption, "fresh_version")
        await _save_note(ctx["workspace_id"], "fresh_version", "1 draft waiting for approval.", ran=True)
    else:
        await _save_note(ctx["workspace_id"], "fresh_version", "The rewrite came back empty.", ran=True)


async def _run_mentions(ctx: dict, accounts: list[dict]) -> None:
    if not accounts:
        await _save_note(ctx["workspace_id"], "mention_replies", "Waiting")
        return
    try:
        await sync_mentions(ctx)
    except Exception:
        pass
    comments = await db.comments.find(
        {
            "workspace_id": ctx["workspace_id"],
            "is_sample": False,
            "status": "new",
            "reply_review": {"$nin": ["pending", "approved", "queued", "rejected"]},
        },
        {"_id": 0},
    ).sort("created_at", -1).to_list(8)
    made = 0
    for comment in comments:
        draft = await _write(
            "Write one short public reply. Return only the reply. Do not say it was sent.",
            f"Someone wrote: {comment.get('text') or ''}",
            ctx=ctx, automation="mention_replies",
        )
        if not draft:
            continue
        await db.comments.update_one(
            {"id": comment["id"], "workspace_id": ctx["workspace_id"]},
            {"$set": {"reply_draft": draft[:1000], "reply_review": "pending", "updated_at": now_iso()}},
        )
        made += 1
    queued = await db.comments.count_documents({"workspace_id": ctx["workspace_id"], "reply_review": "queued"})
    note = f"{made} reply draft{'s' if made != 1 else ''} waiting for approval." if made else "No new mentions waiting."
    if queued:
        note += f" {queued} approved {'reply is' if queued == 1 else 'replies are'} queued until that network can send."
    await _save_note(ctx["workspace_id"], "mention_replies", note, ran=True)


async def run_workspace(ctx: dict, only: str | None = None) -> dict:
    flags = await _flags(ctx["workspace_id"])
    accounts = _live_accounts(await list_accounts(ctx["workspace_id"]))
    keys = [only] if only else list(KEYS)
    for key in keys:
        row = flags.get(key) or {}
        if not row.get("connected"):
            continue
        try:
            if key == "weekly_drafts":
                await _run_weekly(ctx, accounts, row)
            elif key == "fresh_version":
                await _run_fresh(ctx, accounts, row)
            elif key == "mention_replies":
                await _run_mentions(ctx, accounts)
            elif key == "quiet_hold":
                await _save_note(ctx["workspace_id"], key, "On")
            elif key == "cap_watch":
                await _save_note(ctx["workspace_id"], key, "On")
        except HTTPException as exc:
            detail = exc.detail if isinstance(exc.detail, str) else "This automation could not run."
            await _save_note(ctx["workspace_id"], key, detail)
        except Exception:
            await _save_note(ctx["workspace_id"], key, "This automation could not run.")
    return await present(ctx["workspace_id"])


async def run_due() -> None:
    rows = await db.account_automations.find({"connected": True}, {"_id": 0, "workspace_id": 1}).to_list(200)
    seen = set()
    for row in rows:
        workspace_id = row.get("workspace_id")
        if not workspace_id or workspace_id in seen:
            continue
        seen.add(workspace_id)
        await run_workspace({"workspace_id": workspace_id, "user_id": "automation", "name": "Automation"})


def shift_out_of_quiet(local: datetime, start: str, end: str) -> datetime:
    if not in_quiet(local, start, end):
        return local
    hour, minute = (int(part) for part in end.split(":"))
    candidate = local.replace(hour=hour, minute=minute, second=0, microsecond=0)
    if candidate <= local:
        candidate += timedelta(days=1)
    return candidate


async def adjust_schedule(workspace_id: str, accounts: list[dict], when: str, tzname: str) -> tuple[str, list[str]]:
    """Move a proposed time out of quiet hours when that automation is connected."""
    if not await is_on(workspace_id, "quiet_hold"):
        return when, []
    stamp = datetime.fromisoformat(when.replace("Z", "+00:00"))
    if stamp.tzinfo is None:
        stamp = stamp.replace(tzinfo=timezone.utc)
    try:
        zone = ZoneInfo(tzname or "UTC")
    except Exception:
        zone = timezone.utc
    local = stamp.astimezone(zone)
    notes = []
    for _ in range(4):
        moved = False
        for account in accounts:
            rules = account.get("guardrails") or {}
            start, end = rules.get("quiet_start") or "", rules.get("quiet_end") or ""
            if start and end and in_quiet(local, start, end):
                local = shift_out_of_quiet(local, start, end)
                notes.append(f"Moved out of quiet hours for {account.get('display_name') or 'this account'}.")
                moved = True
        if not moved:
            break
    return local.astimezone(timezone.utc).isoformat(), notes


async def cap_block(workspace_id: str, reasons: list[str]) -> str | None:
    if not await is_on(workspace_id, "cap_watch"):
        return None
    hits = [reason for reason in reasons if " cap of " in reason]
    if not hits:
        return None
    note = " ".join(hits)
    await _save_note(workspace_id, "cap_watch", note)
    return note


async def decide_post(ctx: dict, post_id: str, approve: bool) -> dict:
    post = await db.posts.find_one({"id": post_id, "workspace_id": ctx["workspace_id"], "source": "automation"}, {"_id": 0})
    if not post:
        raise HTTPException(status_code=404, detail="Draft not found")
    if post.get("review") != "pending":
        raise HTTPException(status_code=409, detail="This draft was already decided")
    if approve:
        channel_ids = post.get("channel_ids") or []
        channels = await db.channels.find({"id": {"$in": channel_ids}}, {"_id": 0, "platform": 1}).to_list(10)
        from network_adapters import can_publish
        waiting = any(not can_publish(channel.get("platform") or "") for channel in channels)
        await db.posts.update_one(
            {"id": post_id},
            {"$set": {
                "review": "approved",
                "delivery_state": "waiting_network" if waiting else "ready",
                "updated_at": now_iso(),
            }},
        )
    else:
        await db.posts.update_one({"id": post_id}, {"$set": {"review": "rejected", "status": "archived", "updated_at": now_iso()}})
    await audit(ctx, "automation.approved" if approve else "automation.rejected", "post", post_id)
    return await present(ctx["workspace_id"])


async def decide_reply(ctx: dict, comment_id: str, approve: bool) -> dict:
    comment = await db.comments.find_one({"id": comment_id, "workspace_id": ctx["workspace_id"]}, {"_id": 0})
    if not comment or comment.get("reply_review") != "pending":
        raise HTTPException(status_code=404, detail="Reply draft not found")
    if not approve:
        await db.comments.update_one({"id": comment_id}, {"$set": {"reply_review": "rejected", "updated_at": now_iso()}})
        return await present(ctx["workspace_id"])
    text = (comment.get("reply_draft") or "").strip()
    if not text:
        raise HTTPException(status_code=422, detail="Reply is empty")
    channel = await channel_for(ctx, comment.get("channel_id") or "")
    if not can_reply(channel.get("platform") or ""):
        await db.comments.update_one(
            {"id": comment_id},
            {"$set": {"reply_review": "queued", "reply_queue": text, "updated_at": now_iso()}},
        )
        await audit(ctx, "automation.reply_queued", "comment", comment_id)
        return await present(ctx["workspace_id"])
    external = await deliver_reply(ctx, channel, comment.get("external_id") or "", text, comment.get("cid") or "")
    reply = {"id": new_id(), "text": text, "author": ctx.get("name") or "", "external_id": external, "created_at": now_iso()}
    await db.comments.update_one(
        {"id": comment_id},
        {"$push": {"replies": reply}, "$set": {"status": "replied", "reply_review": "approved", "updated_at": now_iso()}},
    )
    await audit(ctx, "automation.reply_approved", "comment", comment_id)
    return await present(ctx["workspace_id"])


async def flush_queued() -> None:
    """Send replies that were approved while a network could not send yet."""
    rows = await db.comments.find({"reply_review": "queued"}, {"_id": 0}).to_list(50)
    for comment in rows:
        channel = await db.channels.find_one({"id": comment.get("channel_id")}, {"_id": 0})
        if not channel or not can_reply(channel.get("platform") or ""):
            continue
        text = (comment.get("reply_queue") or comment.get("reply_draft") or "").strip()
        if not text:
            continue
        ctx = {"workspace_id": comment["workspace_id"], "user_id": "automation", "name": "Automation"}
        try:
            external = await deliver_reply(ctx, channel, comment.get("external_id") or "", text, comment.get("cid") or "")
        except Exception:
            continue
        reply = {"id": new_id(), "text": text, "author": "Automation", "external_id": external, "created_at": now_iso()}
        await db.comments.update_one(
            {"id": comment["id"]},
            {"$push": {"replies": reply}, "$set": {"status": "replied", "reply_review": "approved", "updated_at": now_iso()}},
        )


async def loop() -> None:
    import asyncio
    while True:
        try:
            await run_due()
            await flush_queued()
        except Exception:
            pass
        await asyncio.sleep(60)
