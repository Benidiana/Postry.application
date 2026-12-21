"""Viral Library discovery, import, and engagement across connected networks."""
import os

import pytest

os.environ["POSTRY_DEV_AUTH"] = "1"
os.environ.pop("MONGO_URL", None)
os.environ.pop("CLERK_SECRET_KEY", None)
os.environ.setdefault("DB_NAME", "postry_viral_library_test")

from starlette.testclient import TestClient  # noqa: E402

from core import db, encrypt, new_id, now_iso  # noqa: E402
from facebook_api import looks_like_page_ref, normalize_post as normalize_facebook, parse_page_ref  # noqa: E402
from facebook_api import fetch_public_page_posts, search_page_posts  # noqa: E402
from threads_api import SCOPE as THREADS_SCOPE  # noqa: E402
from mastodon_api import normalize_status  # noqa: E402
from server import app  # noqa: E402
from threads_api import LIKE_NOTE, normalize_thread  # noqa: E402
from viral_capabilities import can_like, can_reply, capability  # noqa: E402
from viral_stream import allowed_media_url  # noqa: E402
from youtube_api import comment_threads_insert_body, normalize_video  # noqa: E402

client = TestClient(app)
OWNER = {"Authorization": "Bearer dev", "X-Dev-Role": "owner"}


@pytest.fixture(autouse=True)
def _stub_public_discover(monkeypatch):
    monkeypatch.setattr("routes.viral.discover_public", lambda *a, **k: [])


@pytest.fixture(autouse=True)
def _cleanup_live_channels():
    yield
    me = client.get("/api/me", headers=OWNER)
    if me.status_code != 200:
        return
    ws = me.json().get("workspace_id")
    if ws:
        _run(db.channels.delete_many({"workspace_id": ws, "is_sample": False}))
        _run(db.viral_posts.delete_many({"workspace_id": ws, "is_sample": False, "external_id": {"$in": ["dQw4w9wgGcQ", "importVid01", "abc123xyz01", "sample-ext"]}}))



def _run(coro):
    import asyncio
    try:
        loop = asyncio.get_event_loop()
        if loop.is_running():
            raise RuntimeError("running")
        return loop.run_until_complete(coro)
    except RuntimeError:
        return asyncio.run(coro)


def _youtube_item():
    return {
        "id": "dQw4w9wgGcQ",
        "snippet": {
            "title": "Launch recap",
            "description": "What worked",
            "channelTitle": "Studio",
            "channelId": "UC123",
            "publishedAt": "2026-01-01T00:00:00Z",
            "thumbnails": {"high": {"url": "https://i.ytimg.com/vi/dQw4w9wgGcQ/hqdefault.jpg"}},
        },
        "statistics": {"viewCount": "12000", "likeCount": "800", "commentCount": "40"},
    }


def test_capability_flags_match_granted_scopes():
    assert can_like("youtube") is True
    assert can_reply("youtube") is True
    assert can_like("threads") is False
    assert can_reply("threads") is True
    assert "like" in capability("threads")["like_note"].lower() or "Threads" in LIKE_NOTE
    assert can_like("facebook") is True
    assert can_reply("facebook") is True
    assert can_like("linkedin") is False
    assert can_reply("linkedin") is False
    assert "Community Management" in capability("linkedin")["reply_note"]
    assert can_like("mastodon") is True
    listed = {row["platform"]: row for row in client.get("/api/viral/capabilities", headers=OWNER).json()}
    assert listed["youtube"]["like"] is True
    assert listed["threads"]["like"] is False
    assert listed["linkedin"]["reply"] is False
    assert listed["x"]["connected"] in (True, False)


def test_threads_oauth_scope_includes_keyword_search():
    for needed in (
        "threads_basic",
        "threads_content_publish",
        "threads_manage_replies",
        "threads_read_replies",
        "threads_keyword_search",
    ):
        assert needed in THREADS_SCOPE


def test_facebook_page_ref_parsing():
    assert parse_page_ref("@natgeo") == "natgeo"
    assert parse_page_ref("https://www.facebook.com/natgeo") == "natgeo"
    assert parse_page_ref("https://www.facebook.com/pages/NatGeo/123456") == "123456"
    assert looks_like_page_ref("1234567890") is True
    assert looks_like_page_ref("cold email") is False


