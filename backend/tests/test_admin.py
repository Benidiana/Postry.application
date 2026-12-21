"""Admin allowlist, plan bypass, and protected /api/admin routes."""
import os
from datetime import datetime, timezone

os.environ["POSTRY_DEV_AUTH"] = "1"
os.environ.pop("MONGO_URL", None)
os.environ.pop("CLERK_SECRET_KEY", None)
os.environ.pop("CLERK_PUBLISHABLE_KEY", None)
os.environ.setdefault("DB_NAME", "postry_admin_test")

from starlette.testclient import TestClient  # noqa: E402

from admin import DEFAULT_ADMIN_EMAILS, admin_emails, is_admin_email, normalize_email  # noqa: E402
from core import db, now_iso  # noqa: E402
from server import app  # noqa: E402

client = TestClient(app)
OWNER = {"Authorization": "Bearer dev", "X-Dev-Role": "owner"}
ADMIN_EMAILS = (
    "beni.diana@ymail.com",
    "benidiana4@gmail.com",
    "Info.tualainfinity@yahoo.com",
)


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


def test_allowlist_matches_three_admins_case_insensitively():
    assert normalize_email("  Info.tualainfinity@yahoo.com  ") == "info.tualainfinity@yahoo.com"
    for email in ADMIN_EMAILS:
        assert is_admin_email(email), email
        assert is_admin_email(email.upper()), email
        assert is_admin_email(f"  {email}  "), email
    assert is_admin_email("local@postry.dev") is False
    assert is_admin_email("not-an-admin@example.com") is False
    built_in = {item.lower() for item in DEFAULT_ADMIN_EMAILS}
    assert built_in <= set(admin_emails())


def test_admin_emails_env_merges_without_dropping_defaults(monkeypatch):
    monkeypatch.setenv("ADMIN_EMAILS", " Extra.Admin@Example.COM, ,other@postry.dev ")
    emails = set(admin_emails())
    assert "extra.admin@example.com" in emails
    assert "other@postry.dev" in emails
    assert "beni.diana@ymail.com" in emails


def test_non_admin_me_and_admin_api_forbidden():
    _restore_local()
    me = client.get("/api/me", headers=OWNER).json()
    assert me["is_admin"] is False
    billing = client.get("/api/billing", headers=OWNER).json()
    assert billing["is_admin"] is False
    for path in ("/api/admin/overview", "/api/admin/directory", "/api/admin/access"):
        denied = client.get(path, headers=OWNER)
        assert denied.status_code == 403, (path, denied.status_code, denied.text)


def test_unauthenticated_admin_api_is_401(monkeypatch):
    monkeypatch.setenv("POSTRY_DEV_AUTH", "0")
    monkeypatch.setenv("CLERK_SECRET_KEY", "sk_test_admin_gate")
    for path in ("/api/admin/overview", "/api/admin/directory", "/api/admin/access"):
        denied = client.get(path)
        assert denied.status_code == 401, (path, denied.status_code, denied.text)


def test_non_admin_still_hits_plan_gates():
    _restore_local()
    invite = client.post("/api/workspace/invites", headers=OWNER, json={"email": "seat-limit@example.com", "role": "editor"})
    assert invite.status_code == 402, invite.text
    extra = client.post("/api/workspaces", headers=OWNER, json={"name": "Second brand"})
    assert extra.status_code == 402, extra.text
    byo = client.put("/api/workspace/google-ai-key", headers=OWNER, json={"api_key": "AIzaSyAdminTestKeyValue123456"})
    assert byo.status_code == 402, byo.text
    registry = client.get("/api/accounts", headers=OWNER).json()
    account = next(a for a in registry["accounts"] if a.get("platform") == "linkedin")
    copilot = client.put(
        f"/api/accounts/{account['id']}/settings",
        headers=OWNER,
        json={"autonomy": "copilot", "guardrails": {}},
    )
    assert copilot.status_code == 402, copilot.text
    handover = client.put(
        f"/api/accounts/{account['id']}/settings",
        headers=OWNER,
        json={"autonomy": "handover", "guardrails": {}},
    )
    assert handover.status_code == 402, handover.text

    me = client.get("/api/me", headers=OWNER).json()
    ids = [f"TEST_admin_quota_{i}" for i in range(300)]

    async def fill():
        await db.ai_usage.delete_many({"id": {"$in": ids}})
        await db.ai_usage.insert_many([
            {"id": i, "workspace_id": me["workspace_id"], "kind": "TEST_admin_quota", "created_at": datetime.now(timezone.utc).isoformat()}
            for i in ids
        ])

    _run(fill())
    quota = client.post("/api/ai/weekly", headers=OWNER, json={"platform": "x"})
    assert quota.status_code == 402, quota.text

    async def clear():
        await db.ai_usage.delete_many({"id": {"$in": ids}})

    _run(clear())


