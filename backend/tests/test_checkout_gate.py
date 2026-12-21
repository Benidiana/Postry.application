"""Signup checkout gating: unpaid non-admins must start Stripe Checkout; admins bypass."""
import os
from types import SimpleNamespace

os.environ["POSTRY_DEV_AUTH"] = "1"
os.environ.pop("MONGO_URL", None)
os.environ.pop("CLERK_SECRET_KEY", None)
os.environ.pop("CLERK_PUBLISHABLE_KEY", None)
os.environ.setdefault("DB_NAME", "postry_checkout_gate_test")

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


def test_unpaid_billing_does_not_open_stripe_checkout(monkeypatch):
    """Reading billing for an unpaid account must not start a default Checkout Session."""
    _restore_local()
    _set_subscription(None)
    created = {"called": False}

    def fake_create(**kwargs):
        created["called"] = True
        raise AssertionError("billing read must not create a Checkout Session")

    monkeypatch.setattr("routes.billing.stripe.checkout.Session.create", fake_create)
    billing = client.get("/api/billing", headers=OWNER)
    assert billing.status_code == 200, billing.text
    body = billing.json()
    assert body["is_admin"] is False
    assert body["needs_checkout"] is True
    assert body["has_subscription"] is False
    assert "checkout_url" not in body
    assert created["called"] is False


def test_checkout_requires_an_explicit_plan():
    _restore_local()
    r = client.post(
        "/api/payments/checkout",
        headers=OWNER,
        json={"origin_url": "https://postry.onrender.com"},
    )
    assert r.status_code == 422, r.text


