"""Automated Accounts registry: many accounts, no token leaks, plan gate, assistant stub."""
import os
from datetime import datetime, timedelta, timezone

os.environ["POSTRY_DEV_AUTH"] = "1"
os.environ.pop("MONGO_URL", None)
os.environ.pop("CLERK_SECRET_KEY", None)
os.environ.pop("CLERK_PUBLISHABLE_KEY", None)
os.environ.pop("GROK_API_KEY", None)
os.environ.setdefault("DB_NAME", "postry_accounts_test")

from starlette.testclient import TestClient  # noqa: E402

import grok_client  # noqa: E402
from account_registry import assistant_system, classify, upsert_connected_account  # noqa: E402
from core import db, encrypt  # noqa: E402
from server import app  # noqa: E402

client = TestClient(app)
OWNER = {"Authorization": "Bearer dev", "X-Dev-Role": "owner"}
VIEWER = {"Authorization": "Bearer dev", "X-Dev-Role": "viewer"}


def _future():
    return (datetime.now(timezone.utc) + timedelta(days=3)).isoformat()


def _registry():
    response = client.get("/api/accounts", headers=OWNER)
    assert response.status_code == 200, response.text
    return response.json()


def test_registry_hides_tokens_and_marks_sample_accounts():
    body = _registry()
    blob = response_text(body)
    assert "credentials" not in body["accounts"][0]
    assert "refresh_token" not in blob
    assert body["entitlements"]["handover"] is False
    assert body["assistant"]["configured"] is False
    sample = next(a for a in body["accounts"] if a["platform"] == "x")
    assert sample["health"] == "sample"
    assert sample["can_publish"] is False
    assert sample["is_sample"] is True
    listed = client.get("/api/channels", headers=OWNER).json()
    assert all("credentials" not in row for row in listed)


def response_text(body) -> str:
    return str(body)


def test_two_accounts_on_the_same_network_stay_separate(monkeypatch):
    def session(handle, _password):
        return {"did": f"did:plc:{handle}", "handle": handle, "accessJwt": "jwt"}

    monkeypatch.setattr("routes.social.bluesky_session", session)
    first = client.post("/api/channels/bluesky", headers=OWNER, json={"handle": "alpha.bsky.social", "app_password": "aaaa-bbbb-cccc-dddd"})
    second = client.post("/api/channels/bluesky", headers=OWNER, json={"handle": "beta.bsky.social", "app_password": "eeee-ffff-gggg-hhhh"})
    assert first.status_code == 200, first.text
    assert second.status_code == 200, second.text
    assert first.json()["id"] != second.json()["id"]
    again = client.post("/api/channels/bluesky", headers=OWNER, json={"handle": "alpha.bsky.social", "app_password": "aaaa-bbbb-cccc-dddd"})
    assert again.json()["id"] == first.json()["id"]
    handles = [a["handle"] for a in _registry()["accounts"] if a["platform"] == "bluesky" and not a["is_sample"]]
    assert "alpha.bsky.social" in handles and "beta.bsky.social" in handles
    assert "aaaa-bbbb-cccc-dddd" not in response_text(_registry())


async def _two_unnamed():
    one = await upsert_connected_account("ws-test", "linkedin", "", {"display_name": "A", "status": "connected", "handle": "a"})
    two = await upsert_connected_account("ws-test", "linkedin", "", {"display_name": "B", "status": "connected", "handle": "b"})
    return one, two


def test_missing_external_id_does_not_replace_the_other_account():
    one, two = _run(_two_unnamed())
    assert one != two


def test_health_for_expired_and_reauth():
    expired, can_publish, _reason = classify({
        "platform": "x", "status": "connected", "is_sample": False,
        "token_expires_at": "2000-01-01T00:00:00+00:00", "refresh_token": "",
    })
    assert expired == "expired" and can_publish is False
    refreshing, can_publish, reason = classify({
        "platform": "x", "status": "connected", "is_sample": False,
        "token_expires_at": "2000-01-01T00:00:00+00:00", "refresh_token": "enc",
    })
    assert refreshing == "connected" and can_publish is True and "refreshes" in reason
    needs, can_publish, _reason = classify({"platform": "bluesky", "status": "needs_reconnect", "is_sample": False})
    assert needs == "needs_reauth" and can_publish is False


