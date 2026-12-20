"""Mastodon OAuth with per-instance app registration, publishing, and mentions."""
from __future__ import annotations

import html
import re
from typing import Any
from urllib.parse import urlencode, urlparse

import requests

from core import db, decrypt, encrypt, now_iso

SCOPES = "read write"
TAG_RE = re.compile(r"<[^>]+>")
HOST_RE = re.compile(r"^[a-z0-9.-]+\.[a-z]{2,}$", re.I)


def normalize_instance(value: str) -> str:
    raw = (value or "mastodon.social").strip().lower()
    if "://" not in raw:
        raw = f"https://{raw}"
    parsed = urlparse(raw)
    host = (parsed.hostname or "").strip(".")
    if not host or not HOST_RE.match(host):
        raise ValueError("Enter a Mastodon instance such as mastodon.social.")
    return host


def instance_base(instance: str) -> str:
    return f"https://{normalize_instance(instance)}"


def authorize_url(instance: str, client_id: str, redirect_uri: str, state: str) -> str:
    params = {
        "response_type": "code",
        "client_id": client_id,
        "redirect_uri": redirect_uri,
        "scope": SCOPES,
        "state": state,
    }
    return f"{instance_base(instance)}/oauth/authorize?{urlencode(params)}"


def register_app(instance: str, redirect_uri: str, website: str) -> dict[str, str]:
    response = requests.post(
        f"{instance_base(instance)}/api/v1/apps",
        json={
            "client_name": "Postry",
            "redirect_uris": redirect_uri,
            "scopes": SCOPES,
            "website": website or "https://postry.app",
        },
        timeout=25,
    )
    if response.status_code not in (200, 201):
        raise ValueError(f"Could not register Postry on {normalize_instance(instance)}.")
    body = response.json()
    if not body.get("client_id") or not body.get("client_secret"):
        raise ValueError("The Mastodon instance did not return app credentials.")
    return {"client_id": body["client_id"], "client_secret": body["client_secret"]}


async def app_for_instance(instance: str, redirect_uri: str, website: str) -> dict[str, str]:
    host = normalize_instance(instance)
    cached = await db.mastodon_apps.find_one({"instance": host, "redirect_uri": redirect_uri}, {"_id": 0})
    if cached and cached.get("client_id") and cached.get("client_secret"):
        return {"client_id": cached["client_id"], "client_secret": decrypt(cached["client_secret"]), "instance": host}
    registered = register_app(host, redirect_uri, website)
    await db.mastodon_apps.update_one(
        {"instance": host, "redirect_uri": redirect_uri},
        {"$set": {
            "instance": host,
            "redirect_uri": redirect_uri,
            "client_id": registered["client_id"],
            "client_secret": encrypt(registered["client_secret"]),
            "updated_at": now_iso(),
        }},
        upsert=True,
    )
    return {**registered, "instance": host}


def exchange_code(instance: str, client_id: str, client_secret: str, code: str, redirect_uri: str) -> dict[str, Any]:
    response = requests.post(
        f"{instance_base(instance)}/oauth/token",
        data={
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": redirect_uri,
            "client_id": client_id,
            "client_secret": client_secret,
            "scope": SCOPES,
        },
        timeout=25,
    )
    if response.status_code != 200 or not response.json().get("access_token"):
        raise ValueError("Mastodon token exchange failed")
    return response.json()


def fetch_profile(instance: str, token: str) -> dict[str, str]:
    response = requests.get(
        f"{instance_base(instance)}/api/v1/accounts/verify_credentials",
        headers={"Authorization": f"Bearer {token}"},
        timeout=20,
    )
    if response.status_code != 200:
        raise ValueError("Mastodon credential check failed")
    data = response.json()
    acct = data.get("acct") or data.get("username") or ""
    host = normalize_instance(instance)
    handle = acct if "@" in acct else f"@{acct}@{host}" if acct else ""
    return {
        "display_name": data.get("display_name") or data.get("username") or "Mastodon account",
        "handle": handle,
        "external_id": str(data.get("id") or handle),
        "avatar_url": data.get("avatar") or "",
        "instance": host,
        "profile_url": data.get("url") or "",
    }


def status_payload(text: str, media_ids: list[str] | None = None, reply_to: str = "") -> dict[str, Any]:
    payload: dict[str, Any] = {"status": text, "visibility": "public"}
    if media_ids:
        payload["media_ids"] = media_ids
    if reply_to:
        payload["in_reply_to_id"] = reply_to
    return payload


def upload_media(instance: str, token: str, data: bytes, filename: str, content_type: str) -> str:
    response = requests.post(
        f"{instance_base(instance)}/api/v2/media",
        headers={"Authorization": f"Bearer {token}"},
        files={"file": (filename or "upload", data, content_type or "application/octet-stream")},
        timeout=60,
    )
    if response.status_code not in (200, 202) or not response.json().get("id"):
        raise ValueError("Mastodon rejected the media upload")
    return str(response.json()["id"])


def publish(instance: str, token: str, text: str, media: list[dict] | None = None, reply_to: str = "") -> str:
    media_ids = [
        upload_media(instance, token, item["data"], item.get("filename") or "upload", item.get("content_type") or "")
        for item in (media or [])
    ]
    response = requests.post(
        f"{instance_base(instance)}/api/v1/statuses",
        headers={"Authorization": f"Bearer {token}"},
        json=status_payload(text, media_ids, reply_to),
        timeout=30,
    )
    if response.status_code not in (200, 201):
        raise ValueError("Mastodon rejected the post")
    body = response.json()
    return body.get("url") or body.get("uri") or str(body.get("id") or "")


def _plain(value: str) -> str:
    text = TAG_RE.sub(" ", value or "")
    return html.unescape(" ".join(text.split())).strip()


def list_mentions(instance: str, token: str) -> list[dict[str, str]]:
    response = requests.get(
        f"{instance_base(instance)}/api/v1/notifications",
        headers={"Authorization": f"Bearer {token}"},
        params=[("types[]", "mention"), ("limit", "30")],
        timeout=25,
    )
    if response.status_code != 200:
        raise ValueError("Mastodon mentions could not be loaded")
    items = []
    for note in response.json() or []:
        status = note.get("status") or {}
        account = status.get("account") or note.get("account") or {}
        status_id = str(status.get("id") or "")
        text = _plain(status.get("content") or "")
        if not status_id or not text:
            continue
        acct = account.get("acct") or account.get("username") or ""
        items.append({
            "external_id": status_id,
            "cid": status_id,
            "kind": "mention",
            "author_name": account.get("display_name") or acct or "Someone",
            "author_handle": f"@{acct}" if acct and not str(acct).startswith("@") else acct,
            "text": text,
            "created_at": status.get("created_at") or note.get("created_at") or "",
        })
    return items


def reply_status(instance: str, token: str, status_id: str, text: str) -> str:
    return publish(instance, token, text, [], reply_to=status_id)
