import logging
import os
import re
import secrets

import requests
from fastapi import APIRouter, Body, Depends, HTTPException, Request
from fastapi.responses import RedirectResponse
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

from core import NO_ID, audit, db, decrypt, editor_ctx, encrypt, get_ctx, get_owned, new_id, notify, now_iso
from oauth_connect import authorize_url as oauth_authorize_url
from oauth_connect import exchange_code as oauth_exchange_code
from oauth_connect import expiry_from_seconds, fetch_profile
from account_registry import upsert_connected_account
from channel_tokens import bearer as channel_bearer
import tiktok_api
from mastodon_api import app_for_instance, authorize_url as mastodon_authorize_url
from mastodon_api import exchange_code as mastodon_exchange_code
from mastodon_api import fetch_profile as mastodon_profile
from mastodon_api import normalize_instance
from network_replies import channel_for, deliver_reply, sync_mentions
from platforms import PLATFORMS, is_configured, public_platforms
from publisher import bluesky_session, normalize_bluesky_app_password, normalize_bluesky_handle, x_bearer, youtube_bearer
from x_api import authorize_url, exchange_code, expiry_iso, pkce_verifier, user_me
from youtube_api import expiry_from_seconds as youtube_expiry
from youtube_api import fetch_channel, redirect_uri as youtube_redirect_uri, revoke_token

router = APIRouter(prefix="/api")
logger = logging.getLogger(__name__)


class BlueskyIn(BaseModel):
    handle: str
    app_password: str


class OauthStartIn(BaseModel):
    instance: str | None = None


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


def _app_origin(request: Request) -> str:
    public = os.environ.get("PUBLIC_APP_URL", "").strip().rstrip("/")
    if public:
        return public
    # Render sets this to the service URL, so OAuth callbacks match the live host.
    hosted = os.environ.get("RENDER_EXTERNAL_URL", "").strip().rstrip("/")
    if hosted:
        return hosted
    for origin in os.environ.get("CORS_ORIGINS", "").split(","):
        origin = origin.strip().rstrip("/")
        if origin and origin != "*":
            return origin
    return str(request.base_url).rstrip("/")


def _redirect_uri(request: Request, platform: str) -> str:
    origin = _app_origin(request)
    if platform == "youtube":
        return youtube_redirect_uri(origin)
    override = {
        "linkedin": "LINKEDIN_REDIRECT_URI",
        "instagram": "INSTAGRAM_REDIRECT_URI",
        "tiktok": "TIKTOK_REDIRECT_URI",
    }.get(platform)
    if override:
        custom = os.environ.get(override, "").strip()
        if custom:
            return custom
    return f"{origin}/api/oauth/{platform}/callback"


def _safe_return(path: str) -> str:
    return path if path in ("/accounts", "/channels") else "/channels"


def _channels_redirect(request: Request, result: str, return_to: str = "/channels") -> RedirectResponse:
    return RedirectResponse(f"{_app_origin(request)}{_safe_return(return_to)}?oauth={result}")


@router.get("/platforms")
async def platforms(request: Request, ctx: dict = Depends(get_ctx)):
    return public_platforms(_app_origin(request))


@router.get("/channels")
async def channels(ctx: dict = Depends(get_ctx)):
    docs = await db.channels.find({"workspace_id": ctx["workspace_id"], "status": {"$ne": "disconnected"}}, {"_id": 0}).sort("platform", 1).to_list(100)
    return [clean_channel(c) for c in docs]


