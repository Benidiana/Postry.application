from plans import ALIASES, DEFAULT_PLAN, LOOKUPS, ORDER, PLANS, catalog, normalize, public_card, trial_of
from routes.billing import workspace_eligible_for_trial, workspace_needs_checkout


def test_plan_order_and_keys():
    assert ORDER == ("starter", "pro", "team")
    assert list(PLANS) == list(ORDER)
    assert DEFAULT_PLAN == "starter"


def test_postel_prices_on_paid_tiers():
    starter, pro, team = [public_card(k) for k in ORDER]
    assert starter["monthly"] == 18 and starter["yearly"] == 14
    assert starter["freemium"] is False
    assert pro["monthly"] == 49 and pro["yearly"] == 39
    assert team["monthly"] == 99 and team["yearly"] == 79
    # Yearly ≈ 20% off monthly for the -20% badge
    for card in (starter, pro, team):
        off = (card["monthly"] - card["yearly"]) / card["monthly"]
        assert 0.18 <= off <= 0.23, card


def test_limits_match_postel_shape():
    starter, pro, team = [public_card(k) for k in ORDER]
    assert starter["ai_limit"] == 300 and starter["seats"] == 1 and starter["byo_ai"] is False
    assert starter["posts"] == 30
    assert pro["ai_limit"] == 1000 and pro["seats"] == 3 and pro["byo_ai"] is True
    assert pro["posts"] == 100
    assert team["ai_limit"] is None and team["seats"] is None
    assert starter["handover"] is False and pro["handover"] is False and team["handover"] is False
    assert starter["copilot"] is False and pro["copilot"] is False and team["copilot"] is False
    assert starter["assist_turns"] == 20 and starter["assist_accounts"] == 1
    assert pro["assist_turns"] == 200 and pro["assist_accounts"] == 1
    assert team["assist_turns"] == 500 and team["assist_accounts"] is None
    assert team["posts"] is None
    assert "Unlimited" in team["ai"]
    assert "Unlimited" in team["seats_label"]


def test_aliases_normalize_legacy_keys():
    assert normalize("free") == "starter"
    assert normalize("creator") == "pro"
    assert normalize("studio") == "team"
    assert normalize("agency") == "team"
    assert ALIASES["free"] == "starter"


def test_stripe_price_amounts():
    from routes.billing import PRODUCT_TAX_CODE, _stripe_dict, price_spec
    import stripe
    assert PRODUCT_TAX_CODE == "txcd_10103001"
    session = stripe.checkout.Session.construct_from(
        {"id": "cs_test", "object": "checkout.session", "payment_status": "paid"},
        "rk_test",
    )
    assert _stripe_dict(session)["payment_status"] == "paid"
    assert price_spec("starter_monthly") == {"lookup_key": "starter_monthly", "name": "Postry Starter", "unit_amount": 1800, "interval": "month"}
    assert price_spec("starter_yearly")["unit_amount"] == 16800
    assert price_spec("pro_yearly")["unit_amount"] == 46800
    assert price_spec("team_monthly")["unit_amount"] == 9900
    assert price_spec("team_yearly")["interval"] == "year"


def test_stripe_lookups():
    assert LOOKUPS["starter_monthly"] == "starter"
    assert LOOKUPS["starter_yearly"] == "starter"
    assert LOOKUPS["pro_monthly"] == "pro"
    assert LOOKUPS["team_yearly"] == "team"
    assert LOOKUPS["agency_monthly"] == "team"  # legacy → team
    assert LOOKUPS["creator_monthly"] == "pro"  # legacy
    assert LOOKUPS["studio_yearly"] == "team"


def test_catalog_length():
    assert len(catalog()) == 3


def test_starter_and_pro_have_dollar_trial():
    for key in ("starter", "pro"):
        t = trial_of(key)
        assert t and t["days"] == 8 and t["amount_cents"] == 100
        assert public_card(key)["trial"]["days"] == 8
    assert trial_of("team") is None


def test_trial_eligibility_once_per_workspace():
    assert workspace_eligible_for_trial({}, "starter") is True
    assert workspace_eligible_for_trial({}, "pro") is True
    assert workspace_eligible_for_trial({}, "team") is False
    assert workspace_eligible_for_trial({"trial_used": True}, "starter") is False
    assert workspace_eligible_for_trial({"stripe_subscription_id": "sub_x"}, "pro") is False


def test_unpaid_non_admin_workspaces_need_checkout():
    assert workspace_needs_checkout({}, admin=False) is True
    assert workspace_needs_checkout({"plan": "starter"}, admin=False) is True
    assert workspace_needs_checkout({"stripe_subscription_id": "sub_x"}, admin=False) is False
    assert workspace_needs_checkout({}, admin=True) is False
    assert workspace_needs_checkout({"stripe_subscription_id": "sub_x"}, admin=True) is False
