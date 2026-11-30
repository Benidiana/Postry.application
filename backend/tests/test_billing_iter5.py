# Iteration 5 regression: demo rate-limit hardening, plan change (proration), cancel/resume, extra webhooks
import hashlib
import hmac
import json
import os
import time
import uuid
import asyncio
from datetime import datetime, timezone

import pytest
import requests
import stripe
from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient

from conftest import BASE_URL

load_dotenv("/app/backend/.env")
stripe.api_key = os.environ["STRIPE_SECRET_KEY"]
FREE_WS = "14c7c262-8469-4d96-8c03-7f2907fd782c"  # owner's TEST_iter2_seed_ws (free)
# Paid workspace created + upgraded (Creator monthly, real Stripe test checkout) in iteration 5
PAID_WS = os.environ.get("PAID_WS", "fcecc958-81e1-4ce5-9746-d488b13172f4")


def _db_run(fn):
    async def go():
        db = AsyncIOMotorClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
        return await fn(db)
    return asyncio.run(go())


def _egress_ip():
    return requests.get("https://ifconfig.me/ip", timeout=10).text.strip()


def _signed(event: dict):
    payload = json.dumps(event)
    ts = int(time.time())
    sig = hmac.new(os.environ["STRIPE_WEBHOOK_SECRET"].encode(), f"{ts}.{payload}".encode(), hashlib.sha256).hexdigest()
    return requests.post(f"{BASE_URL}/api/stripe/webhook", data=payload,
                         headers={"stripe-signature": f"t={ts},v1={sig}", "Content-Type": "application/json"})


def _event(t, obj):
    return {"id": f"evt_TEST_{uuid.uuid4().hex[:10]}", "object": "event", "type": t, "data": {"object": obj}}


# --- public demo rate limit ---
class TestDemoLimit:
    def test_spoofed_first_xff_still_limited(self):
        # Preview chain is: <client-supplied>, <real client>, <cloudflare>, <gcp-lb>. The real client is hop [-3];
        # keying on [-1] (gcp-lb, constant) puts every visitor in one shared bucket. Seed the REAL client IP.
        ip = _egress_ip()
        now = datetime.now(timezone.utc).isoformat()
        tag = f"TEST_{uuid.uuid4().hex[:6]}"
        _db_run(lambda db: db.demo_hits.insert_many([{"ip": ip, "created_at": now, "test": tag} for _ in range(6)]))
        try:
            r = requests.post(f"{BASE_URL}/api/public/voice-demo", json={"text": "TEST note about shipping fast"},
                              headers={"X-Forwarded-For": "198.51.100.77"})
            assert r.status_code == 429, r.text[:200]
            assert "free account" in r.json()["detail"]
        finally:
            _db_run(lambda db: db.demo_hits.delete_many({"test": tag}))

    def test_global_cap(self):
        now = datetime.now(timezone.utc).isoformat()
        tag = f"TEST_{uuid.uuid4().hex[:6]}"
        _db_run(lambda db: db.demo_hits.insert_many([{"ip": f"192.0.2.{i % 250}-{i}", "created_at": now, "test": tag} for i in range(300)]))
        try:
            r = requests.post(f"{BASE_URL}/api/public/voice-demo", json={"text": "TEST note about shipping fast"})
            assert r.status_code == 429, r.text[:200]
            assert "busy" in r.json()["detail"]
        finally:
            _db_run(lambda db: db.demo_hits.delete_many({"test": tag}))


# --- cancel / resume on free ---
class TestCancelFree:
    def test_cancel_409_on_free(self, owner):
        r = owner.post(f"{BASE_URL}/api/billing/cancel", headers={"X-Workspace-Id": FREE_WS})
        assert r.status_code == 409 and "no paid plan" in r.json()["detail"].lower()

    def test_resume_409_when_not_cancelling(self, owner):
        r = owner.post(f"{BASE_URL}/api/billing/resume", headers={"X-Workspace-Id": FREE_WS})
        assert r.status_code == 409

    def test_viewer_cannot_cancel(self, viewer):
        # non-members fall back to their own (free) workspace -> 409; must never cancel PAID_WS
        r = viewer.post(f"{BASE_URL}/api/billing/cancel", headers={"X-Workspace-Id": PAID_WS})
        assert r.status_code in (403, 404, 409)
        ws = _db_run(lambda db: db.workspaces.find_one({"id": PAID_WS}, {"_id": 0, "cancel_at": 1}))
        assert not (ws or {}).get("cancel_at")


