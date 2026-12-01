from routes.public import demo_fallback


def test_demo_fallback_shapes_posts():
    out = demo_fallback("Lost a big client in week two. Asking what would make you look good helped.")
    assert out["linkedin"]
    assert len(out["x"]) <= 280
    assert 3 <= len(out["thread"]) <= 4
    assert all(isinstance(t, str) and t for t in out["thread"])