def test_facebook_public_page_fetch_and_restricted_fallback(monkeypatch):
    calls = []

    class PageResp:
        status_code = 200

        def json(self):
            return {"id": "555", "name": "Nat Geo", "username": "natgeo", "fan_count": 1000}

    class PostsResp:
        status_code = 200

        def json(self):
            return {"data": [{
                "id": "555_1",
                "message": "Wildlife launch",
                "created_time": "2026-01-01T00:00:00+0000",
                "permalink_url": "https://facebook.com/555_1",
                "likes": {"summary": {"total_count": 9}},
                "comments": {"summary": {"total_count": 1}},
                "from": {"name": "Nat Geo"},
            }]}

    class DeniedResp:
        status_code = 403

        def json(self):
            return {"error": {"message": "permission denied"}}

    def fake_get(url, params=None, timeout=20, **kwargs):
        calls.append(url)
        if url.endswith("/natgeo") or url.endswith("/555"):
            return PageResp()
        if "/posts" in url or url.endswith("/feed"):
            return PostsResp()
        return DeniedResp()

    monkeypatch.setattr("facebook_api.requests.get", fake_get)
    posts, page = fetch_public_page_posts("tok", "@natgeo", pages=1)
    assert page["id"] == "555"
    assert posts[0]["text"] == "Wildlife launch"
    assert search_page_posts("tok", "natgeo", pages=1)[0]["external_id"] == "555_1"

    def deny(url, params=None, timeout=20, **kwargs):
        return DeniedResp()

    monkeypatch.setattr("facebook_api.requests.get", deny)
    try:
        fetch_public_page_posts("tok", "natgeo", pages=1)
        assert False, "expected PermissionError"
    except PermissionError as exc:
        assert "Public Content Access" in str(exc)


def test_normalize_youtube_facebook_threads_mastodon():
    yt = normalize_video(_youtube_item(), "youtube_search")
    assert yt["platform"] == "youtube"
    assert yt["external_id"] == "dQw4w9wgGcQ"
    assert yt["views"] == 12000
    assert yt["media"][0]["kind"] == "video"
    assert "youtube.com/embed/" in yt["media"][0]["url"]
    body = comment_threads_insert_body("dQw4w9wgGcQ", "Nice video")
    assert body["snippet"]["videoId"] == "dQw4w9wgGcQ"

    fb = normalize_facebook({
        "id": "111_222",
        "message": "Page launch",
        "created_time": "2026-01-01T00:00:00+0000",
        "permalink_url": "https://facebook.com/111_222",
        "likes": {"summary": {"total_count": 12}},
        "comments": {"summary": {"total_count": 3}},
        "shares": {"count": 2},
        "from": {"name": "Studio Page"},
        "full_picture": "https://scontent.xx.fbcdn.net/photo.jpg",
    }, "facebook_following")
    assert fb["likes"] == 12
    assert fb["media"][0]["url"].startswith("https://")

    th = normalize_thread({"id": "t1", "text": "Hello threads", "username": "ada", "timestamp": now_iso()}, "threads_following")
    assert th["platform"] == "threads"
    assert th["author_handle"] == "@ada"

    ms = normalize_status({
        "id": "99",
        "content": "<p>Hello masto</p>",
        "created_at": now_iso(),
        "favourites_count": 4,
        "reblogs_count": 1,
        "replies_count": 2,
        "account": {"acct": "ada", "display_name": "Ada", "followers_count": 50},
        "media_attachments": [{"type": "image", "url": "https://files.mastodon.social/a.jpg", "preview_url": "https://files.mastodon.social/a.jpg"}],
    }, "mastodon_search", "mastodon.social")
    assert "Hello masto" in ms["text"]
    assert ms["likes"] == 4


def test_stream_allows_new_cdn_hosts():
    assert allowed_media_url("https://i.ytimg.com/vi/dQw4w9wgGcQ/hqdefault.jpg")
    assert allowed_media_url("https://scontent.xx.fbcdn.net/v/t1.jpg")
    assert allowed_media_url("https://scontent.cdninstagram.com/v/t51.jpg")
    assert allowed_media_url("https://p16-common-sign.tiktokcdn-us.com/tos/cover.image")
    assert not allowed_media_url("https://evil.example/steal")


def test_sample_channel_never_fetches_live(monkeypatch):
    called = {"n": 0}

    async def boom(*_a, **_k):
        called["n"] += 1
        raise AssertionError("sample channel must not call live APIs")

    monkeypatch.setattr("routes.viral.fetch_discover", boom)
    me = client.get("/api/me", headers=OWNER).json()

    async def plant():
        await db.channels.insert_one({
            "id": new_id(), "workspace_id": me["workspace_id"], "platform": "youtube",
            "display_name": "Sample YT", "handle": "@sample", "external_id": "UC-sample",
            "status": "connected", "is_sample": True, "credentials": encrypt("token"),
        })

    _run(plant())
    r = client.get("/api/viral/discover", headers=OWNER, params={"platform": "youtube"})
    assert r.status_code == 200, r.text
    assert called["n"] == 0
    assert r.json()["source"] == "library"