def test_chosen_plan_checkout_starts_that_price(monkeypatch):
    """A signed-in owner who picked Pro yearly gets that Checkout Session, not a default."""
    _restore_local()
    _set_subscription(None)
    monkeypatch.setenv("STRIPE_SECRET_KEY", "sk_test_checkout_gate")
    created = {}

    async def fake_plan_price(lookup_key):
        created["lookup_key"] = lookup_key
        return SimpleNamespace(id="price_pro_year", unit_amount=46800, currency="usd", product="prod_pro")

    async def fake_trial_fee():
        return SimpleNamespace(id="price_trial", unit_amount=100, currency="usd", product="prod_trial")

    def fake_create(**kwargs):
        created["kwargs"] = kwargs
        return SimpleNamespace(id="cs_test_pro_year", url="https://checkout.stripe.com/c/pay/cs_test_pro_year")

    monkeypatch.setattr("routes.billing.ensure_plan_price", fake_plan_price)
    monkeypatch.setattr("routes.billing.ensure_trial_fee_price", fake_trial_fee)
    monkeypatch.setattr("routes.billing.stripe.checkout.Session.create", fake_create)

    r = client.post(
        "/api/payments/checkout",
        headers=OWNER,
        json={"lookup_key": "pro_yearly", "origin_url": "https://postry.onrender.com"},
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["checkout_url"].startswith("https://checkout.stripe.com")
    assert created["lookup_key"] == "pro_yearly"
    assert "managed_payments" not in created["kwargs"]
    assert "automatic_tax" not in created["kwargs"]


def test_trialing_subscription_does_not_need_checkout():
    me = _set_subscription("sub_trialing")

    async def write():
        await db.workspaces.update_one(
            {"id": me["workspace_id"]},
            {"$set": {"on_trial": True, "stripe_subscription_id": "sub_trialing"}},
        )

    _run(write())
    try:
        body = client.get("/api/billing", headers=OWNER).json()
        assert body["has_subscription"] is True
        assert body["on_trial"] is True
        assert body["needs_checkout"] is False
    finally:
        _set_subscription(None)


def test_new_non_admin_workspace_needs_checkout_without_plan_params():
    _restore_local()
    _set_subscription(None)
    billing = client.get("/api/billing", headers=OWNER)
    assert billing.status_code == 200, billing.text
    body = billing.json()
    assert body["is_admin"] is False
    assert body["has_subscription"] is False
    assert body["needs_checkout"] is True
    assert body["trial_eligible"] is True
    assert body["plan"] == "starter"


def test_non_admin_with_subscription_does_not_need_checkout():
    _restore_local()
    _set_subscription("sub_live_paid")
    try:
        body = client.get("/api/billing", headers=OWNER).json()
        assert body["has_subscription"] is True
        assert body["needs_checkout"] is False
    finally:
        _set_subscription(None)


def test_admin_emails_bypass_checkout_gate():
    try:
        _set_subscription(None)
        for email in ADMIN_EMAILS:
            _set_email(email)
            body = client.get("/api/billing", headers=OWNER).json()
            assert body["is_admin"] is True, email
            assert body["needs_checkout"] is False, email
        extra = "ops.admin@example.com"
        os.environ["ADMIN_EMAILS"] = extra
        try:
            _set_email(extra)
            body = client.get("/api/billing", headers=OWNER).json()
            assert body["is_admin"] is True
            assert body["needs_checkout"] is False
        finally:
            os.environ.pop("ADMIN_EMAILS", None)
    finally:
        _restore_local()
        _set_subscription(None)


def test_checkout_without_stripe_returns_visible_error(monkeypatch):
    _restore_local()
    monkeypatch.delenv("STRIPE_SECRET_KEY", raising=False)
    r = client.post(
        "/api/payments/checkout",
        headers=OWNER,
        json={"lookup_key": "starter_monthly", "origin_url": "https://postry.onrender.com"},
    )
    assert r.status_code == 503, r.text
    assert "Billing is not configured" in r.json()["detail"]


def test_unknown_lookup_still_rejected():
    r = client.post(
        "/api/payments/checkout",
        headers=OWNER,
        json={"lookup_key": "gold_monthly", "origin_url": "https://postry.onrender.com"},
    )
    assert r.status_code in (422, 503)


def test_trial_checkout_creates_session_with_dollar_fee(monkeypatch):
    _restore_local()
    _set_subscription(None)
    monkeypatch.setenv("STRIPE_SECRET_KEY", "sk_test_checkout_gate")
    created = {}

    async def fake_plan_price(lookup_key):
        created["lookup_key"] = lookup_key
        return SimpleNamespace(id="price_plan", unit_amount=1800, currency="usd", product="prod_plan")

    async def fake_trial_fee():
        created["trial_fee"] = "postry_trial_fee_1"
        return SimpleNamespace(id="price_trial", unit_amount=100, currency="usd", product="prod_trial")

    def fake_create(**kwargs):
        created["kwargs"] = kwargs
        return SimpleNamespace(id="cs_test_gate", url="https://checkout.stripe.com/c/pay/cs_test_gate")

    monkeypatch.setattr("routes.billing.ensure_plan_price", fake_plan_price)
    monkeypatch.setattr("routes.billing.ensure_trial_fee_price", fake_trial_fee)
    monkeypatch.setattr("routes.billing.stripe.checkout.Session.create", fake_create)

    r = client.post(
        "/api/payments/checkout",
        headers=OWNER,
        json={"lookup_key": "starter_monthly", "origin_url": "https://postry.onrender.com"},
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["checkout_url"].startswith("https://checkout.stripe.com")
    assert body["trial"] is True
    assert created["lookup_key"] == "starter_monthly"
    assert created["trial_fee"] == "postry_trial_fee_1"
    prices = [item["price"] for item in created["kwargs"]["line_items"]]
    assert prices == ["price_plan", "price_trial"]
    assert created["kwargs"]["subscription_data"]["trial_period_days"] == 8
    assert created["kwargs"]["mode"] == "subscription"
    assert "managed_payments" not in created["kwargs"]
    assert "automatic_tax" not in created["kwargs"]
    assert "billing_address_collection" not in created["kwargs"]


def test_checkout_session_omits_vat_tax_flags(monkeypatch):
    """Kleinunternehmer §19 UStG: Checkout must charge the listed price with 0% VAT added."""
    _restore_local()
    _set_subscription(None)
    monkeypatch.setenv("STRIPE_SECRET_KEY", "sk_test_checkout_gate")
    created = {}

    async def fake_plan_price(lookup_key):
        created["lookup_key"] = lookup_key
        return SimpleNamespace(id="price_plan", unit_amount=1800, currency="usd", product="prod_plan")

    async def fake_trial_fee():
        created["trial_fee"] = "postry_trial_fee_1"
        return SimpleNamespace(id="price_trial", unit_amount=100, currency="usd", product="prod_trial")

    def fake_create(**kwargs):
        created["kwargs"] = kwargs
        return SimpleNamespace(id="cs_test_no_vat", url="https://checkout.stripe.com/c/pay/cs_test_no_vat")

    monkeypatch.setattr("routes.billing.ensure_plan_price", fake_plan_price)
    monkeypatch.setattr("routes.billing.ensure_trial_fee_price", fake_trial_fee)
    monkeypatch.setattr("routes.billing.stripe.checkout.Session.create", fake_create)

    r = client.post(
        "/api/payments/checkout",
        headers=OWNER,
        json={"lookup_key": "starter_monthly", "origin_url": "https://postry.onrender.com"},
    )
    assert r.status_code == 200, r.text
    assert created["lookup_key"] == "starter_monthly"
    assert created["trial_fee"] == "postry_trial_fee_1"
    kwargs = created["kwargs"]
    assert "managed_payments" not in kwargs
    assert "automatic_tax" not in kwargs
    assert "billing_address_collection" not in kwargs
    assert kwargs["mode"] == "subscription"
    assert [item["price"] for item in kwargs["line_items"]] == ["price_plan", "price_trial"]


def test_yearly_pro_lookup_is_accepted(monkeypatch):
    _restore_local()
    _set_subscription(None)
    monkeypatch.setenv("STRIPE_SECRET_KEY", "sk_test_checkout_gate")

    async def fake_plan_price(lookup_key):
        assert lookup_key == "pro_yearly"
        return SimpleNamespace(id="price_pro_year", unit_amount=46800, currency="usd", product="prod_pro")

    async def fake_trial_fee():
        return SimpleNamespace(id="price_trial", unit_amount=100, currency="usd", product="prod_trial")

    def fake_create(**kwargs):
        return SimpleNamespace(id="cs_test_year", url="https://checkout.stripe.com/c/pay/cs_test_year")

    monkeypatch.setattr("routes.billing.ensure_plan_price", fake_plan_price)
    monkeypatch.setattr("routes.billing.ensure_trial_fee_price", fake_trial_fee)
    monkeypatch.setattr("routes.billing.stripe.checkout.Session.create", fake_create)

    r = client.post(
        "/api/payments/checkout",
        headers=OWNER,
        json={"lookup_key": "pro_yearly", "origin_url": "https://postry.onrender.com"},
    )
    assert r.status_code == 200, r.text
    assert r.json()["checkout_url"].startswith("https://checkout.stripe.com")


def test_checkout_stripe_failure_returns_502(monkeypatch):
    _restore_local()
    _set_subscription(None)
    monkeypatch.setenv("STRIPE_SECRET_KEY", "sk_test_checkout_gate")

    async def fake_plan_price(lookup_key):
        return SimpleNamespace(id="price_plan", unit_amount=1800, currency="usd", product="prod_plan")

    async def fake_trial_fee():
        return SimpleNamespace(id="price_trial", unit_amount=100, currency="usd", product="prod_trial")

    def boom(**kwargs):
        import stripe
        raise stripe.error.APIConnectionError("stripe down")

    monkeypatch.setattr("routes.billing.ensure_plan_price", fake_plan_price)
    monkeypatch.setattr("routes.billing.ensure_trial_fee_price", fake_trial_fee)
    monkeypatch.setattr("routes.billing.stripe.checkout.Session.create", boom)

    r = client.post(
        "/api/payments/checkout",
        headers=OWNER,
        json={"lookup_key": "starter_yearly", "origin_url": "https://postry.onrender.com"},
    )
    assert r.status_code == 502, r.text
    assert "Stripe couldn't start checkout" in r.json()["detail"]


def test_live_mode_does_not_skip_checkout(monkeypatch):
    _restore_local()
    _set_subscription(None)
    monkeypatch.setenv("STRIPE_SECRET_KEY", "sk_live_checkout_gate")
    monkeypatch.setenv("STRIPE_MODE", "live")

    async def fake_plan_price(lookup_key):
        return SimpleNamespace(id="price_plan", unit_amount=1800, currency="usd", product="prod_plan")

    async def fake_trial_fee():
        return SimpleNamespace(id="price_trial", unit_amount=100, currency="usd", product="prod_trial")

    def fake_create(**kwargs):
        return SimpleNamespace(id="cs_live_gate", url="https://checkout.stripe.com/c/pay/cs_live_gate")

    monkeypatch.setattr("routes.billing.ensure_plan_price", fake_plan_price)
    monkeypatch.setattr("routes.billing.ensure_trial_fee_price", fake_trial_fee)
    monkeypatch.setattr("routes.billing.stripe.checkout.Session.create", fake_create)

    billing = client.get("/api/billing", headers=OWNER).json()
    assert billing["needs_checkout"] is True
    assert billing["test_mode"] is False
    r = client.post(
        "/api/payments/checkout",
        headers=OWNER,
        json={"lookup_key": "starter_monthly", "origin_url": "https://postry.onrender.com"},
    )
    assert r.status_code == 200, r.text
    assert r.json()["checkout_url"].startswith("https://checkout.stripe.com")
