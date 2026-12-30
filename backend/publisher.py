import asyncio
import logging
from datetime import datetime, timedelta, timezone

import requests
from starlette.concurrency import run_in_threadpool

import facebook_api
import instagram_api
import linkedin_api
import mastodon_api
import threads_api
import tiktok_api
from channel_tokens import bearer as channel_bearer
from core import db, decrypt, encrypt, notify, now_iso
from media_links import public_origin, signed_media_url
from platforms import PUBLISHING
from routes.content import get_object
from x_api import expiry_iso, post_tweet, refresh_token, upload_media
from youtube_api import TEXT_POST_NOTE, expiry_from_seconds, needs_refresh, refresh_access_token
from youtube_api import upload_video, video_tags, video_title, watch_url

log = logging.getLogger("publisher")
MAX_ATTEMPTS = 3
BSKY = "https://bsky.social/xrpc"
X_IMAGE_LIMIT = 5 * 1024 * 1024
X_GIF_LIMIT = 15 * 1024 * 1024


def normalize_bluesky_handle(value: str) -> str:
    raw = (value or "").strip()
    if not raw:
        return ""
    lower = raw.lower()
    if "bsky.app/profile/" in lower:
        raw = raw.rstrip("/").split("/")[-1]
    raw = raw.lstrip("@").strip()
    if raw.startswith("http://") or raw.startswith("https://"):
        raw = raw.rstrip("/").split("/")[-1]
    if "@" in raw and " " not in raw and not raw.endswith(".social"):
        # Email login identifiers are valid for createSession.
        return raw
    if "." not in raw:
        raw = f"{raw}.bsky.social"
    return raw


def normalize_bluesky_app_password(value: str) -> str:
    # App passwords are four groups; users often paste spaces instead of dashes.
    raw = (value or "").strip().replace(" ", "")
    if raw and "-" not in raw and len(raw) == 16 and raw.isalnum():
        raw = "-".join(raw[i:i + 4] for i in range(0, 16, 4))
    return raw


def bluesky_session(handle: str, app_password: str) -> dict:
    identifier = normalize_bluesky_handle(handle)
    password = normalize_bluesky_app_password(app_password)
    if not identifier or not password:
        raise ValueError("Add your Bluesky handle and an app password.")
    r = requests.post(
        f"{BSKY}/com.atproto.server.createSession",
        json={"identifier": identifier, "password": password},
        timeout=30,
    )
    try:
        body = r.json()
    except Exception:
        body = {}
    if r.status_code != 200:
        err = body.get("error") or ""
        msg = body.get("message") or "Bluesky rejected the credentials"
        if err in ("AuthenticationRequired", "InvalidPassword", "AccountTakedown") or "Invalid identifier" in msg:
            raise ValueError(
                "Bluesky rejected those credentials. Use your handle (name.bsky.social) or email, "
                "and an app password from Settings → Privacy and security → App passwords — not your account password."
            )
        if err == "AuthFactorTokenRequired":
            raise ValueError("This Bluesky login needs a one-time code. Create an app password instead and use that here.")
        raise ValueError(f"Bluesky: {msg}")
    if not body.get("did") or not body.get("accessJwt"):
        raise ValueError("Bluesky signed in but did not return a session.")
    body["handle"] = body.get("handle") or identifier
    return body


def bluesky_post(handle: str, app_password: str, text: str, media: list[dict] | None = None) -> str:
    s = bluesky_session(handle, app_password)
    record = {"$type": "app.bsky.feed.post", "text": text, "createdAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")}
    items = media or []
    if items:
        images = []
        for item in items[:4]:
            if item.get("kind") == "video" or not item.get("data"):
                raise ValueError("Bluesky media must be an uploaded image; video/external media is not supported yet.")
            up = requests.post(f"{BSKY}/com.atproto.repo.uploadBlob", timeout=60,
                               headers={"Authorization": f"Bearer {s['accessJwt']}",
                                        "Content-Type": item.get("content_type") or "image/jpeg"},
                               data=item["data"])
            if up.status_code != 200 or not (up.json() or {}).get("blob"):
                raise ValueError("Bluesky rejected the image upload")
            images.append({"alt": text[:300], "image": up.json()["blob"]})
        record["embed"] = {"$type": "app.bsky.embed.images", "images": images}
    r = requests.post(f"{BSKY}/com.atproto.repo.createRecord", timeout=30,
                      headers={"Authorization": f"Bearer {s['accessJwt']}"},
                      json={"repo": s["did"], "collection": "app.bsky.feed.post", "record": record})
    try:
        body = r.json()
    except Exception:
        body = {}
    if r.status_code != 200:
        raise ValueError(body.get("message") or "Bluesky rejected the post")
    return body["uri"]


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