def test_each_admin_email_bypasses_plan_gates_and_opens_admin_api():
    try:
        for email in ADMIN_EMAILS:
            _set_email(email)
            me = client.get("/api/me", headers=OWNER).json()
            assert me["is_admin"] is True, email
            assert me["email"] == email
            billing = client.get("/api/billing", headers=OWNER).json()
            assert billing["is_admin"] is True, email
            assert billing["ai_limit"] is None
            assert billing["image_limit"] is None
            assert billing["seats"] is None
            assert billing["workspaces"] is None
            assert billing["byo_ai"] is True
            assert billing["trial_eligible"] is False

            invite = client.post(
                "/api/workspace/invites",
                headers=OWNER,
                json={"email": f"admin-seat-{normalize_email(email)}", "role": "editor"},
            )
            assert invite.status_code == 200, (email, invite.text)

            extra = client.post("/api/workspaces", headers=OWNER, json={"name": f"Admin {email}"})
            assert extra.status_code == 200, (email, extra.text)

            byo = client.put("/api/workspace/google-ai-key", headers=OWNER, json={"api_key": "AIzaSyAdminTestKeyValue123456"})
            assert byo.status_code == 200, (email, byo.text)

            registry = client.get("/api/accounts", headers=OWNER).json()
            assert registry["entitlements"]["copilot"] is True
            assert registry["entitlements"]["handover"] is True
            assert registry["entitlements"]["assist_turns"] is None
            account = next(a for a in registry["accounts"] if a.get("platform") == "linkedin")
            copilot = client.put(
                f"/api/accounts/{account['id']}/settings",
                headers=OWNER,
                json={"autonomy": "copilot", "guardrails": {}},
            )
            assert copilot.status_code == 200, (email, copilot.text)

            overview = client.get("/api/admin/overview", headers=OWNER)
            assert overview.status_code == 200, overview.text
            body = overview.json()
            assert body["users"] >= 1
            assert "plans" in body
            access = client.get("/api/admin/access", headers=OWNER).json()
            assert access["full_feature_access"] is True
            assert "info.tualainfinity@yahoo.com" in access["emails"]
            directory = client.get("/api/admin/directory", headers=OWNER, params={"q": "admin"})
            assert directory.status_code == 200, directory.text

            me_now = client.get("/api/me", headers=OWNER).json()
            ids = [f"TEST_admin_ok_{normalize_email(email)}_{i}" for i in range(300)]

            async def fill():
                await db.ai_usage.delete_many({"id": {"$in": ids}})
                await db.ai_usage.insert_many([
                    {"id": i, "workspace_id": me_now["workspace_id"], "kind": "TEST_admin_ok", "created_at": now_iso()}
                    for i in ids
                ])

            _run(fill())
            quota = client.post("/api/ai/weekly", headers=OWNER, json={"platform": "x"})
            assert quota.status_code != 402, (email, quota.status_code, quota.text)

            async def clear():
                await db.ai_usage.delete_many({"id": {"$in": ids}})
                await db.workspaces.update_one({"id": me_now["workspace_id"]}, {"$unset": {"google_ai_api_key": ""}})

            _run(clear())
    finally:
        _restore_local()


def test_mixed_case_yahoo_admin_is_recognised():
    try:
        _set_email("  Info.tualainfinity@yahoo.com  ")
        me = client.get("/api/me", headers=OWNER).json()
        assert me["is_admin"] is True
        billing = client.get("/api/billing", headers=OWNER).json()
        assert billing["is_admin"] is True
        assert client.get("/api/admin/access", headers=OWNER).status_code == 200
    finally:
        _restore_local()
