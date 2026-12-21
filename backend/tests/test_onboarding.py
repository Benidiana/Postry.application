"""Onboarding persistence, billing flags, and checkout-before-onboarding order."""
import os

os.environ["POSTRY_DEV_AUTH"] = "1"
os.environ.pop("MONGO_URL", None)
os.environ.pop("CLERK_SECRET_KEY", None)
os.environ.pop("CLERK_PUBLISHABLE_KEY", None)
os.environ.setdefault("DB_NAME", "postry_onboarding_test")

from starlette.testclient import TestClient  # noqa: E402

from core import db  # noqa: E402
from server import app  # noqa: E402

client = TestClient(app)
OWNER = {"Authorization": "Bearer dev", "X-Dev-Role": "owner"}
ADMIN_EMAILS = (
    "beni.diana@ymail.com",
    "benidiana4@gmail.com",
    "Info.tualainfinity@yahoo.com",
)

COMPLETE = {
    "role": "solo_creator",
    "interests": ["tech_ai", "marketing_growth"],
    "platforms": ["x", "linkedin", "instagram"],
    "goals": ["grow_audience", "save_time_ai"],
    "cadence": "few_times_week",
    "tone": "conversational",
    "complete": True,
}


def _run(coro):
    import asyncio
    try:
        loop = asyncio.get_event_loop()
        if loop.is_running():
            raise RuntimeError("running")
        return loop.run_until_complete(coro)
    except RuntimeError:
        return asyncio.run(coro)


def _ensure_local():
    me = client.get("/api/me", headers=OWNER)
    assert me.status_code == 200, me.text
    return me.json()


def _set_email(email: str):
    _ensure_local()

    async def write():
        await db.users.update_one({"user_id": "dev_local"}, {"$set": {"email": email}})

    _run(write())


def _restore_local():
    _set_email("local@postry.dev")


def _set_subscription(sub_id):
    me = _ensure_local()

    async def write():
        if sub_id:
            await db.workspaces.update_one({"id": me["workspace_id"]}, {"$set": {"stripe_subscription_id": sub_id}})
        else:
            await db.workspaces.update_one({"id": me["workspace_id"]}, {"$unset": {"stripe_subscription_id": ""}})

    _run(write())
    return me


def _reset_onboarding():
    _ensure_local()

    async def write():
        await db.users.update_one(
            {"user_id": "dev_local"},
            {"$unset": {"onboarding": "", "onboarding_completed": "", "onboarding_completed_at": ""}},
        )

    _run(write())


def test_onboarding_get_and_put_work_for_signed_in_user():
    _restore_local()
    got = client.get("/api/onboarding", headers=OWNER)
    assert got.status_code == 200, got.text
    assert "catalog" in got.json()
    saved = client.put("/api/onboarding", headers=OWNER, json={"role": "founder"})
    assert saved.status_code == 200, saved.text
    assert saved.json()["preferences"]["role"] == "founder"
    _reset_onboarding()


def test_new_user_has_empty_onboarding():
    _restore_local()
    _reset_onboarding()
    body = client.get("/api/onboarding", headers=OWNER).json()
    assert body["onboarding_completed"] is False
    assert body["preferences"]["role"] == ""
    assert body["preferences"]["interests"] == []
    assert {item["id"] for item in body["catalog"]["platforms"]} >= {"x", "linkedin", "instagram", "tiktok"}


def test_save_and_complete_onboarding_persists():
    _restore_local()
    _reset_onboarding()
    saved = client.put("/api/onboarding", headers=OWNER, json=COMPLETE)
    assert saved.status_code == 200, saved.text
    body = saved.json()
    assert body["onboarding_completed"] is True
    assert body["onboarding_completed_at"]
    assert body["preferences"]["role"] == "solo_creator"
    assert body["preferences"]["platforms"] == ["x", "linkedin", "instagram"]
    again = client.get("/api/onboarding", headers=OWNER).json()
    assert again["onboarding_completed"] is True
    assert again["preferences"]["goals"] == ["grow_audience", "save_time_ai"]
    me = client.get("/api/me", headers=OWNER).json()
    assert me["onboarding_completed"] is True


def test_complete_rejects_missing_required_fields():
    _restore_local()
    _reset_onboarding()
    r = client.put("/api/onboarding", headers=OWNER, json={"role": "founder", "complete": True})
    assert r.status_code == 422, r.text
    assert "interests" in r.json()["detail"]


