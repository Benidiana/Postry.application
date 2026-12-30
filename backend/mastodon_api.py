"""Mastodon OAuth with per-instance app registration, publishing, and mentions."""
from __future__ import annotations

import hashlib
import html
import re
import time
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
    media_id = str(response.json()["id"])
    if response.status_code == 202:
        for _ in range(15):
            time.sleep(2)
            check = requests.get(
                f"{instance_base(instance)}/api/v1/media/{media_id}",
                headers={"Authorization": f"Bearer {token}"},
                timeout=20,
            )
            if check.status_code == 200 and (check.json() or {}).get("url"):
                break
        else:
            raise TimeoutError("Mastodon is still processing the media. Try again shortly.")
    return media_id


def publish(instance: str, token: str, text: str, media: list[dict] | None = None, reply_to: str = "") -> str:
    media_ids = [
        upload_media(instance, token, item["data"], item.get("filename") or "upload", item.get("content_type") or "")
        for item in (media or [])
    ]
    idem = hashlib.sha256(f"{text}|{','.join(media_ids)}|{reply_to}".encode()).hexdigest()
    response = requests.post(
        f"{instance_base(instance)}/api/v1/statuses",
        headers={"Authorization": f"Bearer {token}", "Idempotency-Key": idem},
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


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _raise_masto(response: requests.Response, fallback: str) -> None:
    if response.status_code in (401, 403):
        raise PermissionError("Mastodon rejected the access token. Reconnect the channel.")
    if response.status_code == 429:
        raise TimeoutError("Mastodon rate limit. Try again shortly.")
    if response.status_code >= 400:
        raise ValueError(fallback)


def _status_media(status: dict) -> list[dict]:
    out = []
    for item in status.get("media_attachments") or []:
        kind = "video" if (item.get("type") or "") in ("video", "gifv") else "image"
        url = (item.get("url") or item.get("preview_url") or "").strip()
        poster = (item.get("preview_url") or "").strip()
        if url:
            out.append({"kind": kind, "url": url, "poster": poster})
    return out


def normalize_status(status: dict, source: str, instance: str = "") -> dict | None:
    status_id = str(status.get("id") or "").strip()
    text = _plain(status.get("content") or status.get("spoiler_text") or "")
    if not status_id or not text:
        return None
    account = status.get("account") or {}
    acct = account.get("acct") or account.get("username") or ""
    host = ""
    try:
        host = normalize_instance(instance) if instance else ""
    except ValueError:
        host = ""
    handle = acct if "@" in str(acct) else (f"@{acct}@{host}" if acct and host else (f"@{acct}" if acct else ""))
    likes = int(status.get("favourites_count") or 0)
    reposts = int(status.get("reblogs_count") or 0)
    replies = int(status.get("replies_count") or 0)
    followers = int(account.get("followers_count") or 0)
    views = max(likes * 25 + reposts * 50 + replies * 10, likes, reposts)
    return {
        "external_id": status_id,
        "cid": status_id,
        "platform": "mastodon",
        "author_name": account.get("display_name") or acct or "Mastodon account",
        "author_handle": handle,
        "followers": followers,
        "text": text,
        "url": status.get("url") or status.get("uri") or "",
        "views": views,
        "likes": likes,
        "reposts": reposts,
        "replies": replies,
        "format": "story",
        "posted_at": status.get("created_at") or "",
        "media": _status_media(status),
        "source": source,
    }


def _paged_statuses(instance: str, token: str, path: str, source: str, pages: int = 2, params: dict | None = None) -> list[dict]:
    out: list[dict] = []
    max_id = ""
    for _ in range(max(1, pages)):
        query = dict(params or {})
        query.setdefault("limit", 40)
        if max_id:
            query["max_id"] = max_id
        response = requests.get(
            f"{instance_base(instance)}{path}",
            headers=_auth(token),
            params=query,
            timeout=25,
        )
        _raise_masto(response, "Mastodon timeline could not be loaded")
        rows = response.json() or []
        if not isinstance(rows, list) or not rows:
            break
        for status in rows:
            normalized = normalize_status(status, source, instance)
            if normalized:
                out.append(normalized)
        max_id = str(rows[-1].get("id") or "")
        if not max_id:
            break
    return out


def list_home(instance: str, token: str, pages: int = 2) -> list[dict]:
    return _paged_statuses(instance, token, "/api/v1/timelines/home", "mastodon_following", pages)


def list_public(instance: str, token: str, pages: int = 1) -> list[dict]:
    return _paged_statuses(instance, token, "/api/v1/timelines/public", "mastodon_trending", pages, {"local": "false"})


def search_statuses(instance: str, token: str, query: str, pages: int = 1) -> list[dict]:
    q = (query or "").strip()
    if not q:
        raise ValueError("Add a Mastodon search query.")
    response = requests.get(
        f"{instance_base(instance)}/api/v2/search",
        headers=_auth(token),
        params={"q": q, "type": "statuses", "limit": 40, "resolve": "true"},
        timeout=25,
    )
    _raise_masto(response, "Mastodon search failed")
    out = []
    for status in (response.json() or {}).get("statuses") or []:
        normalized = normalize_status(status, "mastodon_search", instance)
        if normalized:
            out.append(normalized)
    return out


def lookup_account(instance: str, token: str, acct: str) -> dict:
    handle = (acct or "").strip().lstrip("@")
    if not handle:
        raise ValueError("Add a Mastodon @handle.")
    response = requests.get(
        f"{instance_base(instance)}/api/v1/accounts/lookup",
        headers=_auth(token),
        params={"acct": handle},
        timeout=20,
    )
    if response.status_code == 404:
        raise ValueError(f"No Mastodon account found for @{handle}")
    _raise_masto(response, "Mastodon account lookup failed")
    data = response.json() or {}
    if not data.get("id"):
        raise ValueError(f"No Mastodon account found for @{handle}")
    return data


def list_account_statuses(instance: str, token: str, account_id: str, pages: int = 2) -> list[dict]:
    return _paged_statuses(
        instance,
        token,
        f"/api/v1/accounts/{account_id}/statuses",
        "mastodon_author",
        pages,
        {"exclude_replies": "true", "exclude_reblogs": "true"},
    )


def discover_publisher(instance: str, token: str, publisher: str, pages: int = 2) -> tuple[list[dict], dict]:
    account = lookup_account(instance, token, publisher)
    posts = list_account_statuses(instance, token, str(account["id"]), pages=pages)
    acct = account.get("acct") or publisher
    return posts, {
        "id": str(account.get("id") or ""),
        "name": account.get("display_name") or acct,
        "username": acct,
        "handle": f"@{acct}" if acct and not str(acct).startswith("@") else acct,
        "followers": int(account.get("followers_count") or 0),
    }


def list_trending(instance: str, token: str, pages: int = 1) -> list[dict]:
    posts: list[dict] = []
    try:
        posts.extend(list_home(instance, token, pages=max(1, pages)))
    except Exception:
        pass
    try:
        posts.extend(list_public(instance, token, pages=1))
    except Exception:
        pass
    try:
        response = requests.get(
            f"{instance_base(instance)}/api/v1/trends/statuses",
            headers=_auth(token),
            params={"limit": 20},
            timeout=20,
        )
        if response.status_code == 200:
            for status in response.json() or []:
                normalized = normalize_status(status, "mastodon_trending", instance)
                if normalized:
                    posts.append(normalized)
    except Exception:
        pass
    seen, out = set(), []
    for post in posts:
        eid = post.get("external_id")
        if not eid or eid in seen:
            continue
        seen.add(eid)
        out.append({**post, "source": "mastodon_trending"})
    return out


def favourite_status(instance: str, token: str, status_id: str) -> None:
    response = requests.post(
        f"{instance_base(instance)}/api/v1/statuses/{status_id}/favourite",
        headers=_auth(token),
        timeout=20,
    )
    _raise_masto(response, "Mastodon rejected the favourite")


def unfavourite_status(instance: str, token: str, status_id: str) -> None:
    response = requests.post(
        f"{instance_base(instance)}/api/v1/statuses/{status_id}/unfavourite",
        headers=_auth(token),
        timeout=20,
    )
    _raise_masto(response, "Mastodon rejected the unfavourite")
