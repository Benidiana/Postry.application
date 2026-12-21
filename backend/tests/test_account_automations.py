"""Ready-made automations wait for a channel, then draft for approval."""
import os
from datetime import datetime, timezone

os.environ["POSTRY_DEV_AUTH"] = "1"
os.environ.pop("MONGO_URL", None)
os.environ.pop("CLERK_SECRET_KEY", None)
os.environ.pop("CLERK_PUBLISHABLE_KEY", None)
os.environ.pop("GROK_API_KEY", None)
os.environ.setdefault("DB_NAME", "postry_automations_test")

from starlette.testclient import TestClient  # noqa: E402

import grok_client  # noqa: E402
from account_automations import shift_out_of_quiet  # noqa: E402
from account_registry import upsert_connected_account  # noqa: E402
from server import app  # noqa: E402

client = TestClient(app)
OWNER = {"Authorization": "Bearer dev", "X-Dev-Role": "owner"}
VIEWER = {"Authorization": "Bearer dev", "X-Dev-Role": "viewer"}


def test_quiet_shift_moves_to_the_end_of_quiet_hours():
    local = datetime(2026, 12, 20, 23, 15, tzinfo=timezone.utc)
    moved = shift_out_of_quiet(local, "22:00", "07:00")
    assert moved.hour == 7
    assert moved.day == 21


def test_automations_list_and_wait_for_a_connected_channel(monkeypatch):
    listed = client.get("/api/accounts/automations", headers=OWNER)
    assert listed.status_code == 200, listed.text
    body = listed.json()
    assert [item["key"] for item in body["automations"]] == [
        "weekly_drafts", "mention_replies", "quiet_hold", "cap_watch", "fresh_version",
    ]
    assert all(item["connected"] is False for item in body["automations"])
    denied = client.post("/api/accounts/automations/weekly_drafts/connect", headers=VIEWER)
    assert denied.status_code == 403

    connected = client.post("/api/accounts/automations/weekly_drafts/connect", headers=OWNER)
    assert connected.status_code == 200, connected.text
    weekly = next(item for item in connected.json()["automations"] if item["key"] == "weekly_drafts")
    assert weekly["connected"] is True
    assert weekly["status"] == "waiting"
    assert "TikTok" in weekly["waiting_for"]
    assert weekly["note"] == "Waiting"

    async def fake_complete(system, user):
        return "A short draft for the connected account."

    monkeypatch.setattr(grok_client, "complete", fake_complete)
    monkeypatch.setenv("GROK_API_KEY", "test-key")

    _run(upsert_connected_account(
        _workspace(),
        "tiktok",
        "tiktok-1",
        {"display_name": "Studio TikTok", "handle": "@studio", "status": "connected", "is_sample": False},
    ))
    ran = client.post("/api/accounts/automations/run", headers=OWNER)
    assert ran.status_code == 200, ran.text
    weekly = next(item for item in ran.json()["automations"] if item["key"] == "weekly_drafts")
    assert weekly["status"] == "active"
    assert "TikTok" not in weekly["waiting_for"]
    drafts = [post for post in ran.json()["pending_posts"] if post.get("automation") == "weekly_drafts"]
    assert drafts
    assert drafts[0]["caption"] == "A short draft for the connected account."

    skipped = client.post(f"/api/ai/weekly/{drafts[0]['id']}/skip", headers=OWNER)
    assert skipped.status_code == 409, skipped.text
    still_pending = client.get("/api/accounts/automations", headers=OWNER).json()["pending_posts"]
    assert any(post["id"] == drafts[0]["id"] for post in still_pending)

    approved = client.post(f"/api/accounts/automations/posts/{drafts[0]['id']}/approve", headers=OWNER)
    assert approved.status_code == 200, approved.text
    assert all(post["id"] != drafts[0]["id"] for post in approved.json()["pending_posts"])

    off = client.post("/api/accounts/automations/weekly_drafts/disconnect", headers=OWNER)
    assert off.status_code == 200
    weekly = next(item for item in off.json()["automations"] if item["key"] == "weekly_drafts")
    assert weekly["connected"] is False
    assert weekly["status"] == "off"


def test_tiktok_uses_the_same_reply_path_and_queues_until_it_can_send(monkeypatch):
    async def fake_complete(system, user):
        return "Thanks for watching."

    monkeypatch.setattr(grok_client, "complete", fake_complete)
    monkeypatch.setenv("GROK_API_KEY", "test-key")
    workspace_id = _workspace()
    channel_id = _run(upsert_connected_account(
        workspace_id,
        "tiktok",
        "tiktok-reply",
        {"display_name": "Studio TikTok", "handle": "@studio", "status": "connected", "is_sample": False},
    ))
    from core import db, new_id, now_iso

    async def seed():
        await db.comments.insert_one({
            "id": new_id(),
            "workspace_id": workspace_id,
            "channel_id": channel_id,
            "platform": "tiktok",
            "type": "mention",
            "author": {"name": "Viewer", "handle": "@viewer"},
            "text": "Loved this.",
            "status": "new",
            "external_id": "tiktok-mention-1",
            "is_sample": False,
            "replies": [],
            "created_at": now_iso(),
        })

    _run(seed())
    connected = client.post("/api/accounts/automations/mention_replies/connect", headers=OWNER)
    assert connected.status_code == 200, connected.text
    pending = connected.json()["pending_replies"]
    assert pending, connected.text
    assert pending[0]["reply_draft"] == "Thanks for watching."
    approved = client.post(f"/api/accounts/automations/replies/{pending[0]['id']}/approve", headers=OWNER)
    assert approved.status_code == 200, approved.text
    assert approved.json()["pending_replies"] == []

    async def queued():
        return await db.comments.find_one({"id": pending[0]["id"]}, {"_id": 0, "reply_review": 1, "status": 1})

    row = _run(queued())
    assert row["reply_review"] == "queued"
    assert row["status"] == "new"
    client.post("/api/accounts/automations/mention_replies/disconnect", headers=OWNER)


def _workspace():
    me = client.get("/api/me", headers=OWNER)
    assert me.status_code == 200, me.text
    body = me.json()
    return body.get("workspace_id") or body["workspace"]["id"]


def _run(coro):
    import asyncio
    loop = asyncio.get_event_loop()
    return loop.run_until_complete(coro)