async def youtube_bearer(channel: dict) -> str:
    """Return a usable YouTube access token, refreshing it when expired or near expiry."""
    expires = channel.get("token_expires_at") or ""
    if channel.get("refresh_token") and needs_refresh(expires):
        try:
            fresh = await run_in_threadpool(refresh_access_token, decrypt(channel["refresh_token"]))
        except Exception as exc:
            raise PermissionError(str(exc) or "YouTube needs to be reconnected.") from exc
        stored = {"credentials": encrypt(fresh["access_token"]), "token_expires_at": expiry_from_seconds(fresh.get("expires_in"))}
        if fresh.get("refresh_token"):
            stored["refresh_token"] = encrypt(fresh["refresh_token"])
        await db.channels.update_one({"id": channel["id"]}, {"$set": stored})
        channel["token_expires_at"] = stored["token_expires_at"]
        channel["credentials"] = stored["credentials"]
        return fresh["access_token"]
    if not channel.get("credentials"):
        raise PermissionError("YouTube access token is missing")
    return decrypt(channel["credentials"])


async def youtube_video_bytes(post: dict) -> tuple[bytes, str]:
    ids = post.get("media_ids") or []
    if not ids:
        raise ValueError(TEXT_POST_NOTE)
    docs = await db.media.find({"id": {"$in": ids}, "workspace_id": post["workspace_id"], "is_deleted": False}, {"_id": 0}).to_list(20)
    by_id = {m["id"]: m for m in docs}
    ordered = [by_id[i] for i in ids if i in by_id]
    videos = [m for m in ordered if m.get("kind") == "video" or (m.get("content_type") or "").startswith("video/")]
    if not videos:
        raise ValueError(TEXT_POST_NOTE)
    media = videos[0]
    if not media.get("storage_path"):
        raise ValueError(f"{media.get('filename') or 'Video'} has no stored file.")
    data, stored_type = await get_object(media["storage_path"])
    ctype = media.get("content_type") or stored_type or "video/mp4"
    return data, ctype


async def x_media_ids(token: str, post: dict) -> list[str]:
    ids = post.get("media_ids") or []
    if not ids:
        return []
    docs = await db.media.find({"id": {"$in": ids}, "workspace_id": post["workspace_id"], "is_deleted": False}, {"_id": 0}).to_list(20)
    by_id = {m["id"]: m for m in docs}
    ordered = [by_id[i] for i in ids if i in by_id]
    if not ordered:
        raise ValueError("The attachments could not be found.")
    images = [m for m in ordered if m.get("kind") != "video" and (m.get("content_type") or "").lower() != "image/gif"]
    gifs = [m for m in ordered if (m.get("content_type") or "").lower() == "image/gif"]
    videos = [m for m in ordered if m.get("kind") == "video" or (m.get("content_type") or "").startswith("video/")]
    if videos and (images or gifs):
        raise ValueError("X accepts either photos or one video, not both.")
    if gifs and (images or videos or len(gifs) > 1):
        raise ValueError("X accepts one GIF on its own.")
    if len(images) > 4:
        raise ValueError("X accepts up to four images on a post.")
    if len(videos) > 1:
        raise ValueError("X accepts one video on a post.")

    uploaded = []
    for media in ordered:
        ctype = media.get("content_type") or "application/octet-stream"
        if not media.get("storage_path"):
            raise ValueError(f"{media.get('filename') or 'Attachment'} has no stored file.")
        data, stored_type = await get_object(media["storage_path"])
        ctype = media.get("content_type") or stored_type or ctype
        size = len(data)
        if ctype.lower() == "image/gif" and size > X_GIF_LIMIT:
            raise ValueError("X GIF attachments must be 15 MB or smaller.")
        if ctype.startswith("image/") and ctype.lower() != "image/gif" and size > X_IMAGE_LIMIT:
            raise ValueError("X image attachments must be 5 MB or smaller.")
        uploaded.append(await run_in_threadpool(upload_media, token, data, ctype, media.get("kind") or ""))
    return uploaded


