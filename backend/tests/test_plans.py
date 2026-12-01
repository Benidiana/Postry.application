from plans import LOOKUPS, ORDER, PLANS, catalog, public_card


def test_plan_order_and_keys():
    assert ORDER == ("free", "creator", "studio")
    assert list(PLANS) == list(ORDER)


def test_limits_are_deliverable():
    free, creator, studio = [public_card(k) for k in ORDER]
    assert free["ai_limit"] == 50 and free["image_limit"] == 0 and free["seats"] == 1
    assert creator["ai_limit"] == 1500 and creator["image_limit"] == 40 and creator["byo_ai"] is True
    assert studio["ai_limit"] == 25000 and studio["image_limit"] == 200
    assert studio["ai_limit"] is not None  # no fake unlimited hosted AI
    assert "Unlimited AI" not in studio["ai"]
    assert "25,000" in studio["ai"]
    assert "No hosted image" in free["images"]


def test_features_are_benefits_not_duplicate_meters():
    """Limit numbers live on ai/images labels; feature bullets stay product-facing."""
    free = public_card("free")
    assert any("Ask Postry" in f for f in free["features"])
    assert not any("50 AI" in f for f in free["features"])
    creator = public_card("creator")
    assert any("Google AI key" in f for f in creator["features"])
    studio = public_card("studio")
    assert any("BYO" in f or "own Google AI key" in f for f in studio["features"])
    assert any("audit log" in f for f in studio["features"])


def test_stripe_lookups():
    assert LOOKUPS["creator_monthly"] == "creator"
    assert LOOKUPS["studio_yearly"] == "studio"


def test_catalog_length():
    assert len(catalog()) == 3
