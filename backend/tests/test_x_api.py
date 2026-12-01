import base64
import hashlib

import requests

from x_api import (
    authorize_url,
    build_search_query,
    code_challenge,
    discover_publisher,
    is_handle_query,
    list_bookmarks,
    list_following_feed,
    list_liked,
    list_trending,
    media_category,
    parse_publisher,
    pkce_verifier,
    post_tweet,
    search_recent,
    upload_media,
)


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
    assert "bookmark.read" in url
    assert "like.read" in url
    assert "like.write" in url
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


def _timeline_body():
    return {
        "data": [{
            "id": "1001",
            "text": "A bookmarked launch thread",
            "author_id": "u1",
            "created_at": "2024-01-02T03:04:05.000Z",
            "public_metrics": {"impression_count": 12000, "like_count": 90, "retweet_count": 4, "quote_count": 1, "reply_count": 3},
            "attachments": {"media_keys": ["m1", "m2"]},
        }],
        "includes": {
            "users": [{"id": "u1", "name": "Nora", "username": "noravale", "public_metrics": {"followers_count": 4200}}],
            "media": [
                {"media_key": "m1", "type": "photo", "url": "https://example.com/a.jpg"},
                {"media_key": "m2", "type": "video", "preview_image_url": "https://example.com/p.jpg",
                 "variants": [{"content_type": "video/mp4", "bit_rate": 1000, "url": "https://example.com/a.mp4"}]},
            ],
        },
        "meta": {},
    }


def test_list_bookmarks_normalizes_media(monkeypatch):
    captured = {}

    class FakeResponse:
        status_code = 200

        def json(self):
            return _timeline_body()

    def fake_get(url, headers=None, params=None, timeout=30):
        captured["url"] = url
        captured["params"] = params
        return FakeResponse()

    monkeypatch.setattr(requests, "get", fake_get)
    posts = list_bookmarks("tok", "42", pages=1)
    assert captured["url"].endswith("/users/42/bookmarks")
    assert posts[0]["external_id"] == "1001"
    assert posts[0]["source"] == "x_bookmarks"
    assert posts[0]["author_handle"] == "@noravale"
    assert posts[0]["media"] == [
        {"kind": "image", "url": "https://example.com/a.jpg", "poster": ""},
        {"kind": "video", "url": "https://example.com/a.mp4", "poster": "https://example.com/p.jpg"},
    ]


def test_list_liked_path(monkeypatch):
    class FakeResponse:
        status_code = 200

        def json(self):
            return {"data": [], "meta": {}}

    def fake_get(url, headers=None, params=None, timeout=30):
        assert url.endswith("/users/99/liked_tweets")
        return FakeResponse()

    monkeypatch.setattr(requests, "get", fake_get)
    assert list_liked("tok", "99", pages=1) == []


def test_build_search_query():
    assert build_search_query("SaaS pricing") == "SaaS pricing -is:retweet"
    assert "OR" in build_search_query("", ["cold email", "pricing"])
    assert build_search_query("", []) == ""


def test_parse_publisher_and_handle_query():
    assert parse_publisher("@NoraVale") == "NoraVale"
    assert parse_publisher("from:theomarsh") == "theomarsh"
    assert parse_publisher("https://x.com/lenafisch") == "lenafisch"
    assert is_handle_query("@theomarsh")
    assert is_handle_query("from:theomarsh")
    assert not is_handle_query("cold email")


def test_list_following_and_search(monkeypatch):
    captured = []

    class FakeResponse:
        status_code = 200

        def json(self):
            return _timeline_body()

    def fake_get(url, headers=None, params=None, timeout=30):
        captured.append({"url": url, "params": params})
        return FakeResponse()

    monkeypatch.setattr(requests, "get", fake_get)
    following = list_following_feed("tok", "7", pages=1)
    assert captured[0]["url"].endswith("/users/7/timelines/reverse_chronological")
    assert following[0]["source"] == "x_following"
    search = search_recent("tok", "launch", pages=1)
    assert captured[1]["url"].endswith("/tweets/search/recent")
    assert captured[1]["params"]["query"] == "launch -is:retweet"
    assert captured[1]["params"]["sort_order"] == "relevancy"
    assert search[0]["source"] == "x_search"


def test_list_trending_avoids_premium_operators(monkeypatch):
    captured = []

    class FakeResponse:
        status_code = 200

        def json(self):
            return _timeline_body()

    def fake_get(url, headers=None, params=None, timeout=30):
        captured.append({"url": url, "params": params or {}})
        return FakeResponse()

    monkeypatch.setattr(requests, "get", fake_get)
    posts = list_trending("tok", user_id="7", pages=1)
    assert any("/timelines/reverse_chronological" in c["url"] for c in captured)
    assert any("/liked_tweets" in c["url"] for c in captured)
    assert any("/tweets/search/recent" in c["url"] for c in captured)
    assert all("min_faves" not in (c["params"].get("query") or "") for c in captured)
    assert posts and posts[0]["source"] == "x_trending"


def test_search_recent_safe_falls_back_to_plain(monkeypatch):
    from x_api import search_recent_safe

    calls = []

    class BadResponse:
        status_code = 400

        def json(self):
            return {"detail": "invalid operator"}

    class GoodResponse:
        status_code = 200

        def json(self):
            return _timeline_body()

    def fake_get(url, headers=None, params=None, timeout=30):
        calls.append(params or {})
        if "-is:retweet" in (params or {}).get("query", ""):
            return BadResponse()
        return GoodResponse()

    monkeypatch.setattr(requests, "get", fake_get)
    posts = search_recent_safe("tok", "startup", pages=1)
    assert posts
    assert any("-is:retweet" in (c.get("query") or "") for c in calls)
    assert any((c.get("query") or "") == "startup" for c in calls)


def test_discover_publisher(monkeypatch):
    calls = []

    class FakeResponse:
        def __init__(self, status_code=200, body=None):
            self.status_code = status_code
            self._body = body or {}

        def json(self):
            return self._body

    def fake_get(url, headers=None, params=None, timeout=20):
        calls.append(url)
        if "/users/by/username/" in url:
            return FakeResponse(200, {"data": {"id": "u1", "name": "Nora", "username": "noravale", "public_metrics": {"followers_count": 4200}}})
        if "/users/u1/tweets" in url:
            return FakeResponse(200, _timeline_body())
        if "/tweets/search/recent" in url:
            return FakeResponse(200, {"data": [], "meta": {}})
        return FakeResponse(404, {})

    monkeypatch.setattr(requests, "get", fake_get)
    posts, meta = discover_publisher("tok", "@noravale", pages=1)
    assert meta["handle"] == "@noravale"
    assert posts and posts[0]["source"] == "x_author"
    assert any("/users/by/username/noravale" in u for u in calls)