def test_discover_youtube_live_and_import(monkeypatch):
    me = client.get("/api/me", headers=OWNER).json()
    channel_id = new_id()

    async def plant():
        await db.channels.insert_one({
            "id": channel_id, "workspace_id": me["workspace_id"], "platform": "youtube",
            "display_name": "Live YT", "handle": "@liveyt", "external_id": "UClive",
            "status": "connected", "is_sample": False, "credentials": encrypt("yt-token"),
        })

    _run(plant())
    post = normalize_video(_youtube_item(), "youtube_trending")

    async def fake_discover(channel, **kwargs):
        assert channel.get("is_sample") is False
        assert channel["platform"] == "youtube"
        return [post], None, None

    monkeypatch.setattr("routes.viral.fetch_discover", fake_discover)
    r = client.get("/api/viral/discover", headers=OWNER, params={"platform": "youtube", "min_likes": 0})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["source"] == "youtube"
    assert body["posts"]
    assert body["posts"][0]["platform"] == "youtube"
    assert body["posts"][0]["external_id"] == "dQw4w9wgGcQ"

    imported_post = {**post, "external_id": "importVid01", "text": "Imported launch recap"}

    async def fake_import(channel, **kwargs):
        assert channel["is_sample"] is False
        return [imported_post], []

    monkeypatch.setattr("routes.viral.fetch_import", fake_import)
    imported = client.post("/api/viral/import/youtube", headers=OWNER, json={"sources": ["following"], "min_likes": 0})
    assert imported.status_code == 200, imported.text
    assert imported.json()["imported"] >= 1
    again = client.post("/api/viral/import/youtube", headers=OWNER, json={"sources": ["following"], "min_likes": 0})
    assert again.json()["skipped"] >= 1


def test_engage_youtube_like_and_comment(monkeypatch):
    me = client.get("/api/me", headers=OWNER).json()

    async def plant():
        await db.channels.insert_one({
            "id": new_id(), "workspace_id": me["workspace_id"], "platform": "youtube",
            "display_name": "Live YT", "handle": "@liveyt", "external_id": "UClive2",
            "status": "connected", "is_sample": False, "credentials": encrypt("yt-token"),
        })
        await db.viral_posts.insert_one({
            "id": new_id(), "workspace_id": me["workspace_id"], "platform": "youtube",
            "author_name": "Studio", "text": "Launch recap", "external_id": "abc123xyz01",
            "likes": 10, "replies": 1, "views": 100, "followers": 10, "score": 10,
            "format": "story", "posted_at": now_iso(), "is_sample": False, "created_at": now_iso(),
        })

    _run(plant())

    async def bearer(_channel):
        return "yt-token"

    monkeypatch.setattr("routes.viral.youtube_bearer", bearer)
    monkeypatch.setattr("routes.viral.youtube_api.rate_video", lambda token, video_id, liked: None)
    monkeypatch.setattr("routes.viral.youtube_api.insert_video_comment", lambda token, video_id, text: "cmt1")

    liked = client.post("/api/viral/engage/like", headers=OWNER, json={"external_id": "abc123xyz01", "liked": True, "platform": "youtube"})
    assert liked.status_code == 200, liked.text
    replied = client.post("/api/viral/engage/reply", headers=OWNER, json={"external_id": "abc123xyz01", "text": "Great launch", "platform": "youtube"})
    assert replied.status_code == 200, replied.text
    assert replied.json()["reply_id"] == "cmt1"


def test_threads_like_is_capability_blocked():
    r = client.post("/api/viral/engage/like", headers=OWNER, json={"external_id": "t1", "liked": True, "platform": "threads"})
    assert r.status_code == 409, r.text
    assert "like" in r.json()["detail"].lower()


def test_linkedin_reply_is_capability_blocked():
    r = client.post("/api/viral/engage/reply", headers=OWNER, json={"external_id": "urn:li:share:1", "text": "Hi", "platform": "linkedin"})
    assert r.status_code == 409, r.text
    assert "Community Management" in r.json()["detail"] or "partner" in r.json()["detail"].lower()


