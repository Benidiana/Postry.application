# Billing / plan limits / public demo regression tests (iteration 4)
import os
import uuid
import asyncio
from datetime import datetime, timezone

import pytest
import requests
from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient

from conftest import BASE_URL

load_dotenv("/app/backend/.env")
TEST_WS = "14c7c262-8469-4d96-8c03-7f2907fd782c"  # owner's TEST_iter2_seed_ws (free plan)
OWNER_WS = "eb9c5335-0c48-47a0-a2d4-029cb53a4669"


def _db_run(coro_fn):
    async def go():
        db = AsyncIOMotorClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
        return await coro_fn(db)
    return asyncio.run(go())


# --- /api/billing ---
class TestBilling:
    def test_billing_shape(self, owner):
        r = owner.get(f"{BASE_URL}/api/billing", headers={"X-Workspace-Id": OWNER_WS})
        assert r.status_code == 200
        d = r.json()
        assert d["plan"] == "free" and d["ai_limit"] == 50 and d["seats"] == 1 and d["name"] == "Free"
        assert isinstance(d["ai_used"], int)
        assert d["test_mode"] is True

    def test_billing_unauth(self):
        assert requests.get(f"{BASE_URL}/api/billing").status_code in (401, 403)


# --- checkout ---
class TestCheckout:
    def test_unknown_lookup_422(self, owner):
        r = owner.post(f"{BASE_URL}/api/payments/checkout", json={"lookup_key": "gold_monthly", "origin_url": BASE_URL})
        assert r.status_code == 422

    def test_missing_fields_422(self, owner):
        r = owner.post(f"{BASE_URL}/api/payments/checkout", json={"lookup_key": "creator_monthly"})
        assert r.status_code == 422

    @pytest.mark.parametrize("key", ["creator_monthly", "creator_yearly", "studio_monthly", "studio_yearly"])
    def test_checkout_url(self, owner, key):
        r = owner.post(f"{BASE_URL}/api/payments/checkout", json={"lookup_key": key, "origin_url": BASE_URL},
                       headers={"X-Workspace-Id": TEST_WS})
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["checkout_url"].startswith("https://checkout.stripe.com") and d["session_id"].startswith("cs_test_")
        s = requests.get(f"{BASE_URL}/api/payments/status/{d['session_id']}")
        assert s.status_code == 200
        assert set(s.json().keys()) == {"session_id", "status", "payment_status"}
        assert s.json()["payment_status"] == "pending"

    def test_viewer_403(self, owner, viewer):
        me = viewer.get(f"{BASE_URL}/api/auth/me")
        email = "viewer+clerk_test@example.com"
        add = owner.post(f"{BASE_URL}/api/workspace/invites", json={"email": email, "role": "viewer"},
                         headers={"X-Workspace-Id": TEST_WS})
        # free plan has 1 seat -> 402 expected; insert membership directly to test the 403
        assert add.status_code == 402, add.text
        uid = None
        async def ins(db):
            u = await db.users.find_one({"email": email})
            await db.memberships.insert_one({"workspace_id": TEST_WS, "user_id": u["user_id"], "role": "viewer", "created_at": "TEST"})
            return u["user_id"]
        uid = _db_run(ins)
        try:
            r = viewer.post(f"{BASE_URL}/api/payments/checkout", json={"lookup_key": "creator_monthly", "origin_url": BASE_URL},
                            headers={"X-Workspace-Id": TEST_WS})
            assert r.status_code == 403, r.text
            b = viewer.get(f"{BASE_URL}/api/billing", headers={"X-Workspace-Id": TEST_WS})
            assert b.status_code == 200 and b.json()["plan"] == "free"
        finally:
            _db_run(lambda db: db.memberships.delete_one({"workspace_id": TEST_WS, "user_id": uid, "created_at": "TEST"}))

    def test_status_unknown_404(self):
        assert requests.get(f"{BASE_URL}/api/payments/status/cs_test_nope").status_code == 404


# --- webhook ---
class TestWebhook:
    def test_bad_signature(self):
        r = requests.post(f"{BASE_URL}/api/stripe/webhook", data='{"type":"checkout.session.completed"}',
                          headers={"stripe-signature": "t=1,v1=bad", "Content-Type": "application/json"})
        assert r.status_code == 400

    def test_no_signature(self):
        r = requests.post(f"{BASE_URL}/api/stripe/webhook", data="{}")
        assert r.status_code == 400


# --- plan limits (402) ---
class TestQuota:
    def test_ai_402_when_exhausted(self, owner):
        ids = [f"TEST_usage_{uuid.uuid4()}" for _ in range(50)]
        now = datetime.now(timezone.utc).isoformat()
        async def ins(db):
            await db.ai_usage.insert_many([{"id": i, "workspace_id": TEST_WS, "user_id": "TEST", "task": "TEST", "created_at": now} for i in ids])
        _db_run(ins)
        try:
            b = owner.get(f"{BASE_URL}/api/billing", headers={"X-Workspace-Id": TEST_WS}).json()
            assert b["ai_used"] >= 50
            for path, body in [("/api/ai/hashtags", {"text": "TEST hello world post"}),
                               ("/api/ai/write/stream", {"brief": "TEST", "platform": "linkedin"}), ("/api/ai/assistant/stream", {"message": "TEST"})]:
                r = owner.post(f"{BASE_URL}{path}", json=body, headers={"X-Workspace-Id": TEST_WS})
                assert r.status_code in (402, 422), (path, r.status_code, r.text)
                if r.status_code == 402:
                    assert "50 AI requests" in r.json()["detail"]
            r = owner.post(f"{BASE_URL}/api/ai/hashtags", json={"text": "TEST hello world post"}, headers={"X-Workspace-Id": TEST_WS})
            assert r.status_code == 402
        finally:
            _db_run(lambda db: db.ai_usage.delete_many({"id": {"$in": ids}}))

    def test_invite_beyond_seats_402(self, owner):
        r = owner.post(f"{BASE_URL}/api/workspace/invites", json={"email": "TEST_seat_x+clerk_test@example.com", "role": "editor"},
                       headers={"X-Workspace-Id": TEST_WS})
        assert r.status_code == 402
        assert "1 seat" in r.json()["detail"]


# --- public demo rate limit (uses DB-seeded hits, no AI cost) ---
class TestDemo:
    def test_validation_422(self):
        assert requests.post(f"{BASE_URL}/api/public/voice-demo", json={"text": "short"}).status_code == 422

    @pytest.mark.skip(reason="superseded by test_billing_iter5.TestDemoLimit (limit no longer keys on first XFF hop; would make a real AI call)")
    def test_rate_limit_429_and_xff_spoof(self):
        ip = f"203.0.113.{uuid.uuid4().int % 250}"
        now = datetime.now(timezone.utc).isoformat()
        _db_run(lambda db: db.demo_hits.insert_many([{"ip": ip, "created_at": now, "test": "TEST"} for _ in range(6)]))
        try:
            r = requests.post(f"{BASE_URL}/api/public/voice-demo", json={"text": "TEST note about shipping fast"},
                              headers={"X-Forwarded-For": ip})
            # If 429 here, the client-supplied X-Forwarded-For was trusted (spoofable rate limit)
            print("spoof status", r.status_code, r.text[:200])
            assert r.status_code == 429
            assert "free account" in r.json()["detail"]
        finally:
            _db_run(lambda db: db.demo_hits.delete_many({"ip": ip, "test": "TEST"}))
