from plans import LOOKUPS, ORDER, PLANS, catalog, public_card


def test_plan_order_and_keys():
    assert ORDER == ("free", "creator", "studio")
    assert list(PLANS) == list(ORDER)


def test_prices_undercut_postel_style():
    """Creator/Studio priced under typical Postel Pro/Team while staying paid."""
    free, creator, studio = [public_card(k) for k in ORDER]
    assert free["monthly"] == 0
    assert creator["monthly"] == 24 and creator["yearly"] == 16
    assert studio["monthly"] == 69 and studio["yearly"] == 48
    assert creator["monthly"] < 49  # under Postel Pro
    assert studio["monthly"] < 99  # under Postel Team


def test_limits_and_unlimited_on_studio():
    free, creator, studio = [public_card(k) for k in ORDER]
    assert free["ai_limit"] == 50 and free["image_limit"] == 0 and free["byo_ai"] is False
    assert creator["ai_limit"] == 1500 and creator["image_limit"] == 40 and creator["byo_ai"] is True
    assert studio["ai_limit"] is None  # unlimited hosted AI on Studio only
    assert "Unlimited AI" in studio["ai"]
    assert studio["image_limit"] == 200  # images stay capped for margin
    assert studio["seats"] is None and studio["workspaces"] is None


def test_features_mention_unlimited_on_studio():
    studio = public_card("studio")
    assert any("Unlimited hosted AI" in f for f in studio["features"])
    creator = public_card("creator")
    assert any("Google AI key" in f for f in creator["features"])


def test_stripe_lookups():
    assert LOOKUPS["creator_monthly"] == "creator"
    assert LOOKUPS["studio_yearly"] == "studio"


def test_catalog_length():
    assert len(catalog()) == 3