def test_unknown_interest_is_rejected():
    _restore_local()
    r = client.put("/api/onboarding", headers=OWNER, json={"interests": ["not_a_topic"]})
    assert r.status_code == 422, r.text


def test_unpaid_non_admin_needs_checkout_before_onboarding():
    _restore_local()
    _reset_onboarding()
    _set_subscription(None)
    billing = client.get("/api/billing", headers=OWNER).json()
    assert billing["needs_checkout"] is True
    assert billing["onboarding_completed"] is False
    assert billing["needs_onboarding"] is False


def test_paid_non_admin_needs_onboarding_until_saved():
    _restore_local()
    _reset_onboarding()
    _set_subscription("sub_onboarding_paid")
    try:
        billing = client.get("/api/billing", headers=OWNER).json()
        assert billing["needs_checkout"] is False
        assert billing["needs_onboarding"] is True
        assert billing["onboarding_completed"] is False
        saved = client.put("/api/onboarding", headers=OWNER, json=COMPLETE)
        assert saved.status_code == 200, saved.text
        billing = client.get("/api/billing", headers=OWNER).json()
        assert billing["onboarding_completed"] is True
        assert billing["needs_onboarding"] is False
        me = client.get("/api/me", headers=OWNER).json()
        assert me["needs_onboarding"] is False
    finally:
        _set_subscription(None)
        _reset_onboarding()


def test_returning_paid_user_stays_onboarded_after_edit():
    _restore_local()
    _set_subscription("sub_onboarding_return")
    try:
        client.put("/api/onboarding", headers=OWNER, json=COMPLETE)
        edited = client.put(
            "/api/onboarding",
            headers=OWNER,
            json={**COMPLETE, "tone": "witty", "complete": False},
        )
        assert edited.status_code == 200, edited.text
        assert edited.json()["onboarding_completed"] is True
        assert edited.json()["preferences"]["tone"] == "witty"
        billing = client.get("/api/billing", headers=OWNER).json()
        assert billing["needs_onboarding"] is False
    finally:
        _set_subscription(None)
        _reset_onboarding()


def test_workspace_apis_do_not_echo_ticked_onboarding_preferences():
    _restore_local()
    _set_subscription("sub_onboarding_hidden")
    try:
        saved = client.put("/api/onboarding", headers=OWNER, json=COMPLETE)
        assert saved.status_code == 200, saved.text
        for path in ("/api/channels", "/api/platforms", "/api/overview", "/api/me", "/api/billing", "/api/voice"):
            response = client.get(path, headers=OWNER)
            assert response.status_code == 200, f"{path}: {response.text}"
            blob = response.text
            assert "solo_creator" not in blob, path
            assert "tech_ai" not in blob, path
            assert "marketing_growth" not in blob, path
            assert "grow_audience" not in blob, path
            assert "few_times_week" not in blob, path
            assert '"preferences"' not in blob, path
        settings = client.get("/api/onboarding", headers=OWNER).json()
        assert settings["preferences"]["role"] == "solo_creator"
        assert settings["preferences"]["platforms"] == ["x", "linkedin", "instagram"]
    finally:
        _set_subscription(None)
        _reset_onboarding()


def test_admin_emails_are_not_blocked_by_onboarding():
    try:
        _reset_onboarding()
        _set_subscription(None)
        for email in ADMIN_EMAILS:
            _set_email(email)
            billing = client.get("/api/billing", headers=OWNER).json()
            assert billing["is_admin"] is True, email
            assert billing["needs_checkout"] is False, email
            assert billing["needs_onboarding"] is False, email
            me = client.get("/api/me", headers=OWNER).json()
            assert me["is_admin"] is True, email
            assert me["needs_onboarding"] is False, email
        extra = "ops.admin@example.com"
        os.environ["ADMIN_EMAILS"] = extra
        try:
            _set_email(extra)
            billing = client.get("/api/billing", headers=OWNER).json()
            assert billing["is_admin"] is True
            assert billing["needs_onboarding"] is False
        finally:
            os.environ.pop("ADMIN_EMAILS", None)
        preview = client.get("/api/onboarding", headers=OWNER)
        assert preview.status_code == 200, preview.text
    finally:
        _restore_local()
        _set_subscription(None)
        _reset_onboarding()
