import asyncio
import logging
from datetime import datetime, timedelta, timezone

import requests
from starlette.concurrency import run_in_threadpool

from core import db, decrypt, encrypt, notify, now_iso
from x_api import expiry_iso, post_tweet, refresh_token

log = logging.getLogger("publisher")
MAX_ATTEMPTS = 3
BSKY = "https://bsky.social/xrpc"


def bluesky_session(handle: str, app_password: str) -> dict:
    r = requests.post(f"{BSKY}/com.atproto.server.createSession", json={"identifier": handle, "password": app_password}, timeout=15)
    if r.status_code != 200:
        raise ValueError(r.json().get("message", "Bluesky rejected the credentials"))
    return r.json()


def bluesky_post(handle: str, app_password: str, text: str) -> str:
    s = bluesky_session(handle, app_password)
    record = {"$type": "app.bsky.feed.post", "text": text, "createdAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")}
    r = requests.post(f"{BSKY}/com.atproto.repo.createRecord", timeout=15,
                      headers={"Authorization": f"Bearer {s['accessJwt']}"},
                      json={"repo": s["did"], "collection": "app.bsky.feed.post", "record": record})
    if r.status_code != 200:
        raise ValueError(r.json().get("message", "Bluesky rejected the post"))
    return r.json()["uri"]


async def x_bearer(channel: dict) -> str:
    """Return a usable X access token, refreshing it when the stored one has expired."""
    expires = channel.get("token_expires_at") or ""
    if channel.get("refresh_token") and expires and expires <= now_iso():
        try:
            fresh = await run_in_threadpool(refresh_token, decrypt(channel["refresh_token"]))
        except Exception as exc:
            raise PermissionError(str(exc)) from exc
        stored = {"credentials": encrypt(fresh["access_token"]), "token_expires_at": expiry_iso(fresh)}
        if fresh.get("refresh_token"):
            stored["refresh_token"] = encrypt(fresh["refresh_token"])
        await db.channels.update_one({"id": channel["id"]}, {"$set": stored})
        channel["token_expires_at"] = stored["token_expires_at"]
        return fresh["access_token"]
    if not channel.get("credentials"):
        raise PermissionError("X access token is missing")
    return decrypt(channel["credentials"])


async def deliver(post: dict, channel: dict) -> dict:
    text = (post.get("platform_captions") or {}).get(channel["platform"]) or post["caption"]
    if channel.get("is_sample"):
        return {"status": "published", "error": "", "external_id": "", "note": "Sample channel: not sent to any platform"}
    if channel["status"] != "connected":
        return {"status": "failed", "error": "Channel is not connected. Reconnect it in Channels."}
    if channel["platform"] == "bluesky":
        try:
            uri = await run_in_threadpool(bluesky_post, channel["handle"], decrypt(channel["credentials"]), text)
            return {"status": "published", "error": "", "external_id": uri}
        except Exception as exc:
            return {"status": "retry", "error": str(exc)[:300]}
    if channel["platform"] == "x":
        if post.get("media_ids"):
            return {"status": "failed", "error": "X currently publishes the caption. Remove the attachment and try again."}
        try:
            token = await x_bearer(channel)
            try:
                tweet_id = await run_in_threadpool(post_tweet, token, text)
            except PermissionError:
                if not channel.get("refresh_token"):
                    raise
                channel["token_expires_at"] = now_iso()
                token = await x_bearer(channel)
                tweet_id = await run_in_threadpool(post_tweet, token, text)
            return {"status": "published", "error": "", "external_id": tweet_id}
        except PermissionError:
            await db.channels.update_one({"id": channel["id"]}, {"$set": {"status": "needs_reconnect"}})
            return {"status": "failed", "error": "X needs to be reconnected."}
        except TimeoutError as exc:
            return {"status": "retry", "error": str(exc)[:300]}
        except Exception as exc:
            return {"status": "retry", "error": str(exc)[:300]}
    return {"status": "failed", "error": f"Publishing to {channel['platform']} is not enabled yet in Postry."}


async def process_post(post: dict):
    channels = {c["id"]: c async for c in db.channels.find({"id": {"$in": post["channel_ids"]}, "workspace_id": post["workspace_id"]}, {"_id": 0})}
    existing = {d["channel_id"]: d for d in post.get("deliveries", [])}
    deliveries, retry = [], False
    for cid in post["channel_ids"]:
        prev = existing.get(cid, {"channel_id": cid, "attempts": 0})
        if prev.get("status") == "published":  # idempotent: never re-send a delivered channel
            deliveries.append(prev)
            continue
        ch = channels.get(cid)
        res = await deliver(post, ch) if ch else {"status": "failed", "error": "Channel was removed"}
        attempts = prev.get("attempts", 0) + 1
        status = res["status"]
        if status == "retry":
            status = "failed" if attempts >= MAX_ATTEMPTS else "pending"
            retry = retry or status == "pending"
        deliveries.append({**prev, **res, "status": status, "attempts": attempts,
                           "published_at": now_iso() if status == "published" else None})
    if retry:
        final, next_at = "scheduled", (datetime.now(timezone.utc) + timedelta(minutes=2)).isoformat()
    else:
        final = "published" if all(d["status"] == "published" for d in deliveries) else "failed"
        next_at = post["scheduled_at"]
    await db.posts.update_one({"id": post["id"]}, {"$set": {"status": final, "deliveries": deliveries, "retry_at": next_at if retry else None,
                                                             "published_at": now_iso() if final == "published" else None, "updated_at": now_iso()}})
    if final == "failed":
        errs = "; ".join(d.get("error", "") for d in deliveries if d["status"] == "failed")
        await notify(post["workspace_id"], "publishing", "A post failed to publish", errs[:240], "/queue")
    elif final == "published":
        await notify(post["workspace_id"], "publishing", "Post published", post["caption"][:120], "/feed")


async def run_due():
    now = now_iso()
    while True:
        post = await db.posts.find_one_and_update(
            {"status": "scheduled", "$or": [{"retry_at": {"$lte": now}}, {"retry_at": None, "scheduled_at": {"$lte": now}}]},
            {"$set": {"status": "publishing", "updated_at": now}}, projection={"_id": 0})
        if not post:
            return
        try:
            await process_post(post)
        except Exception:
            log.exception("publish failed for %s", post["id"])
            await db.posts.update_one({"id": post["id"]}, {"$set": {"status": "failed"}})


async def loop():
    while True:
        try:
            await db.posts.update_many({"status": "publishing", "updated_at": {"$lte": (datetime.now(timezone.utc) - timedelta(minutes=10)).isoformat()}},
                                       {"$set": {"status": "scheduled"}})
            await run_due()
        except Exception:
            log.exception("publisher loop error")
        await asyncio.sleep(20)
