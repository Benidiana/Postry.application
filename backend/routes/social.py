import os
import re
import secrets
from urllib.parse import urlencode

import requests
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import RedirectResponse
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

from core import NO_ID, audit, db, editor_ctx, encrypt, get_ctx, get_owned, new_id, notify, now_iso
from platforms import PLATFORMS, is_configured, public_platforms
from publisher import bluesky_session

router = APIRouter(prefix="/api")


class BlueskyIn(BaseModel):
    handle: str
    app_password: str


class ChannelPatch(BaseModel):
    status: str


class ReplyIn(BaseModel):
    text: str


class ConvPatch(BaseModel):
    status: str | None = None
    priority: str | None = None
    unread: bool | None = None


class CommentPatch(BaseModel):
    status: str


class BulkIn(BaseModel):
    ids: list[str]
    status: str


def clean_channel(c: dict) -> dict:
    return {k: v for k, v in c.items() if k not in ("credentials", "refresh_token")}


@router.get("/platforms")
async def platforms(ctx: dict = Depends(get_ctx)):
    return public_platforms()


@router.get("/channels")
async def channels(ctx: dict = Depends(get_ctx)):
    docs = await db.channels.find({"workspace_id": ctx["workspace_id"], "status": {"$ne": "disconnected"}}, {"_id": 0}).sort("platform", 1).to_list(100)
    return [clean_channel(c) for c in docs]


@router.post("/channels/bluesky")
async def connect_bluesky(body: BlueskyIn, ctx: dict = Depends(editor_ctx)):
    handle = body.handle.strip().lstrip("@")
    try:
        s = await run_in_threadpool(bluesky_session, handle, body.app_password.strip())
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Bluesky: {exc}")
    doc = {"workspace_id": ctx["workspace_id"], "platform": "bluesky", "display_name": s.get("handle", handle),
           "handle": s.get("handle", handle), "external_id": s["did"], "avatar_url": "", "status": "connected", "is_sample": False,
           "permissions": ["publish"], "credentials": encrypt(body.app_password.strip()), "connected_at": now_iso(), "last_sync_at": now_iso()}
    existing = await db.channels.find_one({"workspace_id": ctx["workspace_id"], "external_id": s["did"]}, {"_id": 0})
    cid = existing["id"] if existing else new_id()
    await db.channels.update_one({"id": cid}, {"$set": {**doc, "id": cid}}, upsert=True)
    await audit(ctx, "channel.connected", "channel", cid, {"platform": "bluesky"})
    await notify(ctx["workspace_id"], "system", "Bluesky connected", f"@{doc['handle']} is ready to publish.", "/channels")
    return clean_channel(await db.channels.find_one({"id": cid}, {"_id": 0}))


def _redirect_uri(request: Request, platform: str) -> str:
    base = os.environ.get("PUBLIC_APP_URL") or str(request.base_url).rstrip("/")
    return f"{base}/api/oauth/{platform}/callback"


@router.post("/channels/{platform}/oauth/start")
async def oauth_start(platform: str, request: Request, ctx: dict = Depends(editor_ctx)):
    p = PLATFORMS.get(platform)
    if not p or p["connect"] != "oauth":
        raise HTTPException(status_code=404, detail="Unknown OAuth platform")
    if not is_configured(platform):
        raise HTTPException(status_code=412, detail={"message": f"{p['name']} developer app credentials are not configured",
                                                     "required_env": p["env"]})
    state = secrets.token_urlsafe(24)
    await db.oauth_states.insert_one({"state": state, "platform": platform, "workspace_id": ctx["workspace_id"],
                                      "user_id": ctx["user_id"], "created_at": now_iso()})
    params = {"response_type": "code", "client_id": os.environ[p["env"][0]], "redirect_uri": _redirect_uri(request, platform),
              "scope": p["scope"], "state": state}
    if platform == "x":
        params.update({"code_challenge": state, "code_challenge_method": "plain"})
    return {"url": f"{p['auth_url']}?{urlencode(params)}"}


