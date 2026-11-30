"""Approval workflow against the in-process app and the local dev session."""
import os
from datetime import datetime, timedelta, timezone

os.environ["POSTRY_DEV_AUTH"] = "1"
os.environ.pop("MONGO_URL", None)
os.environ.pop("CLERK_SECRET_KEY", None)
os.environ.pop("CLERK_PUBLISHABLE_KEY", None)
os.environ.setdefault("DB_NAME", "postry_test")

from starlette.testclient import TestClient  # noqa: E402

from server import app  # noqa: E402

client = TestClient(app)
OWNER = {"Authorization": "Bearer dev", "X-Dev-Role": "owner"}
EDITOR = {"Authorization": "Bearer dev", "X-Dev-Role": "editor"}
VIEWER = {"Authorization": "Bearer dev", "X-Dev-Role": "viewer"}


def _future():
    return (datetime.now(timezone.utc) + timedelta(days=2)).isoformat()


def _channel():
    channels = client.get("/api/channels", headers=OWNER).json()
    linkedin = next(c for c in channels if c["platform"] == "linkedin")
    return linkedin["id"]


def _draft(caption="A post that needs a second pair of eyes."):
    created = client.post("/api/posts", headers=EDITOR, json={
        "caption": caption, "channel_ids": [_channel()], "source": "studio",
    })
    assert created.status_code == 200, created.text
    return created.json()["id"]


def test_dev_config_and_workspace():
    cfg = client.get("/api/clerk/config")
    assert cfg.status_code == 200
    assert cfg.json()["dev"] is True
    assert cfg.json()["enabled"] is False
    me = client.get("/api/me", headers=OWNER)
    assert me.status_code == 200
    body = me.json()
    assert body["role"] == "owner"
    assert body["email"] == "local@postry.dev"
    assert body["approvals_required"] is False
    editor = client.get("/api/me", headers=EDITOR)
    assert editor.json()["role"] == "editor"
    assert editor.json()["workspace_id"] == body["workspace_id"]


def test_approvals_off_editor_schedules_directly():
    client.patch("/api/workspace", headers=OWNER, json={"approvals_required": False})
    post_id = _draft("Direct schedule while approvals are off.")
    scheduled = client.post(f"/api/posts/{post_id}/schedule", headers=EDITOR, json={"scheduled_at": _future(), "timezone": "UTC"})
    assert scheduled.status_code == 200, scheduled.text
    assert scheduled.json()["status"] == "scheduled"


def test_editor_submits_owner_approves_and_can_request_changes():
    turned = client.patch("/api/workspace", headers=OWNER, json={"approvals_required": True})
    assert turned.status_code == 200
    assert turned.json()["approvals_required"] is True

    post_id = _draft("Please approve this for Tuesday.")
    submitted = client.post(f"/api/posts/{post_id}/schedule", headers=EDITOR, json={"scheduled_at": _future(), "timezone": "Europe/Berlin"})
    assert submitted.status_code == 200, submitted.text
    body = submitted.json()
    assert body["status"] == "pending_approval"
    assert body["approval"]["intent"] == "schedule"
    assert body["approval"]["requested_by_name"] == "Alex Rivera"

    denied = client.post(f"/api/posts/{post_id}/approve", headers=EDITOR)
    assert denied.status_code == 403

    viewer = client.post("/api/posts", headers=VIEWER, json={"caption": "nope", "channel_ids": [_channel()]})
    assert viewer.status_code == 403

    waiting = client.get("/api/posts", headers=OWNER, params={"status": "pending_approval"})
    assert post_id in [p["id"] for p in waiting.json()]

    empty = client.post(f"/api/posts/{post_id}/request-changes", headers=OWNER, json={"comment": "  "})
    assert empty.status_code == 422
    back = client.post(f"/api/posts/{post_id}/request-changes", headers=OWNER, json={"comment": "Lead with the workshop date."})
    assert back.status_code == 200
    assert back.json()["status"] == "draft"
    assert back.json()["approval"]["comment"] == "Lead with the workshop date."

    again = client.post(f"/api/posts/{post_id}/schedule", headers=EDITOR, json={"scheduled_at": _future(), "timezone": "Europe/Berlin"})
    assert again.json()["status"] == "pending_approval"
    approved = client.post(f"/api/posts/{post_id}/approve", headers=OWNER)
    assert approved.status_code == 200, approved.text
    assert approved.json()["status"] == "scheduled"

    live = _draft("Publish this as soon as it's approved.")
    pending = client.post(f"/api/posts/{live}/publish", headers=EDITOR)
    assert pending.status_code == 200, pending.text
    assert pending.json()["status"] == "pending_approval"
    assert pending.json()["approval"]["intent"] == "publish"
    published = client.post(f"/api/posts/{live}/approve", headers=OWNER)
    assert published.status_code == 200, published.text
    assert published.json()["status"] == "published"
    note = published.json()["deliveries"][0]["note"]
    assert "not sent" in note.lower()


def test_owner_still_schedules_directly_and_editor_can_withdraw():
    client.patch("/api/workspace", headers=OWNER, json={"approvals_required": True})
    post_id = _draft("Owner bypass.")
    scheduled = client.post(f"/api/posts/{post_id}/schedule", headers=OWNER, json={"scheduled_at": _future(), "timezone": "UTC"})
    assert scheduled.json()["status"] == "scheduled"

    held = _draft("Editor changes their mind.")
    submitted = client.post(f"/api/posts/{held}/schedule", headers=EDITOR, json={"scheduled_at": _future(), "timezone": "UTC"})
    assert submitted.json()["status"] == "pending_approval"
    withdrawn = client.post(f"/api/posts/{held}/unschedule", headers=EDITOR)
    assert withdrawn.status_code == 200
    assert withdrawn.json()["status"] == "draft"
    assert withdrawn.json()["approval"]["status"] == "withdrawn"
