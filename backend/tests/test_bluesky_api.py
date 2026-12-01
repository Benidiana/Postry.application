import requests

from bluesky_api import _normalize_feed_item, like_post, list_trending, reply_post, search_posts
from x_api import is_handle_query


def _feed_item(uri="at://did:plc:x/app.bsky.feed.post/abc", handle="ada.bsky.social", text="hello world", likes=12):
    return {
        "post": {
            "uri": uri,
            "author": {"handle": handle, "displayName": "Ada", "followersCount": 1000},
            "record": {"text": text, "createdAt": "2026-01-01T00:00:00.000Z"},
            "likeCount": likes,
            "repostCount": 2,
            "replyCount": 1,
            "quoteCount": 0,
            "embed": {
                "$type": "app.bsky.embed.images#view",
                "images": [{"fullsize": "https://cdn.example/a.jpg", "thumb": "https://cdn.example/t.jpg"}],
            },
        }
    }


def test_normalize_feed_item():
    post = _normalize_feed_item(_feed_item(), "bsky_following")
    assert post["platform"] == "bluesky"
    assert post["external_id"].startswith("at://")
    assert post["author_handle"] == "@ada.bsky.social"
    assert post["likes"] == 12
    assert post["media"][0]["kind"] == "image"
    assert "bsky.app/profile/ada.bsky.social/post/abc" in post["url"]


def test_normalize_video_requires_playlist():
    item = _feed_item()
    item["post"]["embed"] = {
        "$type": "app.bsky.embed.video#view",
        "thumbnail": "https://video.bsky.app/watch/x/thumbnail.jpg",
    }
    post = _normalize_feed_item(item, "bsky_trending")
    assert post["media"] == []

    item["post"]["embed"]["playlist"] = "https://video.bsky.app/watch/x/playlist.m3u8"
    post = _normalize_feed_item(item, "bsky_trending")
    assert post["media"] == [{
        "kind": "video",
        "url": "https://video.bsky.app/watch/x/playlist.m3u8",
        "poster": "https://video.bsky.app/watch/x/thumbnail.jpg",
    }]


def test_is_handle_query_accepts_bluesky():
    assert is_handle_query("ada.bsky.social")
    assert is_handle_query("@ada.bsky.social")
    assert not is_handle_query("cold email tips")


def test_search_posts(monkeypatch):
    class FakeResponse:
        status_code = 200

        def json(self):
            return {"posts": [_feed_item()["post"]], "cursor": None}

    monkeypatch.setattr(requests, "get", lambda *a, **k: FakeResponse())
    posts = search_posts("tok", "startup", pages=1)
    assert posts and posts[0]["source"] == "bsky_search"


def test_list_trending(monkeypatch):
    calls = []

    class FakeResponse:
        status_code = 200

        def json(self):
            return {"feed": [_feed_item()], "posts": [_feed_item()["post"]], "cursor": None}

    def fake_get(url, headers=None, params=None, timeout=30):
        calls.append(url)
        return FakeResponse()

    monkeypatch.setattr(requests, "get", fake_get)
    posts = list_trending("tok", pages=1)
    assert posts
    assert all(p["source"] == "bsky_trending" for p in posts)
    assert any("getTimeline" in u for u in calls)


def test_like_and_reply(monkeypatch):
    posts = []

    class FakeResponse:
        status_code = 200

        def json(self):
            if posts and posts[-1] == "like":
                return {"uri": "at://did:plc:me/app.bsky.feed.like/1"}
            if posts and posts[-1] == "reply":
                return {"uri": "at://did:plc:me/app.bsky.feed.post/2"}
            return {"posts": [{"uri": "at://did:plc:x/app.bsky.feed.post/abc", "cid": "bafy123"}]}

    def fake_get(url, headers=None, params=None, timeout=20):
        return FakeResponse()

    def fake_post(url, headers=None, json=None, timeout=20):
        if "createRecord" in url and (json or {}).get("collection") == "app.bsky.feed.like":
            posts.append("like")
        else:
            posts.append("reply")
        return FakeResponse()

    monkeypatch.setattr(requests, "get", fake_get)
    monkeypatch.setattr(requests, "post", fake_post)
    assert like_post("tok", "did:plc:me", "at://did:plc:x/app.bsky.feed.post/abc", "bafy123").endswith("/1")
    assert reply_post("tok", "did:plc:me", "at://did:plc:x/app.bsky.feed.post/abc", "Nice take", "bafy123").endswith("/2")
