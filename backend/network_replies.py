"""Pull public mentions and comments, then send replies on supported networks.

Private DMs are not part of the connected permissions. A reply here is a public
reply on the network.
"""
import logging
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from starlette.concurrency import run_in_threadpool

import facebook_api
import instagram_api
import mastodon_api
import threads_api
from bluesky_api import list_mention_notifications, reply_post
from channel_tokens import bearer as channel_bearer
from core import audit, db, decrypt, new_id, now_iso
from network_adapters import can_read_mentions
from platforms import PLATFORMS, REPLYING
from publisher import bluesky_session, x_bearer, youtube_bearer
from x_api import list_mentions, reply_tweet
from youtube_api import insert_comment_reply, list_comment_threads

log = logging.getLogger("network_replies")
SYNC_GAP = timedelta(seconds=90)


def _fresh(stamp: str) -> bool:
    if not stamp:
        return False
    try:
        seen = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
    except ValueError:
        return False
    if seen.tzinfo is None:
        seen = seen.replace(tzinfo=timezone.utc)
    return datetime.now(timezone.utc) - seen < SYNC_GAP


async def _targets(channel: dict) -> list[dict]:
    platform = channel["platform"]
    if platform == "x":
        token = await x_bearer(channel)
        user_id = channel.get("external_id") or ""
        if not user_id:
            return []
        return await run_in_threadpool(list_mentions, token, user_id)
    if platform == "bluesky":
        session = await run_in_threadpool(bluesky_session, channel.get("handle") or "", decrypt(channel["credentials"]))
        return await run_in_threadpool(list_mention_notifications, session["accessJwt"])
    if platform == "youtube":
        token = await youtube_bearer(channel)
        channel_id = channel.get("external_id") or ""
        if not channel_id:
            return []
        return await run_in_threadpool(list_comment_threads, token, channel_id)
    token = await channel_bearer(channel)
    if platform == "mastodon":
        return await run_in_threadpool(mastodon_api.list_mentions, channel.get("instance") or "mastodon.social", token)
    if platform == "instagram":
        return await run_in_threadpool(instagram_api.list_comments, token, channel.get("external_id") or "")
    if platform == "facebook":
        return await run_in_threadpool(facebook_api.list_comments, token, channel.get("external_id") or "")
    if platform == "threads":
        return await run_in_threadpool(threads_api.list_replies, token, channel.get("external_id") or "")
    return []


async def _store(ctx: dict, channel: dict, item: dict) -> None:
    external_id = item["external_id"]
    platform = channel["platform"]
    created = item.get("created_at") or now_iso()
    author = {"name": item.get("author_name") or "Someone", "handle": item.get("author_handle") or ""}
    comment = await db.comments.find_one(
        {"workspace_id": ctx["workspace_id"], "platform": platform, "external_id": external_id},
        {"_id": 0, "id": 1},
    )
    if not comment:
        await db.comments.insert_one({
            "id": new_id(),
            "workspace_id": ctx["workspace_id"],
            "channel_id": channel["id"],
            "platform": platform,
            "type": item.get("kind") or "mention",
            "author": author,
            "text": item["text"],
            "status": "new",
            "post_id": "",
            "external_id": external_id,
            "cid": item.get("cid") or "",
            "replies": [],
            "is_sample": False,
            "created_at": created,
        })
    convo = await db.conversations.find_one(
        {"workspace_id": ctx["workspace_id"], "platform": platform, "external_id": external_id},
        {"_id": 0, "id": 1},
    )
    if convo:
        return
    convo_id = new_id()
    await db.conversations.insert_one({
        "id": convo_id,
        "workspace_id": ctx["workspace_id"],
        "channel_id": channel["id"],
        "platform": platform,
        "external_id": external_id,
        "cid": item.get("cid") or "",
        "contact": {**author, "avatar_url": "", "note": "Public mention"},
        "status": "open",
        "priority": "normal",
        "unread": True,
        "last_message": item["text"],
        "last_at": created,
        "is_sample": False,
    })
    await db.messages.insert_one({
        "id": new_id(),
        "workspace_id": ctx["workspace_id"],
        "conversation_id": convo_id,
        "direction": "in",
        "text": item["text"],
        "author": author["name"],
        "delivery": "network",
        "external_id": external_id,
        "created_at": created,
    })