@router.post("/channels/bluesky")
async def connect_bluesky(body: BlueskyIn, ctx: dict = Depends(editor_ctx)):
    handle = normalize_bluesky_handle(body.handle)
    password = normalize_bluesky_app_password(body.app_password)
    if not handle or not password:
        raise HTTPException(status_code=422, detail="Add your Bluesky handle and an app password.")
    try:
        s = await run_in_threadpool(bluesky_session, handle, password)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except requests.Timeout as exc:
        raise HTTPException(status_code=504, detail="Bluesky timed out. Try again in a moment.") from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Couldn’t reach Bluesky ({exc.__class__.__name__}).") from exc
    resolved = (s.get("handle") or handle).lstrip("@")
    try:
        stored_secret = encrypt(password)
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Server encryption key is misconfigured. Check TOKEN_ENCRYPTION_KEY on Render.") from exc
    doc = {
        "workspace_id": ctx["workspace_id"],
        "platform": "bluesky",
        "display_name": resolved,
        "handle": resolved,
        "external_id": s["did"],
        "avatar_url": "",
        "status": "connected",
        "is_sample": False,
        "permissions": ["publish"],
        "credentials": stored_secret,
        "last_sync_at": now_iso(),
    }
    cid = await upsert_connected_account(ctx["workspace_id"], "bluesky", s["did"], doc)
    await audit(ctx, "channel.connected", "channel", cid, {"platform": "bluesky"})
    await notify(ctx["workspace_id"], "system", "Bluesky connected", f"@{doc['handle']} is ready to publish.", "/channels")
    return clean_channel(await db.channels.find_one({"id": cid}, {"_id": 0}))


@router.post("/channels/{platform}/oauth/start")
async def oauth_start(platform: str, request: Request, next: str = "", body: OauthStartIn | None = Body(default=None), ctx: dict = Depends(editor_ctx)):
    p = PLATFORMS.get(platform)
    if not p or p["connect"] not in ("oauth", "mastodon"):
        raise HTTPException(status_code=404, detail="Unknown OAuth platform")
    redirect_uri = _redirect_uri(request, platform)
    if platform != "mastodon" and not is_configured(platform):
        raise HTTPException(status_code=412, detail={"message": f"{p['name']} developer app credentials are not configured",
                                                     "required_env": p["env"], "redirect_uri": redirect_uri})
    state = secrets.token_urlsafe(24)
    verifier = pkce_verifier() if platform == "x" else ""
    extra = {}
    if platform == "mastodon":
        try:
            instance = normalize_instance((body.instance if body else "") or "mastodon.social")
            app_creds = await app_for_instance(instance, redirect_uri, _app_origin(request))
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        except requests.Timeout as exc:
            raise HTTPException(status_code=504, detail="That Mastodon instance timed out. Try again in a moment.") from exc
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"Couldn’t reach that Mastodon instance ({exc.__class__.__name__}).") from exc
        extra = {
            "instance": instance,
            "client_id": app_creds["client_id"],
            "client_secret": encrypt(app_creds["client_secret"]),
        }
    await db.oauth_states.insert_one({"state": state, "platform": platform, "workspace_id": ctx["workspace_id"],
                                      "user_id": ctx["user_id"], "code_verifier": verifier, "return_to": _safe_return(next),
                                      "created_at": now_iso(), **extra})
    if platform == "x":
        return {"url": authorize_url(redirect_uri, state, verifier), "redirect_uri": redirect_uri}
    if platform == "tiktok":
        return {"url": oauth_authorize_url(platform, redirect_uri, state), "redirect_uri": redirect_uri}
    if platform == "mastodon":
        return {"url": mastodon_authorize_url(extra["instance"], extra["client_id"], redirect_uri, state), "redirect_uri": redirect_uri}
    return {"url": oauth_authorize_url(platform, redirect_uri, state), "redirect_uri": redirect_uri}


async def _save_x_channel(st: dict, tok: dict, profile: dict) -> None:
    handle = f"@{profile['username']}"
    fields = {"workspace_id": st["workspace_id"], "platform": "x", "display_name": profile.get("name") or handle,
              "handle": handle, "external_id": profile["id"], "avatar_url": profile.get("profile_image_url") or "",
              "status": "connected", "is_sample": False, "permissions": PLATFORMS["x"]["scope"].split(),
              "credentials": encrypt(tok["access_token"]),
              "refresh_token": encrypt(tok["refresh_token"]) if tok.get("refresh_token") else "",
              "token_expires_at": expiry_iso(tok), "last_sync_at": now_iso()}
    cid = await upsert_connected_account(st["workspace_id"], "x", profile["id"], fields)
    await audit({"workspace_id": st["workspace_id"], "user_id": st.get("user_id", ""), "name": "X"}, "channel.connected", "channel", cid, {"platform": "x"})
    await notify(st["workspace_id"], "system", "X connected", f"{handle} is ready to publish.", "/channels")


