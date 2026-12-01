import base64
import hashlib

import requests

from x_api import authorize_url, code_challenge, media_category, pkce_verifier, post_tweet, upload_media


def test_pkce_is_s256():
    verifier = pkce_verifier()
    assert 43 <= len(verifier) <= 128
    challenge = code_challenge(verifier)
    expect = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    assert challenge == expect
    assert "=" not in challenge


def test_authorize_url_uses_s256(monkeypatch):
    monkeypatch.setenv("X_CLIENT_ID", "cid")
    monkeypatch.setenv("X_CLIENT_SECRET", "sec")
    verifier = "a" * 43
    url = authorize_url("https://app.example/api/oauth/x/callback", "state1", verifier)
    assert "code_challenge_method=S256" in url
    assert "code_verifier" not in url
    assert "client_id=cid" in url
    assert "tweet.write" in url
    assert "media.write" in url
    assert verifier not in url


def test_media_category():
    assert media_category("image/jpeg") == "tweet_image"
    assert media_category("image/gif") == "tweet_gif"
    assert media_category("video/mp4", "video") == "tweet_video"


def test_post_tweet_includes_media(monkeypatch):
    captured = {}

    class FakeResponse:
        status_code = 201

        def json(self):
            return {"data": {"id": "42"}}

    def fake_post(url, json=None, headers=None, timeout=20):
        captured["url"] = url
        captured["json"] = json
        return FakeResponse()

    monkeypatch.setattr(requests, "post", fake_post)
    assert post_tweet("tok", "hello", ["99"]) == "42"
    assert captured["json"] == {"text": "hello", "media": {"media_ids": ["99"]}}


def test_upload_media_chunked(monkeypatch):
    calls = []

    class FakeResponse:
        def __init__(self, status_code=200, body=None):
            self.status_code = status_code
            self._body = body or {}
            self.content = b"{}" if body is not None else b""

        def json(self):
            return self._body

    def fake_post(url, headers=None, json=None, data=None, files=None, timeout=30):
        calls.append({"url": url, "json": json, "data": data, "files": bool(files)})
        if url.endswith("/initialize"):
            return FakeResponse(201, {"data": {"id": "media1"}})
        return FakeResponse(200, {"data": {}})

    monkeypatch.setattr(requests, "post", fake_post)
    assert upload_media("tok", b"abc", "image/png") == "media1"
    assert any(c["url"].endswith("/initialize") for c in calls)
    assert any("/append" in c["url"] for c in calls)
    assert any(c["url"].endswith("/finalize") for c in calls)