async def sync_mentions(ctx: dict, *, force: bool = False) -> int:
    """Import public mentions and comments for every connected account. Networks without a reader yet are skipped."""
    added = 0
    cursor = db.channels.find(
        {"workspace_id": ctx["workspace_id"], "status": "connected", "is_sample": False},
        {"_id": 0},
    )
    async for channel in cursor:
        if not can_read_mentions(channel.get("platform") or ""):
            continue
        if not force and _fresh(channel.get("mentions_synced_at") or ""):
            continue
        try:
            items = await _targets(channel)
        except Exception:
            log.exception("mention sync failed for %s", channel.get("id"))
            await db.channels.update_one({"id": channel["id"]}, {"$set": {"mentions_synced_at": now_iso()}})
            continue
        before = added
        for item in items:
            existed = await db.comments.find_one(
                {"workspace_id": ctx["workspace_id"], "platform": channel["platform"], "external_id": item["external_id"]},
                {"_id": 0, "id": 1},
            )
            await _store(ctx, channel, item)
            if not existed:
                added += 1
        await db.channels.update_one({"id": channel["id"]}, {"$set": {"mentions_synced_at": now_iso()}})
        if added > before:
            await audit(ctx, "mentions.synced", "channel", channel["id"], {"added": added - before})
    return added


def _reply_blocked(platform: str) -> HTTPException:
    meta = PLATFORMS.get(platform) or {}
    note = meta.get("reply_note") or f"Replies on {meta.get('name') or platform} aren’t available with the current public API scopes."
    return HTTPException(status_code=409, detail=note)


async def deliver_reply(ctx: dict, channel: dict, external_id: str, text: str, cid: str = "") -> str:
    platform = channel.get("platform")
    if platform == "x":
        if not str(external_id).isdigit():
            raise HTTPException(status_code=422, detail="This X post can’t be replied to from Postry.")
        try:
            token = await x_bearer(channel)
            return await run_in_threadpool(reply_tweet, token, external_id, text)
        except PermissionError as exc:
            detail = str(exc)
            if "Reconnect" in detail:
                await db.channels.update_one({"id": channel["id"]}, {"$set": {"status": "needs_reconnect"}})
            raise HTTPException(status_code=403, detail=detail) from exc
        except TimeoutError as exc:
            raise HTTPException(status_code=429, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=502, detail=str(exc)[:240]) from exc
    if platform == "bluesky":
        if not str(external_id).startswith("at://"):
            raise HTTPException(status_code=422, detail="This Bluesky post can’t be replied to from Postry.")
        try:
            session = await run_in_threadpool(bluesky_session, channel.get("handle") or "", decrypt(channel["credentials"]))
            return await run_in_threadpool(reply_post, session["accessJwt"], session["did"], external_id, text, cid)
        except PermissionError as exc:
            detail = str(exc)
            if "Reconnect" in detail:
                await db.channels.update_one({"id": channel["id"]}, {"$set": {"status": "needs_reconnect"}})
            raise HTTPException(status_code=403, detail=detail) from exc
        except TimeoutError as exc:
            raise HTTPException(status_code=429, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=502, detail=str(exc)[:240]) from exc
    if platform == "youtube":
        if not str(external_id).strip():
            raise HTTPException(status_code=422, detail="This YouTube comment can’t be replied to from Postry.")
        try:
            token = await youtube_bearer(channel)
            return await run_in_threadpool(insert_comment_reply, token, external_id, text)
        except PermissionError as exc:
            detail = str(exc)
            if "Reconnect" in detail or "reconnect" in detail:
                await db.channels.update_one({"id": channel["id"]}, {"$set": {"status": "needs_reconnect"}})
            raise HTTPException(status_code=403, detail=detail) from exc
        except TimeoutError as exc:
            raise HTTPException(status_code=429, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=502, detail=str(exc)[:240]) from exc
    if platform not in REPLYING:
        raise _reply_blocked(platform or "")
    try:
        token = await channel_bearer(channel)
        if platform == "mastodon":
            return await run_in_threadpool(mastodon_api.reply_status, channel.get("instance") or "mastodon.social", token, external_id, text)
        if platform == "instagram":
            return await run_in_threadpool(instagram_api.reply_comment, token, external_id, text)
        if platform == "facebook":
            return await run_in_threadpool(facebook_api.reply_comment, token, external_id, text)
        if platform == "threads":
            return await run_in_threadpool(threads_api.reply_to, token, channel.get("external_id") or "", external_id, text)
    except PermissionError as exc:
        detail = str(exc)
        await db.channels.update_one({"id": channel["id"]}, {"$set": {"status": "needs_reconnect"}})
        raise HTTPException(status_code=403, detail=detail) from exc
    except TimeoutError as exc:
        raise HTTPException(status_code=429, detail=str(exc)) from exc
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)[:240]) from exc
    raise _reply_blocked(platform or "")


async def channel_for(ctx: dict, channel_id: str) -> dict:
    channel = await db.channels.find_one({"id": channel_id, "workspace_id": ctx["workspace_id"]}, {"_id": 0})
    if not channel or channel.get("status") == "disconnected":
        raise HTTPException(status_code=404, detail="Connect the account again before replying.")
    if channel.get("status") != "connected" or channel.get("is_sample"):
        raise HTTPException(status_code=409, detail="This account can’t send a network reply. Reconnect it in Channels first.")
    return channel