async def load_post_media(post: dict, *, with_urls: bool = False) -> list[dict]:
    ids = post.get("media_ids") or []
    if not ids:
        return []
    docs = await db.media.find({"id": {"$in": ids}, "workspace_id": post["workspace_id"], "is_deleted": False}, {"_id": 0}).to_list(20)
    by_id = {m["id"]: m for m in docs}
    ordered = [by_id[i] for i in ids if i in by_id]
    loaded = []
    origin = public_origin()
    for media in ordered:
        if media.get("external_url") and not media.get("storage_path"):
            item = {
                "id": media["id"],
                "kind": media.get("kind") or "image",
                "content_type": media.get("content_type") or "",
                "filename": media.get("filename") or "upload",
                "data": b"",
                "url": media["external_url"],
                "duration": media.get("duration"),
            }
            loaded.append(item)
            continue
        if not media.get("storage_path"):
            raise ValueError(f"{media.get('filename') or 'Attachment'} has no stored file.")
        data, stored_type = await get_object(media["storage_path"])
        item = {
            "id": media["id"],
            "kind": media.get("kind") or ("video" if (media.get("content_type") or "").startswith("video/") else "image"),
            "content_type": media.get("content_type") or stored_type or "application/octet-stream",
            "filename": media.get("filename") or "upload",
            "data": data,
            "url": "",
            "duration": media.get("duration"),
        }
        if with_urls:
            item["url"] = signed_media_url(media["id"], origin)
        loaded.append(item)
    return loaded


async def _publish_live(post: dict, channel: dict, text: str) -> str:
    platform = channel["platform"]
    token = await channel_bearer(channel)
    media = await load_post_media(post, with_urls=platform in ("instagram", "threads"))
    if platform == "linkedin":
        return await run_in_threadpool(linkedin_api.publish, token, channel.get("external_id") or "", text, media)
    if platform == "instagram":
        return await run_in_threadpool(instagram_api.publish, token, channel.get("external_id") or "", text, media)
    if platform == "facebook":
        return await run_in_threadpool(facebook_api.publish, token, channel.get("external_id") or "", text, media)
    if platform == "threads":
        return await run_in_threadpool(threads_api.publish, token, channel.get("external_id") or "", text, media)
    if platform == "tiktok":
        return await run_in_threadpool(tiktok_api.publish, token, text, media, post=post)
    if platform == "mastodon":
        instance = channel.get("instance") or "mastodon.social"
        return await run_in_threadpool(mastodon_api.publish, instance, token, text, media)
    raise ValueError(f"Publishing to {platform} is not enabled yet in Postry.")