def test_group_settings_and_handover_gate():
    body = _registry()
    account = next(a for a in body["accounts"] if a["platform"] == "linkedin")
    denied = client.put(f"/api/accounts/{account['id']}/settings", headers=VIEWER, json={"autonomy": "assist", "guardrails": {}})
    assert denied.status_code == 403
    blocked = client.put(f"/api/accounts/{account['id']}/settings", headers=OWNER, json={
        "autonomy": "handover",
        "guardrails": {"avoid_topics": ["politics"], "banned_words": ["cheap"], "max_per_day": 2, "max_per_week": 5, "quiet_start": "22:00", "quiet_end": "07:00"},
    })
    assert blocked.status_code == 402
    saved = client.put(f"/api/accounts/{account['id']}/settings", headers=OWNER, json={
        "autonomy": "copilot",
        "guardrails": {"avoid_topics": ["politics"], "banned_words": ["cheap"], "max_per_day": 2, "max_per_week": 5, "quiet_start": "22:00", "quiet_end": "07:00", "paused": True},
    })
    assert saved.status_code == 200, saved.text
    assert saved.json()["autonomy"] == "copilot"
    assert saved.json()["guardrails"]["avoid_topics"] == ["politics"]
    assert saved.json()["guardrails"]["paused"] is True
    created = client.post("/api/accounts/groups", headers=OWNER, json={"name": "Northwind"})
    assert created.status_code == 200, created.text
    assigned = client.put(f"/api/accounts/{account['id']}/group", headers=OWNER, json={"group_id": created.json()["id"]})
    assert assigned.json()["group_id"] == created.json()["id"]
    me = client.get("/api/me", headers=OWNER).json()

    async def entitle():
        await db.workspaces.update_one({"id": me["workspace_id"]}, {"$set": {"handover_entitled": True}})

    _run(entitle())
    allowed = client.put(f"/api/accounts/{account['id']}/settings", headers=OWNER, json={"autonomy": "handover", "guardrails": saved.json()["guardrails"]})
    assert allowed.status_code == 200, allowed.text
    assert allowed.json()["autonomy"] == "handover"
    assert _registry()["entitlements"]["handover"] is True

    async def revoke():
        await db.workspaces.update_one({"id": me["workspace_id"]}, {"$set": {"handover_entitled": False}})

    _run(revoke())


def test_foreign_account_and_secrets_stay_out():
    secret = "super-secret-token-value"

    async def plant():
        await db.channels.insert_one({
            "id": "foreign-account", "workspace_id": "someone-else", "platform": "x",
            "display_name": "Foreign", "handle": "@foreign", "status": "connected",
            "is_sample": False, "credentials": encrypt(secret), "refresh_token": encrypt("refresh-secret"),
        })
        me = client.get("/api/me", headers=OWNER).json()
        await db.channels.insert_one({
            "id": "local-secret-account", "workspace_id": me["workspace_id"], "platform": "x",
            "display_name": "Real looking", "handle": "@reallooking", "status": "needs_reconnect",
            "is_sample": False, "credentials": encrypt(secret),
        })

    _run(plant())
    body = _registry()
    blob = response_text(body)
    assert secret not in blob
    assert "refresh-secret" not in blob
    assert "foreign-account" not in blob
    local = next(a for a in body["accounts"] if a["id"] == "local-secret-account")
    assert local["health"] == "needs_reauth"
    assert local["can_publish"] is False
    missing = client.post("/api/accounts/schedule", headers=OWNER, json={
        "account_ids": ["foreign-account"], "caption": "nope", "scheduled_at": _future(),
    })
    assert missing.status_code == 404


def test_schedule_uses_selected_accounts_and_publish_refuses_samples():
    body = _registry()
    ids = [a["id"] for a in body["accounts"] if a["is_sample"] and a["platform"] in ("x", "bluesky")]
    assert len(ids) == 2
    refused = client.post("/api/accounts/publish", headers=OWNER, json={"account_ids": ids, "caption": "Ship it"})
    assert refused.status_code == 422
    scheduled = client.post("/api/accounts/schedule", headers=OWNER, json={
        "account_ids": ids, "caption": "A scheduled note for both sample accounts.", "scheduled_at": _future(), "timezone": "UTC",
    })
    assert scheduled.status_code == 200, scheduled.text
    post = scheduled.json()
    assert post["status"] == "scheduled"
    assert set(post["channel_ids"]) == set(ids)
    assert post["source"] == "accounts"


def test_assistant_shell_without_a_key_and_with_a_stub(monkeypatch):
    account = _registry()["accounts"][0]
    system = assistant_system([{"display_name": "Ada", "platform": "x", "handle": "@ada", "health": "connected", "publish_reason": "Ready", "credentials": "should-not-be-read"}])
    assert "should-not-be-read" not in system
    assert "cannot publish" in system
    off = client.post("/api/accounts/assistant", headers=OWNER, json={"message": "What is connected?", "account_ids": [account["id"]]})
    assert off.status_code == 200, off.text
    assert off.json()["configured"] is False
    assert "Nothing is published" in off.json()["reply"]
    monkeypatch.setenv("GROK_API_KEY", "test-key")

    async def fake_complete(_system, _user):
        assert "super-secret" not in _system
        return "Draft only. Nothing was sent."

    monkeypatch.setattr(grok_client, "complete", fake_complete)
    on = client.post("/api/accounts/assistant", headers=OWNER, json={"message": "Write a post", "account_ids": [account["id"]]})
    assert on.status_code == 200, on.text
    assert on.json()["configured"] is True
    assert on.json()["reply"] == "Draft only. Nothing was sent."
    assert on.json()["model"]


def _run(coro):
    import asyncio
    try:
        loop = asyncio.get_event_loop()
        if loop.is_running():
            raise RuntimeError("running")
        return loop.run_until_complete(coro)
    except RuntimeError:
        return asyncio.run(coro)
