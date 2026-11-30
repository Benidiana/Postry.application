# Weekly drafts feature: POST /api/ai/weekly + /api/ai/weekly/{id}/skip (iteration 6)
import os
from datetime import datetime, timedelta, timezone

import pytest
from pymongo import MongoClient

from conftest import BASE_URL, OWNER, VIEWER, session_for

WEEKLY_USER = "weeklytest6+clerk_test@example.com"


def _db():
    env = dict(l.strip().split("=", 1) for l in open("/app/backend/.env") if "=" in l)
    return MongoClient(env["MONGO_URL"].strip('"'))[env["DB_NAME"].strip('"')]


@pytest.fixture(scope="module")
def wk():
    return session_for(WEEKLY_USER)


@pytest.fixture(scope="module")
def state():
    return {}


class TestWeekly:
    def test_unknown_platform_422(self, wk):
        r = wk.post(f"{BASE_URL}/api/ai/weekly", json={"platform": "myspace", "count": 3})
        assert r.status_code == 422, r.text

    def test_generate_creates_drafts(self, wk, state):
        me = wk.get(f"{BASE_URL}/api/me").json()
        state["ws"] = me["workspace_id"]
        before = wk.get(f"{BASE_URL}/api/ai/status").json()["requests_this_month"]
        r = wk.post(f"{BASE_URL}/api/ai/weekly", json={"platform": "linkedin", "count": 3, "focus": "TEST_focus product launch"}, timeout=120)
        assert r.status_code == 200, r.text
        d = r.json()
        assert 3 <= d["created"] <= 7 and isinstance(d["batch_id"], str)
        after = wk.get(f"{BASE_URL}/api/ai/status").json()["requests_this_month"]
        assert after == before + 1
        posts = [p for p in wk.get(f"{BASE_URL}/api/posts?status=draft").json() if p.get("batch_id") == d["batch_id"]]
        assert len(posts) == d["created"]
        chans = [c["id"] for c in wk.get(f"{BASE_URL}/api/channels").json() if c["platform"] == "linkedin" and c.get("status") not in ("disconnected", "paused")]
        now = datetime.now(timezone.utc)
        for p in posts:
            assert p["source"] == "weekly" and p["review"] == "pending" and p["status"] == "draft"
            assert p["caption"].strip()
            sa = datetime.fromisoformat(p["suggested_at"])
            assert sa.weekday() < 5 and sa > now and sa < now + timedelta(days=14)
            assert set(p["channel_ids"]) == set(chans[:5])
        state["posts"] = [p["id"] for p in posts]
        state["chans"] = chans
        print("suggested", [p["suggested_at"] for p in posts], "channels", chans)

    def test_skip_archives(self, wk, state):
        pid = state["posts"][0]
        r = wk.post(f"{BASE_URL}/api/ai/weekly/{pid}/skip")
        assert r.status_code == 200 and r.json()["ok"]
        p = wk.get(f"{BASE_URL}/api/posts/{pid}").json()
        assert p["status"] == "archived" and p["review"] == "skipped"

    def test_skip_isolation(self, state):
        other = session_for(VIEWER)
        r = other.post(f"{BASE_URL}/api/ai/weekly/{state['posts'][1]}/skip")
        assert r.status_code == 404
        r = other.post(f"{BASE_URL}/api/ai/weekly/{state['posts'][1]}/skip", headers={"X-Workspace-Id": state["ws"]})
        assert r.status_code in (403, 404)

    def test_viewer_403(self, wk, state):
        viewer = session_for(VIEWER)
        b_uid = viewer.get(f"{BASE_URL}/api/me").json()["user_id"]
        # Free plan has 1 seat, so add the viewer membership directly to this TEST workspace
        db = _db()
        db.memberships.insert_one({"workspace_id": state["ws"], "user_id": b_uid, "role": "viewer", "created_at": datetime.now(timezone.utc).isoformat()})
        try:
            h = {"X-Workspace-Id": state["ws"]}
            assert viewer.get(f"{BASE_URL}/api/me", headers=h).json()["role"] == "viewer"
            assert viewer.post(f"{BASE_URL}/api/ai/weekly", json={"platform": "x"}, headers=h).status_code == 403
            assert viewer.post(f"{BASE_URL}/api/ai/weekly/{state['posts'][1]}/skip", headers=h).status_code == 403
        finally:
            db.memberships.delete_one({"workspace_id": state["ws"], "user_id": b_uid, "role": "viewer"})

    def test_quota_402(self, wk, state):
        db = _db()
        used = db.ai_usage.count_documents({"workspace_id": state["ws"], "created_at": {"$gte": datetime.now(timezone.utc).isoformat()[:7]}})
        need = max(0, 50 - used)
        ids = [f"TEST_quota_{i}" for i in range(need)]
        if ids:
            db.ai_usage.insert_many([{"id": i, "workspace_id": state["ws"], "kind": "TEST_quota", "created_at": datetime.now(timezone.utc).isoformat()} for i in ids])
        try:
            r = wk.post(f"{BASE_URL}/api/ai/weekly", json={"platform": "linkedin", "count": 3})
            assert r.status_code == 402, r.text
        finally:
            if ids:
                db.ai_usage.delete_many({"id": {"$in": ids}, "workspace_id": state["ws"]})