def test_sample_viral_post_cannot_engage():
    items = client.get("/api/viral", headers=OWNER).json()
    sample = next(p for p in items if p.get("is_sample"))

    async def mark():
        await db.viral_posts.update_one({"id": sample["id"]}, {"$set": {"external_id": "sample-ext"}})

    _run(mark())
    r = client.post("/api/viral/engage/like", headers=OWNER, json={"external_id": "sample-ext", "liked": True, "platform": sample["platform"]})
    assert r.status_code in (409, 412, 422), r.text
    if r.status_code == 422:
        assert "Sample" in r.json()["detail"]


def test_facebook_and_mastodon_engage(monkeypatch):
    me = client.get("/api/me", headers=OWNER).json()

    async def plant():
        await db.channels.insert_one({
            "id": new_id(), "workspace_id": me["workspace_id"], "platform": "facebook",
            "display_name": "Page", "handle": "Page", "external_id": "page1",
            "status": "connected", "is_sample": False, "credentials": encrypt("fb-token"),
        })
        await db.channels.insert_one({
            "id": new_id(), "workspace_id": me["workspace_id"], "platform": "mastodon",
            "display_name": "Ada", "handle": "@ada@mastodon.social", "external_id": "1",
            "instance": "mastodon.social", "status": "connected", "is_sample": False,
            "credentials": encrypt("masto-token"),
        })

    _run(plant())

    async def bearer(channel):
        return "fb-token" if channel["platform"] == "facebook" else "masto-token"

    monkeypatch.setattr("routes.viral.channel_bearer", bearer)
    monkeypatch.setattr("routes.viral.facebook_api.like_object", lambda token, oid: None)
    monkeypatch.setattr("routes.viral.facebook_api.comment_on_post", lambda token, oid, text: "fbc1")
    monkeypatch.setattr("routes.viral.mastodon_api.favourite_status", lambda instance, token, sid: None)
    monkeypatch.setattr("routes.viral.mastodon_api.reply_status", lambda instance, token, sid, text: "https://mastodon.social/@ada/2")

    assert client.post("/api/viral/engage/like", headers=OWNER, json={"external_id": "page1_9", "liked": True, "platform": "facebook"}).status_code == 200
    assert client.post("/api/viral/engage/reply", headers=OWNER, json={"external_id": "page1_9", "text": "Thanks", "platform": "facebook"}).status_code == 200
    assert client.post("/api/viral/engage/like", headers=OWNER, json={"external_id": "55", "liked": True, "platform": "mastodon"}).status_code == 200
    assert client.post("/api/viral/engage/reply", headers=OWNER, json={"external_id": "55", "text": "Thanks", "platform": "mastodon"}).status_code == 200


def test_threads_reply_uses_existing_api(monkeypatch):
    me = client.get("/api/me", headers=OWNER).json()

    async def plant():
        await db.channels.insert_one({
            "id": new_id(), "workspace_id": me["workspace_id"], "platform": "threads",
            "display_name": "Ada", "handle": "@ada", "external_id": "th1",
            "status": "connected", "is_sample": False, "credentials": encrypt("th-token"),
        })

    _run(plant())

    async def bearer(_channel):
        return "th-token"

    monkeypatch.setattr("routes.viral.channel_bearer", bearer)
    monkeypatch.setattr("routes.viral.threads_api.reply_to", lambda token, user_id, reply_id, text: "thr-reply")
    r = client.post("/api/viral/engage/reply", headers=OWNER, json={"external_id": "thread-9", "text": "Appreciate this", "platform": "threads"})
    assert r.status_code == 200, r.text
    assert r.json()["reply_id"] == "thr-reply"


def test_facebook_discover_falls_back_when_public_page_restricted(monkeypatch):
    me = client.get("/api/me", headers=OWNER).json()

    async def plant():
        await db.channels.insert_one({
            "id": new_id(), "workspace_id": me["workspace_id"], "platform": "facebook",
            "display_name": "Studio Page", "handle": "Studio Page", "external_id": "page1",
            "status": "connected", "is_sample": False, "credentials": encrypt("fb-token"),
        })

    _run(plant())

    async def bearer(_channel):
        return "fb-token"

    own = [{
        "external_id": "page1_9",
        "platform": "facebook",
        "author_name": "Studio Page",
        "author_handle": "Studio Page",
        "followers": 20,
        "text": "Our own Page post about natgeo",
        "url": "https://facebook.com/page1_9",
        "views": 400,
        "likes": 12,
        "reposts": 1,
        "replies": 2,
        "format": "story",
        "posted_at": now_iso(),
        "media": [],
        "source": "facebook_search",
        "cid": "page1_9",
    }]

    monkeypatch.setattr("viral_networks.channel_bearer", bearer)
    monkeypatch.setattr("viral_networks.facebook_api.fetch_public_page_posts", lambda *a, **k: (_ for _ in ()).throw(PermissionError("Facebook Page Public Content Access is required to read other Pages’ posts.")))
    monkeypatch.setattr("viral_networks.facebook_api.list_page_posts", lambda *a, **k: own)
    monkeypatch.setattr("routes.viral.discover_public", lambda *a, **k: [])
    r = client.get("/api/viral/discover", headers=OWNER, params={"platform": "facebook", "topic": "natgeo", "min_likes": 0})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["posts"]
    assert body["posts"][0]["platform"] == "facebook"
    assert "Public Content Access" in (body.get("warning") or "")


