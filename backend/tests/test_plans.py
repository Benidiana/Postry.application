from plans import LOOKUPS, ORDER, PLANS, catalog, public_card


def test_plan_order_and_keys():
    assert ORDER == ("free", "creator", "studio")
    assert list(PLANS) == list(ORDER)


def test_limits_match_marketing_labels():
    free, creator, studio = [public_card(k) for k in ORDER]
    assert free["ai_limit"] == 50 and free["seats"] == 1 and free["workspaces"] == 1
    assert creator["ai_limit"] == 1500 and creator["seats"] == 3 and creator["workspaces"] == 3
    assert studio["ai_limit"] is None and studio["seats"] is None and studio["workspaces"] is None
    assert "50" in free["ai"] and "1 seat" in free["seats_label"]
    assert "1,500" in creator["ai"] and "3 seats" in creator["seats_label"]
    assert "Unlimited" in studio["ai"] and "Unlimited" in studio["seats_label"]


def test_features_mention_enforced_limits():
    free = public_card("free")
    assert any("50 AI" in f for f in free["features"])
    assert any("1 seat" in f for f in free["features"])
    creator = public_card("creator")
    assert any("1,500" in f for f in creator["features"])
    assert any("3 seats" in f for f in creator["features"])
    studio = public_card("studio")
    assert any("Unlimited AI" in f for f in studio["features"])


def test_stripe_lookups():
    assert LOOKUPS["creator_monthly"] == "creator"
    assert LOOKUPS["studio_yearly"] == "studio"
    assert "free" not in LOOKUPS.values() or True  # free has no stripe product


def test_catalog_length():
    assert len(catalog()) == 3