async def deliver(post: dict, channel: dict) -> dict:
    text = (post.get("platform_captions") or {}).get(channel["platform"]) or post["caption"]
    if channel.get("is_sample"):
        return {"status": "published", "error": "", "external_id": "", "note": "Sample channel: not sent to any platform"}
    if channel["status"] != "connected":
        return {"status": "failed", "error": "Channel is not connected. Reconnect it in Channels."}
    if channel["platform"] == "bluesky":
        try:
            media = await load_post_media(post)
            uri = await run_in_threadpool(bluesky_post, channel["handle"], decrypt(channel["credentials"]), text, media)
            return {"status": "published", "error": "", "external_id": uri}
        except Exception as exc:
            return {"status": "retry", "error": str(exc)[:300]}
    if channel["platform"] == "x":
        try:
            token = await x_bearer(channel)

            async def send(active_token: str) -> str:
                media_ids = await x_media_ids(active_token, post)
                return await run_in_threadpool(post_tweet, active_token, text, media_ids)

            try:
                tweet_id = await send(token)
            except PermissionError:
                if not channel.get("refresh_token"):
                    raise
                channel["token_expires_at"] = now_iso()
                token = await x_bearer(channel)
                tweet_id = await send(token)
            return {"status": "published", "error": "", "external_id": tweet_id}
        except PermissionError as exc:
            await db.channels.update_one({"id": channel["id"]}, {"$set": {"status": "needs_reconnect"}})
            return {"status": "failed", "error": str(exc)[:300] or "X needs to be reconnected."}
        except TimeoutError as exc:
            return {"status": "retry", "error": str(exc)[:300]}
        except ValueError as exc:
            return {"status": "failed", "error": str(exc)[:300]}
        except Exception as exc:
            return {"status": "retry", "error": str(exc)[:300]}
    if channel["platform"] == "youtube":
        try:
            token = await youtube_bearer(channel)

            async def send(active_token: str) -> str:
                data, ctype = await youtube_video_bytes(post)
                tags = post.get("youtube_tags") if isinstance(post.get("youtube_tags"), list) else None
                return await run_in_threadpool(
                    upload_video,
                    active_token,
                    data,
                    ctype,
                    video_title(text),
                    text,
                    video_tags(text, tags),
                    post.get("youtube_privacy") or "public",
                )

            try:
                video_id = await send(token)
            except PermissionError:
                if not channel.get("refresh_token"):
                    raise
                channel["token_expires_at"] = now_iso()
                token = await youtube_bearer(channel)
                video_id = await send(token)
            url = watch_url(video_id)
            return {"status": "published", "error": "", "external_id": video_id, "note": url}
        except PermissionError as exc:
            await db.channels.update_one({"id": channel["id"]}, {"$set": {"status": "needs_reconnect"}})
            return {"status": "failed", "error": str(exc)[:300] or "YouTube needs to be reconnected."}
        except TimeoutError as exc:
            return {"status": "retry", "error": str(exc)[:300]}
        except ValueError as exc:
            return {"status": "failed", "error": str(exc)[:300]}
        except Exception as exc:
            return {"status": "retry", "error": str(exc)[:300]}
    if channel["platform"] == "tiktok":
        try:
            token = await channel_bearer(channel)
            media = await load_post_media(post, with_urls=False)
            if media and not any(m.get("kind") == "video" for m in media):
                media = await load_post_media(post, with_urls=True)
            result = await run_in_threadpool(tiktok_api.publish, token, text, media, post=post)
            if isinstance(result, dict):
                publish_id = str(result.get("publish_id") or "")
                note = str(result.get("note") or "")
                tiktok_status = str(result.get("status") or "")
                if tiktok_status == "FAILED":
                    return {"status": "failed", "error": note or result.get("fail_reason") or "TikTok could not finish this post.",
                            "external_id": publish_id, "publish_id": publish_id, "tiktok_status": tiktok_status, "note": note}
                return {"status": "published", "error": "", "external_id": publish_id, "publish_id": publish_id,
                        "tiktok_status": tiktok_status, "note": note,
                        "uploaded_bytes": result.get("uploaded_bytes") or 0}
            return {"status": "published", "error": "", "external_id": str(result or "")}
        except PermissionError as exc:
            await db.channels.update_one({"id": channel["id"]}, {"$set": {"status": "needs_reconnect"}})
            return {"status": "failed", "error": str(exc)[:300] or "TikTok needs to be reconnected."}
        except TimeoutError as exc:
            return {"status": "retry", "error": str(exc)[:300]}
        except ValueError as exc:
            return {"status": "failed", "error": str(exc)[:300]}
        except Exception as exc:
            return {"status": "retry", "error": str(exc)[:300]}
    if channel["platform"] in PUBLISHING and channel["platform"] not in ("x", "bluesky", "youtube", "tiktok"):
        try:
            url = await _publish_live(post, channel, text)
            return {"status": "published", "error": "", "external_id": url}
        except PermissionError as exc:
            await db.channels.update_one({"id": channel["id"]}, {"$set": {"status": "needs_reconnect"}})
            return {"status": "failed", "error": str(exc)[:300] or "This account needs to be reconnected."}
        except TimeoutError as exc:
            return {"status": "retry", "error": str(exc)[:300]}
        except ValueError as exc:
            return {"status": "failed", "error": str(exc)[:300]}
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