@router.get("/oauth/{platform}/callback")
async def oauth_callback(platform: str, request: Request, code: str = "", state: str = "", error: str = ""):
    st = await db.oauth_states.find_one_and_delete({"state": state, "platform": platform})
    if not st or error or not code:
        return RedirectResponse("/channels?oauth=failed")
    p = PLATFORMS[platform]
    data = {"grant_type": "authorization_code", "code": code, "redirect_uri": _redirect_uri(request, platform),
            "client_id": os.environ[p["env"][0]], "client_secret": os.environ[p["env"][1]]}
    if platform == "x":
        data["code_verifier"] = state
    r = await run_in_threadpool(requests.post, p["token_url"], data=data, timeout=20)
    if r.status_code != 200:
        return RedirectResponse("/channels?oauth=failed")
    tok = r.json()
    cid = new_id()
    await db.channels.insert_one({"id": cid, "workspace_id": st["workspace_id"], "platform": platform, "display_name": p["name"] + " account",
                                  "handle": "", "avatar_url": "", "status": "connected", "is_sample": False, "permissions": p["scope"].split(),
                                  "credentials": encrypt(tok.get("access_token", "")),
                                  "refresh_token": encrypt(tok["refresh_token"]) if tok.get("refresh_token") else "",
                                  "connected_at": now_iso(), "last_sync_at": now_iso()})
    return RedirectResponse("/channels?oauth=connected")


@router.patch("/channels/{channel_id}")
async def update_channel(channel_id: str, body: ChannelPatch, ctx: dict = Depends(editor_ctx)):
    ch = await get_owned("channels", ctx, channel_id)
    if body.status not in ("paused", "connected", "sample"):
        raise HTTPException(status_code=422, detail="Invalid status")
    status = "sample" if ch.get("is_sample") and body.status != "paused" else body.status
    await db.channels.update_one({"id": channel_id}, {"$set": {"status": status}})
    await audit(ctx, f"channel.{body.status}", "channel", channel_id)
    return clean_channel({**ch, "status": status})


@router.post("/channels/{channel_id}/sync")
async def sync_channel(channel_id: str, ctx: dict = Depends(editor_ctx)):
    ch = await get_owned("channels", ctx, channel_id)
    if ch["platform"] == "bluesky" and not ch.get("is_sample"):
        from core import decrypt
        try:
            await run_in_threadpool(bluesky_session, ch["handle"], decrypt(ch["credentials"]))
            status = "connected" if ch["status"] != "paused" else "paused"
        except Exception:
            status = "needs_reconnect"
        await db.channels.update_one({"id": channel_id}, {"$set": {"status": status, "last_sync_at": now_iso()}})
        return clean_channel({**ch, "status": status, "last_sync_at": now_iso()})
    await db.channels.update_one({"id": channel_id}, {"$set": {"last_sync_at": now_iso()}})
    return clean_channel({**ch, "last_sync_at": now_iso()})


@router.delete("/channels/{channel_id}")
async def disconnect(channel_id: str, ctx: dict = Depends(editor_ctx)):
    await get_owned("channels", ctx, channel_id)
    await db.channels.update_one({"id": channel_id, "workspace_id": ctx["workspace_id"]},
                                 {"$set": {"status": "disconnected", "credentials": "", "refresh_token": "", "disconnected_at": now_iso()}})
    await audit(ctx, "channel.disconnected", "channel", channel_id)
    return {"ok": True}


@router.get("/conversations")
async def conversations(q: str = "", channel_id: str = "", filter: str = "all", ctx: dict = Depends(get_ctx)):
    query = {"workspace_id": ctx["workspace_id"]}
    if channel_id:
        query["channel_id"] = channel_id
    if filter == "unread":
        query["unread"] = True
    elif filter == "priority":
        query["priority"] = "high"
    elif filter in ("open", "closed"):
        query["status"] = filter
    if q:
        query["$or"] = [{"contact.name": {"$regex": re.escape(q), "$options": "i"}}, {"last_message": {"$regex": re.escape(q), "$options": "i"}}]
    return await db.conversations.find(query, {"_id": 0}).sort("last_at", -1).to_list(200)


@router.get("/conversations/{conv_id}")
async def conversation(conv_id: str, ctx: dict = Depends(get_ctx)):
    conv = await get_owned("conversations", ctx, conv_id)
    if conv.get("unread"):
        await db.conversations.update_one({"id": conv_id}, {"$set": {"unread": False}})
        conv["unread"] = False
    msgs = await db.messages.find({"conversation_id": conv_id, "workspace_id": ctx["workspace_id"]}, {"_id": 0}).sort("created_at", 1).to_list(500)
    history = await db.conversations.count_documents({"workspace_id": ctx["workspace_id"], "contact.handle": conv["contact"]["handle"]})
    return {**conv, "messages": msgs, "history_count": history}


