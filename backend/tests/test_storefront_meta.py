from pathlib import Path

import pytest
from starlette.testclient import TestClient

from server import FRONTEND_BUILD, app

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / "frontend" / "public"
REQUIRED = (
    'name="description"',
    'property="og:title"',
    'property="og:description"',
    'property="og:image"',
    'property="og:url"',
    'property="og:type"',
    'name="twitter:card"',
    'name="twitter:title"',
    'name="twitter:description"',
    'name="twitter:image"',
    "<title>Postry</title>",
)


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def test_public_html_has_share_tags():
    for name in ("index.html", "welcome.html"):
        html = _read(PUBLIC / name)
        for token in REQUIRED:
            assert token in html, f"{name} missing {token}"
        assert "https://postry.onrender.com/og-image.png" in html
        assert 'twitter:card" content="summary_large_image"' in html


def test_welcome_has_workflow_showcase_and_trial():
    html = _read(PUBLIC / "welcome.html")
    assert 'id="workflow"' in html
    assert "Viral Library" in html
    assert "Brand Voice AI Writer" in html
    assert "Publishing Queue" in html
    assert "$1 / 8-day trial" in html
    assert "Start for $1" in html
    assert "og-image.png" in html
    assert "fake customer" not in html.lower()


def test_share_image_is_1200_by_630():
    image = PUBLIC / "og-image.png"
    assert image.is_file()
    data = image.read_bytes()
    assert data[:8] == b"\x89PNG\r\n\x1a\n"
    width = int.from_bytes(data[16:20], "big")
    height = int.from_bytes(data[20:24], "big")
    assert (width, height) == (1200, 630)


@pytest.mark.skipif(not (FRONTEND_BUILD / "index.html").is_file(), reason="frontend build missing")
def test_root_serves_share_tags_to_humans_and_crawlers():
    client = TestClient(app)
    human = client.get("/", headers={"user-agent": "Mozilla/5.0"})
    assert human.status_code == 200
    assert 'property="og:image"' in human.text
    assert 'name="twitter:card"' in human.text

    crawler = client.get("/", headers={"user-agent": "Twitterbot/1.0"})
    assert crawler.status_code == 200
    assert 'property="og:title"' in crawler.text
    assert "Viral Library" in crawler.text
    assert "$1 / 8-day trial" in crawler.text

    image = client.get("/og-image.png")
    assert image.status_code == 200
    assert image.headers["content-type"].startswith("image/")

    legal = client.get("/legal")
    assert legal.status_code == 200
    welcome = client.get("/welcome.html")
    assert welcome.status_code == 200
    assert 'id="workflow"' in welcome.text