def test_threads_keyword_search_falls_back_without_scope(monkeypatch):
    me = client.get("/api/me", headers=OWNER).json()

    async def plant():
        await db.channels.insert_one({
            "id": new_id(), "workspace_id": me["workspace_id"], "platform": "threads",
            "display_name": "Ada", "handle": "@ada", "external_id": "th-fallback",
            "status": "connected", "is_sample": False, "credentials": encrypt("th-token"),
        })

    _run(plant())

    async def bearer(_channel):
        return "th-token"

    own = [{
        "external_id": "th-own-1",
        "platform": "threads",
        "author_name": "ada",
        "author_handle": "@ada",
        "followers": 0,
        "text": "A thread about saas pricing",
        "url": "",
        "views": 100,
        "likes": 4,
        "reposts": 0,
        "replies": 1,
        "format": "story",
        "posted_at": now_iso(),
        "media": [],
        "source": "threads_search",
        "cid": "th-own-1",
    }]
    monkeypatch.setattr("viral_networks.channel_bearer", bearer)
    monkeypatch.setattr("viral_networks.threads_api.keyword_search", lambda *a, **k: (_ for _ in ()).throw(PermissionError("Threads keyword search needs threads_keyword_search.")))
    monkeypatch.setattr("viral_networks.threads_api.list_user_threads", lambda *a, **k: own)
    r = client.get("/api/viral/discover", headers=OWNER, params={"platform": "threads", "topic": "saas pricing", "min_likes": 0})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["posts"]
    assert body["posts"][0]["external_id"] == "th-own-1"
    assert "threads_keyword_search" in (body.get("warning") or "")


def test_import_requires_live_channel():
    r = client.post("/api/viral/import/tiktok", headers=OWNER, json={"sources": ["following"]})
    assert r.status_code == 412, r.text


def test_import_x_and_bluesky_use_shared_handler(monkeypatch):
    missing_x = client.post("/api/viral/import/x", headers=OWNER, json={"sources": ["bookmarks", "likes"]})
    assert missing_x.status_code == 412, missing_x.text
    assert "Connect" in missing_x.json()["detail"]
    assert client.post("/api/viral/import/x", headers=OWNER, json={"sources": []}).status_code == 422
    missing_bsky = client.post("/api/viral/import/bluesky", headers=OWNER, json={"sources": ["following"]})
    assert missing_bsky.status_code == 412, missing_bsky.text

    me = client.get("/api/me", headers=OWNER).json()

    async def plant():
        await db.channels.insert_one({
            "id": new_id(), "workspace_id": me["workspace_id"], "platform": "x",
            "display_name": "Live X", "handle": "@livex", "external_id": "x-live",
            "status": "connected", "is_sample": False, "credentials": encrypt("x-token"),
        })

    _run(plant())
    imported_post = {
        "external_id": "x-bookmark-1",
        "author_name": "Nora Vale",
        "author_handle": "@noravale_builds",
        "followers": 4200,
        "text": "Saved from bookmarks",
        "url": "https://x.com/noravale_builds/status/1",
        "views": 10,
        "likes": 1,
        "reposts": 0,
        "replies": 0,
        "format": "story",
        "posted_at": now_iso(),
        "media": [],
        "source": "x_bookmarks",
    }

    async def fake_import(channel, **kwargs):
        assert channel["platform"] == "x"
        assert "bookmarks" in kwargs["sources"]
        return [imported_post], []

    monkeypatch.setattr("routes.viral.fetch_import", fake_import)
    imported = client.post("/api/viral/import/x", headers=OWNER, json={"sources": ["bookmarks"], "min_likes": 20})
    assert imported.status_code == 200, imported.text
    assert imported.json()["imported"] == 1

    async def cleanup():
        await db.channels.delete_many({"workspace_id": me["workspace_id"], "external_id": "x-live"})
        await db.viral_posts.delete_many({"workspace_id": me["workspace_id"], "external_id": "x-bookmark-1"})

    _run(cleanup())
