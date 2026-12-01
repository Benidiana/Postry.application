from plans import ALIASES, DEFAULT_PLAN, LOOKUPS, ORDER, PLANS, catalog, normalize, public_card, trial_of
from routes.billing import workspace_eligible_for_trial


def test_plan_order_and_keys():
    assert ORDER == ("starter", "pro", "team", "agency")
    assert list(PLANS) == list(ORDER)
    assert DEFAULT_PLAN == "starter"


def test_postel_prices_on_paid_tiers():
    starter, pro, team, agency = [public_card(k) for k in ORDER]
    assert starter["monthly"] == 18 and starter["yearly"] == 19
    assert starter["freemium"] is False
    assert pro["monthly"] == 49 and pro["yearly"] == 29
    assert team["monthly"] == 99 and team["yearly"] == 79
    assert agency["monthly"] == 199 and agency["yearly"] == 159


def test_limits_match_postel_shape():
    starter, pro, team, agency = [public_card(k) for k in ORDER]
    assert starter["ai_limit"] == 300 and starter["seats"] == 1 and starter["byo_ai"] is False
    assert pro["ai_limit"] == 1000 and pro["seats"] == 3 and pro["byo_ai"] is True
    assert team["ai_limit"] is None and team["seats"] == 5
    assert agency["ai_limit"] is None and agency["seats"] is None and agency["workspaces"] == 30
    assert "Unlimited" in team["ai"] and "Unlimited" in agency["ai"]


def test_aliases_normalize_legacy_keys():
    assert normalize("free") == "starter"
    assert normalize("creator") == "pro"
    assert normalize("studio") == "team"
    assert ALIASES["free"] == "starter"


def test_stripe_lookups():
    assert LOOKUPS["starter_monthly"] == "starter"
    assert LOOKUPS["starter_yearly"] == "starter"
    assert LOOKUPS["pro_monthly"] == "pro"
    assert LOOKUPS["team_yearly"] == "team"
    assert LOOKUPS["agency_monthly"] == "agency"
    assert LOOKUPS["creator_monthly"] == "pro"  # legacy
    assert LOOKUPS["studio_yearly"] == "team"


def test_catalog_length():
    assert len(catalog()) == 4


def test_starter_and_pro_have_dollar_trial():
    for key in ("starter", "pro"):
        t = trial_of(key)
        assert t and t["days"] == 10 and t["amount_cents"] == 100
        assert public_card(key)["trial"]["days"] == 10
    assert trial_of("team") is None and trial_of("agency") is None


def test_trial_eligibility_once_per_workspace():
    assert workspace_eligible_for_trial({}, "starter") is True
    assert workspace_eligible_for_trial({}, "pro") is True
    assert workspace_eligible_for_trial({}, "team") is False
    assert workspace_eligible_for_trial({"trial_used": True}, "starter") is False
    assert workspace_eligible_for_trial({"stripe_subscription_id": "sub_x"}, "pro") is False