@router.get("/oauth/{platform}/callback")
async def oauth_callback(platform: str, request: Request, code: str = "", state: str = "", error: str = ""):
    st = await db.oauth_states.find_one_and_delete({"state": state, "platform": platform})
    return_to = (st or {}).get("return_to") or "/channels"
    if error:
        logger.warning("oauth callback error for %s: %s", platform, error)
    if st and st.get("created_at"):
        try:
            from datetime import datetime, timedelta, timezone
            created = datetime.fromisoformat(str(st["created_at"]).replace("Z", "+00:00"))
            if created.tzinfo is None:
                created = created.replace(tzinfo=timezone.utc)
            if datetime.now(timezone.utc) - created > timedelta(minutes=15):
                logger.warning("oauth state expired for %s", platform)
                st = None
        except ValueError:
            pass
    if not st or error or not code:
        return _channels_redirect(request, "failed", return_to)
    p = PLATFORMS[platform]
    redirect_uri = _redirect_uri(request, platform)
    if platform == "x":
        if not st.get("code_verifier"):
            return _channels_redirect(request, "failed", return_to)
        try:
            tok = await run_in_threadpool(exchange_code, code, st["code_verifier"], redirect_uri)
            profile = await run_in_threadpool(user_me, tok["access_token"])
            await _save_x_channel(st, tok, profile)
        except Exception:
            return _channels_redirect(request, "failed", return_to)
        return _channels_redirect(request, "connected", return_to)
    try:
        if platform == "mastodon":
            secret = decrypt(st["client_secret"]) if st.get("client_secret") else ""
            tok = await run_in_threadpool(
                mastodon_exchange_code, st.get("instance") or "", st.get("client_id") or "", secret, code, redirect_uri,
            )
            access = tok.get("access_token") or ""
            if not access:
                return _channels_redirect(request, "failed", return_to)
            profile = await run_in_threadpool(mastodon_profile, st.get("instance") or "", access)
        else:
            tok = await run_in_threadpool(oauth_exchange_code, platform, code, redirect_uri, st.get("code_verifier") or "")
            access = tok.get("access_token") or ""
            if not access:
                return _channels_redirect(request, "failed", return_to)
            if platform == "youtube" and not tok.get("refresh_token"):
                return _channels_redirect(request, "failed", return_to)
            profile = await run_in_threadpool(fetch_profile, platform, access)
        # Facebook publishes with the Page token when available.
        store_token = profile.pop("page_access_token", None) or access
        extra_profile = {k: profile.pop(k) for k in ("instance", "profile_url") if k in profile}
        external_id = str(profile.get("external_id") or "")
        perms = [s for s in (p.get("scope") or "read write").replace(",", " ").split() if s]
        fields = {
            "workspace_id": st["workspace_id"],
            "platform": platform,
            "display_name": profile.get("display_name") or f"{p['name']} account",
            "handle": profile.get("handle") or "",
            "external_id": external_id,
            "avatar_url": profile.get("avatar_url") or "",
            "status": "connected",
            "is_sample": False,
            "permissions": perms,
            "credentials": encrypt(store_token),
            "refresh_token": encrypt(tok["refresh_token"]) if tok.get("refresh_token") else "",
            "token_expires_at": youtube_expiry(tok.get("expires_in")) if platform == "youtube" else expiry_from_seconds(tok.get("expires_in")),
            "last_sync_at": now_iso(),
            **extra_profile,
        }
        cid = await upsert_connected_account(st["workspace_id"], platform, external_id, fields)
        await audit({"workspace_id": st["workspace_id"], "user_id": st.get("user_id", ""), "name": p["name"]}, "channel.connected", "channel", cid, {"platform": platform})
        await notify(st["workspace_id"], "system", f"{p['name']} connected", f"{fields['display_name']} is connected.", return_to)
    except Exception:
        logger.exception("oauth callback failed for %s", platform)
        return _channels_redirect(request, "failed", return_to)
    return _channels_redirect(request, "connected", return_to)


