import os

import requests

from oauth_connect import authorize_params, authorize_url, exchange_code, expiry_from_seconds, fetch_profile


def test_authorize_params_linkedin(monkeypatch):
    monkeypatch.setenv("LINKEDIN_CLIENT_ID", "li-id")
    params = authorize_params("linkedin", "https://app.example/api/oauth/linkedin/callback", "st")
    assert params["client_id"] == "li-id"
    assert "openid" in params["scope"]
    assert params["state"] == "st"
    url = authorize_url("linkedin", "https://app.example/api/oauth/linkedin/callback", "st")
    assert url.startswith("https://www.linkedin.com/oauth/v2/authorization?")


def test_authorize_params_youtube_offline(monkeypatch):
    monkeypatch.setenv("YOUTUBE_CLIENT_ID", "yt-id")
    params = authorize_params("youtube", "https://app.example/api/oauth/youtube/callback", "st")
    assert params["access_type"] == "offline"
    assert params["prompt"] == "consent"
    assert params["client_id"] == "yt-id"
    assert "youtube.upload" in params["scope"]
    assert "youtube.force-ssl" in params["scope"]
    assert params["state"] == "st"


def test_authorize_params_threads_includes_keyword_search(monkeypatch):
    monkeypatch.setenv("THREADS_APP_ID", "th-id")
    params = authorize_params("threads", "https://app.example/api/oauth/threads/callback", "st")
    scope = params["scope"]
    for needed in (
        "threads_basic",
        "threads_content_publish",
        "threads_manage_replies",
        "threads_read_replies",
        "threads_keyword_search",
    ):
        assert needed in scope
    url = authorize_url("threads", "https://app.example/api/oauth/threads/callback", "st")
    assert "threads_keyword_search" in url


def test_authorize_params_tiktok_uses_client_key(monkeypatch):
    monkeypatch.setenv("TIKTOK_CLIENT_KEY", "tt-key")
    params = authorize_params("tiktok", "https://app.example/api/oauth/tiktok/callback", "st")
    assert params["client_key"] == "tt-key"
    assert "client_id" not in params


def test_expiry_from_seconds():
    assert expiry_from_seconds(None) == ""
    assert "T" in expiry_from_seconds(3600)


def test_exchange_code_linkedin(monkeypatch):
    monkeypatch.setenv("LINKEDIN_CLIENT_ID", "li-id")
    monkeypatch.setenv("LINKEDIN_CLIENT_SECRET", "li-sec")

    class FakeResponse:
        status_code = 200

        def json(self):
            return {"access_token": "tok", "expires_in": 3600, "refresh_token": "ref"}

    def fake_post(url, data=None, timeout=25, headers=None, params=None):
        assert "accessToken" in url
        assert data["code"] == "abc"
        return FakeResponse()

    monkeypatch.setattr(requests, "post", fake_post)
    tok = exchange_code("linkedin", "abc", "https://app.example/api/oauth/linkedin/callback")
    assert tok["access_token"] == "tok"


def test_fetch_profile_linkedin(monkeypatch):
    class FakeResponse:
        status_code = 200

        def json(self):
            return {"sub": "urn:li:123", "name": "Ada Lovelace", "email": "ada@example.com", "picture": "https://img"}

    monkeypatch.setattr(requests, "get", lambda *a, **k: FakeResponse())
    profile = fetch_profile("linkedin", "tok")
    assert profile["display_name"] == "Ada Lovelace"
    assert profile["external_id"] == "urn:li:123"
    assert profile["handle"] == "ada@example.com"


def test_fetch_profile_instagram_login(monkeypatch):
    class FakeResponse:
        status_code = 200

        def json(self):
            return {
                "user_id": "ig1",
                "username": "studio",
                "name": "Studio IG",
                "profile_picture_url": "https://ig",
            }

    monkeypatch.setattr(requests, "get", lambda *a, **k: FakeResponse())
    profile = fetch_profile("instagram", "user-tok")
    assert profile["external_id"] == "ig1"
    assert profile["handle"] == "@studio"
    assert profile["avatar_url"] == "https://ig"