# --- plan change on an existing subscription ---
class TestPlanChange:
    def _ws(self):
        return _db_run(lambda db: db.workspaces.find_one({"id": PAID_WS}, {"_id": 0}))

    def test_change_to_studio_monthly(self, owner):
        ws = self._ws()
        if not ws or ws.get("plan") in (None, "free"):
            pytest.skip("paid workspace not available")
        r = owner.post(f"{BASE_URL}/api/payments/checkout", json={"lookup_key": "studio_monthly", "origin_url": BASE_URL},
                       headers={"X-Workspace-Id": PAID_WS})
        assert r.status_code == 200, r.text
        assert r.json() == {"changed": True}
        b = owner.get(f"{BASE_URL}/api/billing", headers={"X-Workspace-Id": PAID_WS}).json()
        assert b["plan"] == "studio" and b["interval"] == "month" and b["ai_limit"] is None
        sub = stripe.Subscription.retrieve(ws["stripe_subscription_id"])
        assert sub["items"]["data"][0]["price"]["lookup_key"] == "studio_monthly"
        assert len(sub["items"]["data"]) == 1
        subs = stripe.Subscription.list(customer=ws["stripe_customer_id"], status="active").data
        assert len(subs) == 1, [s.id for s in subs]

    def test_change_to_creator_yearly(self, owner):
        ws = self._ws()
        if not ws or ws.get("plan") in (None, "free"):
            pytest.skip("paid workspace not available")
        r = owner.post(f"{BASE_URL}/api/payments/checkout", json={"lookup_key": "creator_yearly", "origin_url": BASE_URL},
                       headers={"X-Workspace-Id": PAID_WS})
        assert r.status_code == 200, r.text
        assert r.json().get("changed") is True
        b = owner.get(f"{BASE_URL}/api/billing", headers={"X-Workspace-Id": PAID_WS}).json()
        assert b["plan"] == "creator" and b["interval"] == "year"
        sub = stripe.Subscription.retrieve(ws["stripe_subscription_id"])
        assert sub["items"]["data"][0]["price"]["lookup_key"] == "creator_yearly"
        assert len(stripe.Subscription.list(customer=ws["stripe_customer_id"], status="active").data) == 1

    def test_cancel_then_resume(self, owner):
        ws = self._ws()
        if not ws or ws.get("plan") in (None, "free"):
            pytest.skip("paid workspace not available")
        r = owner.post(f"{BASE_URL}/api/billing/cancel", headers={"X-Workspace-Id": PAID_WS})
        assert r.status_code == 200, r.text
        cancel_at = r.json()["cancel_at"]
        assert cancel_at and cancel_at > datetime.now(timezone.utc).isoformat()
        assert stripe.Subscription.retrieve(ws["stripe_subscription_id"]).cancel_at_period_end is True
        assert owner.get(f"{BASE_URL}/api/billing", headers={"X-Workspace-Id": PAID_WS}).json()["cancel_at"] == cancel_at
        r2 = owner.post(f"{BASE_URL}/api/billing/resume", headers={"X-Workspace-Id": PAID_WS})
        assert r2.status_code == 200 and r2.json() == {"ok": True}
        assert stripe.Subscription.retrieve(ws["stripe_subscription_id"]).cancel_at_period_end is False
        assert owner.get(f"{BASE_URL}/api/billing", headers={"X-Workspace-Id": PAID_WS}).json()["cancel_at"] is None


# --- extra webhook events (fake workspace inserted directly, removed after) ---
@pytest.fixture
def fake_ws():
    wid, sub = f"TEST_ws_{uuid.uuid4().hex[:8]}", f"sub_TEST_{uuid.uuid4().hex[:10]}"
    _db_run(lambda db: db.workspaces.insert_one({"id": wid, "name": "TEST_webhook_ws", "plan": "creator", "billing_interval": "month",
                                                 "stripe_subscription_id": sub, "owner_id": "TEST"}))
    yield wid, sub
    async def rm(db):
        await db.workspaces.delete_one({"id": wid})
        await db.notifications.delete_many({"workspace_id": wid})
    _db_run(rm)


class TestWebhooks:
    @pytest.mark.parametrize("status", ["unpaid", "canceled"])
    def test_subscription_updated_downgrades(self, fake_ws, status):
        wid, sub = fake_ws
        r = _signed(_event("customer.subscription.updated", {"id": sub, "object": "subscription", "status": status}))
        assert r.status_code == 200, r.text
        ws = _db_run(lambda db: db.workspaces.find_one({"id": wid}, {"_id": 0}))
        assert ws["plan"] == "free" and ws["billing_interval"] is None

    def test_subscription_updated_active_keeps_plan(self, fake_ws):
        wid, sub = fake_ws
        r = _signed(_event("customer.subscription.updated", {"id": sub, "object": "subscription", "status": "active"}))
        assert r.status_code == 200
        assert _db_run(lambda db: db.workspaces.find_one({"id": wid}))["plan"] == "creator"

    def test_invoice_payment_failed_legacy_shape(self, fake_ws):
        wid, sub = fake_ws
        r = _signed(_event("invoice.payment_failed", {"id": "in_TEST", "object": "invoice", "subscription": sub}))
        assert r.status_code == 200
        n = _db_run(lambda db: db.notifications.count_documents({"workspace_id": wid, "title": "Payment failed"}))
        assert n == 1

    def test_invoice_payment_failed_current_api_shape(self, fake_ws):
        # Stripe API 2025-03-31+ (account is on 2026-02-25.clover) moved invoice.subscription to parent.subscription_details
        wid, sub = fake_ws
        r = _signed(_event("invoice.payment_failed", {"id": "in_TEST", "object": "invoice",
                                                       "parent": {"type": "subscription_details", "subscription_details": {"subscription": sub}}}))
        assert r.status_code == 200
        n = _db_run(lambda db: db.notifications.count_documents({"workspace_id": wid, "title": "Payment failed"}))
        assert n == 1, "invoice.payment_failed with the current API payload shape did not notify"