@router.post("/conversations/{conv_id}/messages")
async def reply(conv_id: str, body: ReplyIn, ctx: dict = Depends(editor_ctx)):
    conv = await get_owned("conversations", ctx, conv_id)
    if not body.text.strip():
        raise HTTPException(status_code=422, detail="Reply is empty")
    if not conv.get("is_sample"):
        raise HTTPException(status_code=409, detail=f"Sending direct replies on {PLATFORMS[conv['platform']]['name']} isn't supported through its official API in Postry yet")
    msg = {"id": new_id(), "workspace_id": ctx["workspace_id"], "conversation_id": conv_id, "direction": "out",
           "text": body.text.strip(), "author": ctx["name"], "delivery": "sample", "created_at": now_iso()}
    await db.messages.insert_one(dict(msg))
    await db.conversations.update_one({"id": conv_id}, {"$set": {"last_message": msg["text"], "last_at": msg["created_at"], "unread": False}})
    await audit(ctx, "conversation.replied", "conversation", conv_id)
    return msg


@router.patch("/conversations/{conv_id}")
async def update_conv(conv_id: str, body: ConvPatch, ctx: dict = Depends(editor_ctx)):
    await get_owned("conversations", ctx, conv_id)
    data = {k: v for k, v in body.model_dump().items() if v is not None}
    if data.get("status", "open") not in ("open", "closed") or data.get("priority", "normal") not in ("low", "normal", "high"):
        raise HTTPException(status_code=422, detail="Invalid status or priority")
    await db.conversations.update_one({"id": conv_id}, {"$set": data})
    return await get_owned("conversations", ctx, conv_id)


COMMENT_STATUSES = ("new", "replied", "hidden", "flagged", "resolved")


@router.get("/comments")
async def comments(status: str = "", type: str = "", channel_id: str = "", q: str = "", ctx: dict = Depends(get_ctx)):
    query = {"workspace_id": ctx["workspace_id"]}
    for k, v in (("status", status), ("type", type), ("channel_id", channel_id)):
        if v:
            query[k] = v
    if q:
        query["text"] = {"$regex": re.escape(q), "$options": "i"}
    items = await db.comments.find(query, {"_id": 0}).sort("created_at", -1).to_list(300)
    posts = {p["id"]: p async for p in db.posts.find({"id": {"$in": list({c["post_id"] for c in items})}}, {"_id": 0, "id": 1, "caption": 1, "media_ids": 1})}
    return [{**c, "post": posts.get(c["post_id"])} for c in items]


@router.post("/comments/{comment_id}/reply")
async def reply_comment(comment_id: str, body: ReplyIn, ctx: dict = Depends(editor_ctx)):
    c = await get_owned("comments", ctx, comment_id)
    if not c.get("is_sample"):
        raise HTTPException(status_code=409, detail="Comment replies for this platform aren't enabled yet")
    r = {"id": new_id(), "text": body.text.strip(), "author": ctx["name"], "created_at": now_iso()}
    await db.comments.update_one({"id": comment_id}, {"$push": {"replies": r}, "$set": {"status": "replied"}})
    await audit(ctx, "comment.replied", "comment", comment_id)
    return await get_owned("comments", ctx, comment_id)


@router.patch("/comments/{comment_id}")
async def update_comment(comment_id: str, body: CommentPatch, ctx: dict = Depends(editor_ctx)):
    if body.status not in COMMENT_STATUSES:
        raise HTTPException(status_code=422, detail="Invalid status")
    await get_owned("comments", ctx, comment_id)
    await db.comments.update_one({"id": comment_id}, {"$set": {"status": body.status}})
    await audit(ctx, f"comment.{body.status}", "comment", comment_id)
    return await get_owned("comments", ctx, comment_id)


@router.post("/comments/bulk")
async def bulk_comments(body: BulkIn, ctx: dict = Depends(editor_ctx)):
    if not body.ids:
        raise HTTPException(status_code=422, detail="Select at least one item")
    if body.status not in COMMENT_STATUSES:
        raise HTTPException(status_code=422, detail="Invalid status")
    res = await db.comments.update_many({"id": {"$in": body.ids}, "workspace_id": ctx["workspace_id"]}, {"$set": {"status": body.status}})
    await audit(ctx, f"comment.bulk_{body.status}", "comment", "", {"count": res.modified_count})
    return {"updated": res.modified_count}
