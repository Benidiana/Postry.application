"""Instagram connect fix: authorize params, token exchange, setup guidance.

Run directly: python3 backend/approval_tests/test_instagram_connect.py
"""
import os
import pathlib
import sys
import types

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
os.environ["INSTAGRAM_CLIENT_ID"] = "ig-app-id"
os.environ["INSTAGRAM_CLIENT_SECRET"] = "ig-app-secret"

import instagram_api  # noqa: E402


class FakeResponse:
    def __init__(self, status_code, body):
        self.status_code = status_code
        self._body = body

    def json(self):
        return self._body


def test_authorize_params_comma_scope_and_force_reauth():
    params = instagram_api.authorize_params(
        "https://postry.onrender.com/api/oauth/instagram/callback", "state123"
    )
    assert params["client_id"] == "ig-app-id"
    assert params["response_type"] == "code"
    assert params["scope"] == (
        "instagram_business_basic,instagram_business_content_publish,"
        "instagram_business_manage_comments"
    ), params["scope"]
    assert params["force_reauth"] == "true"
    url = instagram_api.authorize_url(params["redirect_uri"], "state123")
    assert url.startswith("https://www.instagram.com/oauth/authorize?")
    assert "instagram_business_basic%2Cinstagram_business_content_publish" in url


def test_exchange_code_returns_long_lived_token():
    calls = []

    def fake_post(url, data=None, timeout=None):
        calls.append(("post", url, data))
        return FakeResponse(200, {"data": [{"access_token": "short", "user_id": 42}]})

    def fake_get(url, params=None, timeout=None):
        calls.append(("get", url, params))
        return FakeResponse(200, {"access_token": "long", "expires_in": 5184000})

    instagram_api.requests = types.SimpleNamespace(post=fake_post, get=fake_get)
    tok = instagram_api.exchange_code("code1", "https://postry.onrender.com/api/oauth/instagram/callback")
    assert tok["access_token"] == "long"
    assert tok["expires_in"] == 5184000
    assert calls[0][2]["grant_type"] == "authorization_code"
    assert calls[1][2]["grant_type"] == "ig_exchange_token"


def test_exchange_code_fails_visibly_if_long_lived_exchange_fails():
    instagram_api.requests = types.SimpleNamespace(
        post=lambda url, data=None, timeout=None: FakeResponse(200, {"access_token": "short"}),
        get=lambda url, params=None, timeout=None: FakeResponse(
            400, {"error": {"message": "Invalid OAuth access token"}}
        ),
    )
    try:
        instagram_api.exchange_code("code1", "https://postry.onrender.com/api/oauth/instagram/callback")
    except ValueError as exc:
        assert "Invalid OAuth access token" in str(exc)
    else:
        raise AssertionError("short-lived token must not be kept silently")


def test_setup_dialog_has_instagram_specific_steps():
    text = (ROOT / "frontend/src/components/channels/ConnectDialogs.jsx").read_text()
    for needle in [
        "instagram-setup-steps",
        "Instagram App ID",
        "not the Meta App ID/Secret",
        "Creator or Business",
        "Instagram Testers",
        "Tester invites",
        "Advanced Access",
        "Business Verification",
    ]:
        assert needle in text, needle
    assert "publish text to ${platform.name}" in text  # generic copy kept for others


def test_platforms_redirect_override_and_whitespace_config():
    text = (ROOT / "backend/platforms.py").read_text()
    assert "INSTAGRAM_REDIRECT_URI" in text
    assert '.strip() for v in PLATFORMS[key]["env"]' in text


def test_oauth_state_expiry_and_error_logging():
    text = (ROOT / "backend/routes/social.py").read_text()
    assert "oauth state expired" in text
    assert "timedelta(minutes=15)" in text
    assert "oauth callback error for %s: %s" in text


if __name__ == "__main__":
    for name, fn in sorted(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
    print("all instagram-connect tests passed")
