"""Approval tests for the free AI Feed package (source assertions)."""
import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[2]


def read(p):
    return (ROOT / p).read_text()


def test_fields_include_main_fields():
    src = read("backend/feed_ai.py")
    for label in ("AI", "Automobile Industry", "Medicine", "Engineering", "Energy & Climate"):
        assert label in src
    onb = read("backend/onboarding.py")
    assert '"automobile"' in onb and '"medicine"' in onb


def test_free_no_credit_reservation():
    src = read("backend/feed_ai.py")
    assert "usage_ledger" not in src
    assert "reserve" not in src
    assert "feed_reports" in src  # cached daily/weekly, one AI call each


def test_daily_weekly_career_routes():
    src = read("backend/routes/feed.py")
    for route in ("/feed/today", "/feed/weekly", "regenerate"):
        assert route in src
    feed = read("backend/feed_ai.py")
    for key in ("briefing", "trends", "career_plan", "courses", "next_30_days", "keep_up", "upgrade"):
        assert key in feed


def test_frontend_tabs_and_filters():
    src = read("frontend/src/pages/Feed.jsx")
    for text in ("Today", "Weekly trends", "Career plan", "My Feed", "Morning briefing",
                 "Relevant courses to take", "Your posts", "Free AI"):
        assert text in src
    lib = read("frontend/src/lib/onboarding.js")
    assert "Automobile Industry" in lib and "Medicine" in lib


def test_default_stream_is_muse_feed_concept():
    # No filter set = personal stream from interests + Feed prompt.
    feed = read("backend/feed_ai.py")
    assert "get_feed_prompt" in feed and "set_feed_prompt" in feed
    assert "feed_prefs" in feed
    routes = read("backend/routes/feed.py")
    assert "/feed/prompt" in routes and "field" in routes  # filters kept
    src = read("frontend/src/pages/Feed.jsx")
    assert "Your Feed prompt" in src and "feed-save" in src and "feed-dismiss" in src


def test_image_and_video_news_cards():
    feed = read("backend/feed_ai.py")
    for text in ("og:image", "og:video", "image_url", "video_url", "embed_url",
                 "_enrich_media", "_unit_media", '"lead"'):
        assert text in feed, text
    src = read("frontend/src/pages/Feed.jsx")
    for text in ("CardMedia", "<video", "<iframe", "Play video", "media.image_url"):
        assert text in src, text


def test_no_italic_no_gold():
    src = read("frontend/src/pages/Feed.jsx").lower()
    assert "italic" not in src and "gold" not in src


def test_filters_professionally_grouped():
    groups = ("Technology & Science", "Business & Money", "Health & Life",
              "Industry & World", "Creative & Culture")
    src = read("frontend/src/pages/Feed.jsx")
    for g in groups:
        assert g in src, g
    for text in ("Filter by field", "Clear filter", "aria-pressed", "FIELD_GROUPS",
                 "No filter — written from your interests"):
        assert text in src, text
    feed = read("backend/feed_ai.py")
    assert feed.count('"group": "') == 20  # every field in exactly one group
    assert "FIELD_GROUPS" in feed and '"field_groups"' in feed
    lib = read("frontend/src/lib/onboarding.js")
    assert "ONBOARDING_INTEREST_GROUPS" in lib
    for g in groups:
        assert g in lib and g in feed


def test_filters_tiny_collapsible_feed_first():
    # Beni, 24 Dec: filters take a very tiny space, Feed visible at once.
    src = read("frontend/src/pages/Feed.jsx")
    assert "useState(false)" in src and "filtersOpen" in src  # collapsed by default
    assert 'aria-expanded={filtersOpen}' in src
    assert 'data-testid="feed-filter-toggle"' in src
    assert "chooseField" in src and "setFiltersOpen(false)" in src  # picking closes it
    assert "{filtersOpen && (" in src  # grouped panel only when opened
