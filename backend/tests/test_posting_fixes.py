"""Posting workflow fixes (30 Dec 2026 audit). All HTTP mocked."""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from unittest.mock import MagicMock, patch
import pytest

def resp(status=200, body=None, headers=None):
    r = MagicMock(); r.status_code = status; r.json.return_value = body or {}; r.headers = headers or {}
    return r

def test_linkedin_version_default_and_legacy_rejected(monkeypatch):
    import linkedin_api
    monkeypatch.delenv("LINKEDIN_API_VERSION", raising=False)
    assert linkedin_api._api_version() == "202611"
    monkeypatch.setenv("LINKEDIN_API_VERSION", "20241101")
    assert linkedin_api._api_version() == "202611"
    monkeypatch.setenv("LINKEDIN_API_VERSION", "202701")
    assert linkedin_api._api_version() == "202701"
    assert linkedin_api._headers("t")["X-Restli-Protocol-Version"] == "2.0.0"

def test_threads_wait_timeout():
    import threads_api
    with patch.object(threads_api.requests, "get", return_value=resp(200, {"status": "IN_PROGRESS"})), \
         patch.object(threads_api.time, "sleep", lambda s: None):
        with pytest.raises(TimeoutError):
            threads_api._wait_ready("c1", "tok", attempts=2)

def test_instagram_wait_timeout():
    import instagram_api
    with patch.object(instagram_api.requests, "get", return_value=resp(200, {"status_code": "IN_PROGRESS"})), \
         patch.object(instagram_api.time, "sleep", lambda s: None):
        with pytest.raises(TimeoutError):
            instagram_api._wait_ready("c1", "tok", attempts=2)

def test_tiktok_username_requested_and_fallback():
    import tiktok_api
    ok = resp(200, {"data": {"user": {"open_id": "o1", "display_name": "Beni", "username": "beni.real"}}, "error": {"code": "ok"}})
    with patch.object(tiktok_api.requests, "get", return_value=ok) as g:
        p = tiktok_api.fetch_profile("tok")
    assert "username" in g.call_args.kwargs["params"]["fields"]
    assert p["handle"] == "@beni.real"
    bad = resp(400, {"error": {"code": "invalid", "message": "field not allowed"}})
    basic = resp(200, {"data": {"user": {"open_id": "o1", "display_name": "Beni"}}, "error": {"code": "ok"}})
    with patch.object(tiktok_api.requests, "get", side_effect=[bad, basic]):
        assert tiktok_api.fetch_profile("tok")["external_id"] == "o1"

def test_facebook_refresh_refetches_page_token():
    import facebook_api
    assert "v21.0" in facebook_api.GRAPH
    with patch.object(facebook_api.requests, "get", side_effect=[
        resp(200, {"access_token": "user-tok", "expires_in": 100}),
        resp(200, {"data": [{"id": "42", "access_token": "page-tok"}]})]):
        assert facebook_api.refresh_token("old", "42")["access_token"] == "page-tok"
    with patch.object(facebook_api.requests, "get", side_effect=[
        resp(200, {"access_token": "user-tok"}), resp(200, {"data": []})]):
        with pytest.raises(PermissionError):
            facebook_api.refresh_token("old", "42")

def test_mastodon_media_poll_and_idempotency():
    import mastodon_api
    with patch.object(mastodon_api.requests, "post", return_value=resp(202, {"id": "m1"})), \
         patch.object(mastodon_api.requests, "get", return_value=resp(200, {"url": "https://x/m"})), \
         patch.object(mastodon_api.time, "sleep", lambda s: None):
        assert mastodon_api.upload_media("mastodon.social", "tok", b"x", "a.jpg", "image/jpeg") == "m1"
    with patch.object(mastodon_api.requests, "post", return_value=resp(200, {"url": "https://x/1"})) as p:
        mastodon_api.publish("mastodon.social", "tok", "hello", [])
    assert p.call_args.kwargs["headers"]["Idempotency-Key"]

def test_bluesky_image_embed_and_video_fails():
    import publisher
    session = {"did": "did:plc:1", "accessJwt": "jwt", "handle": "a.bsky.social"}
    blob = {"$type": "blob", "ref": {"$link": "bafy"}, "mimeType": "image/jpeg", "size": 3}
    with patch.object(publisher, "bluesky_session", return_value=session), \
         patch.object(publisher.requests, "post", side_effect=[resp(200, {"blob": blob}), resp(200, {"uri": "at://x"})]) as p:
        uri = publisher.bluesky_post("a", "pw", "hi", [{"kind": "image", "data": b"123", "content_type": "image/jpeg"}])
    assert uri == "at://x"
    record = p.call_args_list[1].kwargs["json"]["record"]
    assert record["embed"]["$type"] == "app.bsky.embed.images"
    with patch.object(publisher, "bluesky_session", return_value=session):
        with pytest.raises(ValueError):
            publisher.bluesky_post("a", "pw", "hi", [{"kind": "video", "data": b"x"}])