async def _tiktok_channel_token(channel: dict) -> str:
    if channel.get("platform") != "tiktok":
        raise HTTPException(status_code=422, detail="This channel is not TikTok")
    if channel.get("is_sample"):
        raise HTTPException(status_code=422, detail="Sample TikTok channels stay inside Postry.")
    if channel.get("status") != "connected":
        raise HTTPException(status_code=409, detail="Reconnect TikTok in Channels before posting.")
    try:
        return await channel_bearer(channel)
    except PermissionError as exc:
        raise HTTPException(status_code=401, detail=str(exc) or "TikTok needs to be reconnected.") from exc


async def _tiktok_call(channel: dict, fn, *args):
    token = await _tiktok_channel_token(channel)
    try:
        return await run_in_threadpool(fn, token, *args)
    except PermissionError:
        if not channel.get("refresh_token"):
            raise HTTPException(status_code=401, detail="TikTok needs to be reconnected.")
        channel["token_expires_at"] = now_iso()
        token = await _tiktok_channel_token(channel)
        try:
            return await run_in_threadpool(fn, token, *args)
        except PermissionError as exc:
            raise HTTPException(status_code=401, detail=str(exc) or "TikTok needs to be reconnected.") from exc
        except ValueError as exc:
            raise HTTPException(status_code=502, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.get("/channels/{channel_id}/tiktok/creator-info")
async def tiktok_creator_info(channel_id: str, ctx: dict = Depends(get_ctx)):
    channel = await get_owned("channels", ctx, channel_id)
    return await _tiktok_call(channel, tiktok_api.query_creator_info)


@router.get("/posts/{post_id}/tiktok/status")
async def tiktok_post_status(post_id: str, ctx: dict = Depends(get_ctx)):
    post = await get_owned("posts", ctx, post_id)
    deliveries = list(post.get("deliveries") or [])
    changed = False
    for index, delivery in enumerate(deliveries):
        publish_id = delivery.get("publish_id") or ""
        if not publish_id:
            continue
        channel = await db.channels.find_one({"id": delivery.get("channel_id"), "workspace_id": ctx["workspace_id"]}, NO_ID)
        if not channel or channel.get("platform") != "tiktok" or channel.get("is_sample"):
            continue
        try:
            status = await _tiktok_call(channel, tiktok_api.fetch_publish_status, publish_id)
        except HTTPException:
            raise
        note = tiktok_api.status_note(status, draft=(post.get("tiktok_post_mode") == "inbox"))
        updated = {
            **delivery,
            "publish_id": publish_id,
            "tiktok_status": status.get("status") or "",
            "uploaded_bytes": status.get("uploaded_bytes") or 0,
            "note": note,
            "error": note if status.get("status") == "FAILED" else "",
        }
        if status.get("status") == "FAILED":
            updated["status"] = "failed"
        deliveries[index] = updated
        changed = True
    if changed:
        failed = any(d.get("status") == "failed" for d in deliveries)
        data = {"deliveries": deliveries, "updated_at": now_iso()}
        if failed and post.get("status") == "published":
            data["status"] = "failed"
        await db.posts.update_one({"id": post_id}, {"$set": data})
    return await get_owned("posts", ctx, post_id)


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
    if ch["platform"] == "x" and not ch.get("is_sample"):
        try:
            token = await x_bearer(ch)
            profile = await run_in_threadpool(user_me, token)
            status = "connected" if ch["status"] != "paused" else "paused"
            fields = {"status": status, "last_sync_at": now_iso(), "display_name": profile.get("name") or ch["display_name"],
                      "handle": f"@{profile['username']}", "avatar_url": profile.get("profile_image_url") or ""}
        except Exception:
            status = "needs_reconnect"
            fields = {"status": status, "last_sync_at": now_iso()}
        await db.channels.update_one({"id": channel_id}, {"$set": fields})
        return clean_channel({**ch, **fields})
    if ch["platform"] == "youtube" and not ch.get("is_sample"):
        try:
            token = await youtube_bearer(ch)
            profile = await run_in_threadpool(fetch_channel, token)
            status = "connected" if ch["status"] != "paused" else "paused"
            fields = {
                "status": status, "last_sync_at": now_iso(),
                "display_name": profile.get("display_name") or ch["display_name"],
                "handle": profile.get("handle") or ch.get("handle") or "",
                "avatar_url": profile.get("avatar_url") or "",
            }
        except Exception:
            status = "needs_reconnect"
            fields = {"status": status, "last_sync_at": now_iso()}
        await db.channels.update_one({"id": channel_id}, {"$set": fields})
        return clean_channel({**ch, **fields})
    if ch["platform"] not in ("bluesky", "x", "youtube") and not ch.get("is_sample") and ch.get("credentials"):
        try:
            token = await channel_bearer(ch)
            if ch["platform"] == "mastodon":
                profile = await run_in_threadpool(mastodon_profile, ch.get("instance") or "mastodon.social", token)
            else:
                profile = await run_in_threadpool(fetch_profile, ch["platform"], token)
            status = "connected" if ch["status"] != "paused" else "paused"
            fields = {
                "status": status,
                "last_sync_at": now_iso(),
                "display_name": profile.get("display_name") or ch["display_name"],
                "handle": profile.get("handle") or ch.get("handle") or "",
                "avatar_url": profile.get("avatar_url") or ch.get("avatar_url") or "",
            }
        except Exception:
            fields = {"status": "needs_reconnect", "last_sync_at": now_iso()}
        await db.channels.update_one({"id": channel_id}, {"$set": fields})
        return clean_channel({**ch, **fields})
    await db.channels.update_one({"id": channel_id}, {"$set": {"last_sync_at": now_iso()}})
    return clean_channel({**ch, "last_sync_at": now_iso()})


@router.delete("/channels/{channel_id}")
async def disconnect(channel_id: str, ctx: dict = Depends(editor_ctx)):
    ch = await get_owned("channels", ctx, channel_id)
    if ch.get("platform") == "youtube" and not ch.get("is_sample"):
        for field in ("refresh_token", "credentials"):
            blob = ch.get(field) or ""
            if not blob:
                continue
            try:
                await run_in_threadpool(revoke_token, decrypt(blob))
            except Exception:
                pass
    await db.channels.update_one({"id": channel_id, "workspace_id": ctx["workspace_id"]},
                                 {"$set": {"status": "disconnected", "credentials": "", "refresh_token": "", "disconnected_at": now_iso()}})
    await audit(ctx, "channel.disconnected", "channel", channel_id)
    return {"ok": True}


@router.post("/mentions/sync")
async def mentions_sync(ctx: dict = Depends(editor_ctx)):
    added = await sync_mentions(ctx, force=True)
    return {"added": added}


@router.get("/conversations")
async def conversations(q: str = "", channel_id: str = "", filter: str = "all", ctx: dict = Depends(get_ctx)):
    try:
        await sync_mentions(ctx)
    except Exception:
        pass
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
    text = body.text.strip()
    delivery = "sample"
    external_reply = ""
    if not conv.get("is_sample"):
        if not conv.get("external_id"):
            raise HTTPException(status_code=422, detail="This thread has no network post to reply to. Private messages are not available yet.")
        channel = await channel_for(ctx, conv.get("channel_id") or "")
        external_reply = await deliver_reply(ctx, channel, conv["external_id"], text, conv.get("cid") or "")
        delivery = "sent"
    msg = {"id": new_id(), "workspace_id": ctx["workspace_id"], "conversation_id": conv_id, "direction": "out",
           "text": text, "author": ctx["name"], "delivery": delivery, "external_id": external_reply, "created_at": now_iso()}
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
    try:
        await sync_mentions(ctx)
    except Exception:
        pass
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
    text = body.text.strip()
    if not text:
        raise HTTPException(status_code=422, detail="Reply is empty")
    external_reply = ""
    if not c.get("is_sample"):
        if not c.get("external_id"):
            raise HTTPException(status_code=422, detail="This comment has no network post to reply to.")
        channel = await channel_for(ctx, c.get("channel_id") or "")
        external_reply = await deliver_reply(ctx, channel, c["external_id"], text, c.get("cid") or "")
    r = {"id": new_id(), "text": text, "author": ctx["name"], "external_id": external_reply, "created_at": now_iso()}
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
