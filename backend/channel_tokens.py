"""Decrypt and refresh stored channel tokens."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from starlette.concurrency import run_in_threadpool

import facebook_api
import instagram_api
import linkedin_api
import threads_api
import tiktok_api
from core import db, decrypt, encrypt
from oauth_connect import expiry_from_seconds

REFRESH_SOON = {
    "instagram": timedelta(days=7),
    "threads": timedelta(days=7),
    "facebook": timedelta(days=7),
}


def _parse(stamp: str) -> datetime | None:
    if not stamp:
        return None
    try:
        seen = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
    except ValueError:
        return None
    if seen.tzinfo is None:
        seen = seen.replace(tzinfo=timezone.utc)
    return seen


def needs_refresh(channel: dict) -> bool:
    expires = _parse(channel.get("token_expires_at") or "")
    if not expires:
        return False
    platform = channel.get("platform") or ""
    window = REFRESH_SOON.get(platform, timedelta(0))
    return expires <= datetime.now(timezone.utc) + window


def _refresh(platform: str, channel: dict, access: str) -> dict:
    if platform == "linkedin":
        refresh = channel.get("refresh_token") or ""
        if not refresh:
            raise PermissionError("LinkedIn needs to be reconnected.")
        return linkedin_api.refresh_token(decrypt(refresh))
    if platform == "tiktok":
        refresh = channel.get("refresh_token") or ""
        if not refresh:
            raise PermissionError("TikTok needs to be reconnected.")
        return tiktok_api.refresh_token(decrypt(refresh))
    if platform == "instagram":
        return instagram_api.refresh_token(access)
    if platform == "threads":
        return threads_api.refresh_token(access)
    if platform == "facebook":
        return facebook_api.refresh_token(access, channel.get("external_id") or "")
    raise PermissionError("This account needs to be reconnected.")


async def bearer(channel: dict) -> str:
    if not channel.get("credentials"):
        raise PermissionError("Access token is missing")
    access = decrypt(channel["credentials"])
    platform = channel.get("platform") or ""
    if platform in ("bluesky", "mastodon", "x", "youtube") or not needs_refresh(channel):
        return access
    try:
        fresh = await run_in_threadpool(_refresh, platform, channel, access)
    except PermissionError:
        raise
    except Exception as exc:
        raise PermissionError(str(exc) or "This account needs to be reconnected.") from exc
    stored = {
        "credentials": encrypt(fresh["access_token"]),
        "token_expires_at": expiry_from_seconds(fresh.get("expires_in")),
    }
    if fresh.get("refresh_token"):
        stored["refresh_token"] = encrypt(fresh["refresh_token"])
    await db.channels.update_one({"id": channel["id"]}, {"$set": stored})
    channel["token_expires_at"] = stored["token_expires_at"]
    if stored.get("refresh_token"):
        channel["refresh_token"] = stored["refresh_token"]
    channel["credentials"] = stored["credentials"]
    return fresh["access_token"]
