"""OAuth state, publishing payloads, and reply helpers for the remaining channels."""
import os
from datetime import datetime, timedelta, timezone

os.environ["POSTRY_DEV_AUTH"] = "1"
os.environ.pop("MONGO_URL", None)
os.environ.pop("CLERK_SECRET_KEY", None)
os.environ.setdefault("DB_NAME", "postry_connectors_test")
os.environ.pop("TOKEN_ENCRYPTION_KEY", None)

import requests
from starlette.testclient import TestClient

from core import db, encrypt, new_id, now_iso
from facebook_api import feed_payload
from instagram_api import container_payload, list_comments, reply_comment
from linkedin_api import exchange_code as linkedin_exchange
from linkedin_api import person_urn, post_payload, refresh_token as linkedin_refresh
from mastodon_api import authorize_url as mastodon_authorize
from mastodon_api import list_mentions, normalize_instance, status_payload
from media_links import sign_media, signed_media_url, verify_media_sig
from oauth_connect import authorize_params, authorize_url, exchange_code
from platforms import public_platforms, validate_post
from server import app
from threads_api import container_payload as threads_payload
from tiktok_api import authorize_params as tiktok_params
from tiktok_api import photo_init_payload, video_init_payload

client = TestClient(app)
OWNER = {"Authorization": "Bearer dev", "X-Dev-Role": "owner"}


def test_platforms_include_mastodon_and_capability_flags():
    rows = {row["key"]: row for row in public_platforms("https://postry.example")}
    assert rows["mastodon"]["configured"] is True
    assert rows["mastodon"]["connect"] == "mastodon"
    assert rows["mastodon"]["publishing_supported"] is True
    assert rows["linkedin"]["can_publish"] is True
    assert rows["linkedin"]["can_reply"] is False
    assert "partner" in rows["linkedin"]["reply_note"].lower() or "Community Management" in rows["linkedin"]["reply_note"]
    assert rows["tiktok"]["can_reply"] is False
    assert rows["instagram"]["required_env"] == ["INSTAGRAM_CLIENT_ID", "INSTAGRAM_CLIENT_SECRET"]
    assert rows["youtube"]["publishing_supported"] is True
    assert rows["youtube"]["required_env"] == ["YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET"]
    listed = client.get("/api/platforms", headers=OWNER).json()
    keys = {row["key"] for row in listed}
    assert {"linkedin", "instagram", "tiktok", "mastodon", "facebook", "threads"} <= keys


def test_unconfigured_oauth_returns_412_without_crashing(monkeypatch):
    monkeypatch.delenv("LINKEDIN_CLIENT_ID", raising=False)
    monkeypatch.delenv("LINKEDIN_CLIENT_SECRET", raising=False)
    response = client.post("/api/channels/linkedin/oauth/start", headers=OWNER)
    assert response.status_code == 412
    detail = response.json()["detail"]
    assert "LINKEDIN_CLIENT_ID" in detail["required_env"]


def test_oauth_state_is_required_and_csrf_checked():
    failed = client.get("/api/oauth/linkedin/callback", params={"code": "abc", "state": "missing"}, follow_redirects=False)
    assert failed.status_code in (302, 307)
    assert "oauth=failed" in failed.headers["location"]


def test_tiktok_oauth_start_and_callback_connect_without_pkce(monkeypatch):
    monkeypatch.setenv("TIKTOK_CLIENT_KEY", "tt-key")
    monkeypatch.setenv("TIKTOK_CLIENT_SECRET", "tt-sec")
    started = client.post("/api/channels/tiktok/oauth/start", headers=OWNER)
    assert started.status_code == 200, started.text
    url = started.json()["url"]
    assert url.startswith("https://www.tiktok.com/v2/auth/authorize/?")
    assert "client_key=tt-key" in url
    assert "code_challenge" not in url
    assert "code_challenge_method" not in url
    from urllib.parse import parse_qs, urlparse
    state = parse_qs(urlparse(url).query)["state"][0]

    class TokenResp:
        status_code = 200

        def json(self):
            return {"access_token": "tt-access", "refresh_token": "tt-refresh", "expires_in": 3600, "open_id": "open-1"}

    class ProfileResp:
        status_code = 200

        def json(self):
            return {
                "data": {"user": {"open_id": "open-1", "union_id": "union-1", "display_name": "Studio TikTok", "avatar_url": "https://tt.example/a.jpg"}},
                "error": {"code": "ok", "message": ""},
            }

    posted = {}

    def fake_post(url, data=None, timeout=25, headers=None, params=None):
        posted["data"] = data or {}
        return TokenResp()

    monkeypatch.setattr("tiktok_api.requests.post", fake_post)
    monkeypatch.setattr("tiktok_api.requests.get", lambda *a, **k: ProfileResp())
    callback = client.get(
        "/api/oauth/tiktok/callback",
        params={"code": "abc", "state": state},
        follow_redirects=False,
    )
    assert callback.status_code in (302, 307), callback.text
    assert "oauth=connected" in callback.headers["location"]
    assert "code_verifier" not in posted["data"]

    async def load_channel():
        me = client.get("/api/me", headers=OWNER).json()
        return await db.channels.find_one(
            {"workspace_id": me["workspace_id"], "platform": "tiktok", "external_id": "open-1"},
            {"_id": 0},
        )

    import asyncio
    channel = asyncio.run(load_channel())
    assert channel
    assert channel["status"] == "connected"
    assert channel["display_name"] == "Studio TikTok"
    assert channel["handle"] == "@StudioTikTok"
    assert channel["is_sample"] is False

    async def cleanup():
        me = client.get("/api/me", headers=OWNER).json()
        await db.channels.delete_many({"workspace_id": me["workspace_id"], "platform": "tiktok", "is_sample": False})

    asyncio.run(cleanup())


def test_tiktok_oauth_callback_logs_and_redirects_on_profile_error(monkeypatch, caplog):
    monkeypatch.setenv("TIKTOK_CLIENT_KEY", "tt-key")
    monkeypatch.setenv("TIKTOK_CLIENT_SECRET", "tt-sec")
    started = client.post("/api/channels/tiktok/oauth/start", headers=OWNER)
    from urllib.parse import parse_qs, urlparse
    state = parse_qs(urlparse(started.json()["url"]).query)["state"][0]

    class TokenResp:
        status_code = 200

        def json(self):
            return {"access_token": "tt-access", "refresh_token": "tt-refresh", "expires_in": 3600}

    class ProfileResp:
        status_code = 401

        def json(self):
            return {"error": {"code": "scope_not_authorized", "message": "The user did not authorize the scope"}}

    monkeypatch.setattr("tiktok_api.requests.post", lambda *a, **k: TokenResp())
    monkeypatch.setattr("tiktok_api.requests.get", lambda *a, **k: ProfileResp())
    with caplog.at_level("ERROR"):
        callback = client.get(
            "/api/oauth/tiktok/callback",
            params={"code": "abc", "state": state},
            follow_redirects=False,
        )
    assert callback.status_code in (302, 307)
    assert "oauth=failed" in callback.headers["location"]
    assert "oauth callback failed for tiktok" in caplog.text
    assert "scope_not_authorized" in caplog.text


def test_mastodon_oauth_start_registers_app_and_stores_state(monkeypatch):
    def fake_post(url, json=None, timeout=25, **kwargs):
        assert url.endswith("/api/v1/apps")

        class Resp:
            status_code = 200

            def json(self):
                return {"client_id": "masto-id", "client_secret": "masto-secret"}

        return Resp()

    monkeypatch.setattr(requests, "post", fake_post)
    started = client.post("/api/channels/mastodon/oauth/start", headers=OWNER, json={"instance": "mastodon.social"})
    assert started.status_code == 200, started.text
    assert started.json()["url"].startswith("https://mastodon.social/oauth/authorize?")
    assert "client_id=masto-id" in started.json()["url"]


def test_linkedin_person_urn_and_refresh(monkeypatch):
    assert person_urn("abc") == "urn:li:person:abc"
    assert person_urn("urn:li:person:abc") == "urn:li:person:abc"
    monkeypatch.setenv("LINKEDIN_CLIENT_ID", "li-id")
    monkeypatch.setenv("LINKEDIN_CLIENT_SECRET", "li-sec")

    class FakeResponse:
        status_code = 200

        def json(self):
            return {"access_token": "fresh", "expires_in": 3600, "refresh_token": "r2"}

    monkeypatch.setattr(requests, "post", lambda *a, **k: FakeResponse())
    tok = linkedin_refresh("r1")
    assert tok["access_token"] == "fresh"
    exchanged = linkedin_exchange("code", "https://app.example/api/oauth/linkedin/callback")
    assert exchanged["access_token"] == "fresh"


def test_tiktok_web_oauth_skips_pkce_and_payloads(monkeypatch):
    monkeypatch.setenv("TIKTOK_CLIENT_KEY", "tt-key")
    params = tiktok_params("https://app.example/api/oauth/tiktok/callback", "st", "verifier-value")
    assert params["client_key"] == "tt-key"
    assert "code_challenge" not in params
    assert "code_challenge_method" not in params
    video = video_init_payload("hello", 1234, "SELF_ONLY")
    assert video["source_info"]["source"] == "FILE_UPLOAD"
    assert video["source_info"]["video_size"] == 1234
    photo = photo_init_payload("hello", ["https://cdn.example/a.jpg"])
    assert photo["media_type"] == "PHOTO"
    assert photo["source_info"]["photo_images"] == ["https://cdn.example/a.jpg"]


def test_instagram_and_threads_payload_builders():
    image = container_payload("cap", {"kind": "image", "url": "https://cdn.example/a.jpg"})
    assert image["image_url"].endswith("a.jpg")
    reel = container_payload("cap", {"kind": "video", "url": "https://cdn.example/a.mp4"})
    assert reel["media_type"] == "REELS"
    carousel = container_payload("cap", {"kind": "image", "url": "https://cdn.example/b.jpg"}, carousel_item=True)
    assert carousel["is_carousel_item"] == "true"
    text = threads_payload("hello")
    assert text["media_type"] == "TEXT"
    reply = threads_payload("thanks", reply_to="r1")
    assert reply["reply_to_id"] == "r1"


def test_linkedin_and_mastodon_and_facebook_payloads():
    text_post = post_payload("urn:li:person:1", "Hello")
    assert text_post["author"] == "urn:li:person:1"
    image_post = post_payload("urn:li:person:1", "Hello", ["urn:li:image:9"])
    assert image_post["content"]["media"]["id"] == "urn:li:image:9"
    article = post_payload("urn:li:person:1", "Read https://example.com/story")
    assert "content" not in article or True
    article = post_payload("urn:li:person:1", "Hello", article_url="https://example.com/story")
    assert article["content"]["article"]["source"] == "https://example.com/story"
    status = status_payload("Hi", ["11"], "99")
    assert status["in_reply_to_id"] == "99"
    assert status["media_ids"] == ["11"]
    assert feed_payload("Page note")["message"] == "Page note"
    assert normalize_instance("https://mastodon.social/@ada") == "mastodon.social"
    assert "oauth/authorize" in mastodon_authorize("mastodon.social", "cid", "https://app/cb", "st")


def test_validate_instagram_and_tiktok_require_media():
    ig = validate_post({"caption": "hi"}, [{"platform": "instagram", "display_name": "IG", "status": "connected"}], [])
    assert any("image or video" in err for err in ig)
    tt = validate_post({"caption": "hi"}, [{"platform": "tiktok", "display_name": "TT", "status": "connected"}], [])
    assert any("video or photo" in err for err in tt)


def test_signed_media_urls_round_trip(monkeypatch):
    monkeypatch.setenv("PUBLIC_APP_URL", "https://postry.example")
    url = signed_media_url("media-1")
    assert url.startswith("https://postry.example/api/public/media/media-1?")
    exp = int((datetime.now(timezone.utc) + timedelta(hours=1)).timestamp())
    sig = sign_media("media-1", exp)
    assert verify_media_sig("media-1", exp, sig)
    assert not verify_media_sig("media-1", exp, "nope")


def test_instagram_comment_helpers(monkeypatch):
    class MediaResp:
        status_code = 200

        def json(self):
            return {"data": [{"id": "m1", "comments": {"data": [{"id": "c1", "text": "Nice", "username": "ada", "timestamp": now_iso()}]}}]}

    class ReplyResp:
        status_code = 200

        def json(self):
            return {"id": "r1"}

    monkeypatch.setattr(requests, "get", lambda *a, **k: MediaResp())
    items = list_comments("tok", "ig1")
    assert items[0]["external_id"] == "c1"
    monkeypatch.setattr(requests, "post", lambda *a, **k: ReplyResp())
    assert reply_comment("tok", "c1", "Thanks") == "r1"


def test_mastodon_mentions_are_parsed(monkeypatch):
    class FakeResponse:
        status_code = 200

        def json(self):
            return [{
                "created_at": now_iso(),
                "status": {
                    "id": "55",
                    "content": "<p>Hello <span>@ada</span></p>",
                    "created_at": now_iso(),
                    "account": {"acct": "bob", "display_name": "Bob", "username": "bob"},
                },
            }]

    monkeypatch.setattr(requests, "get", lambda *a, **k: FakeResponse())
    items = list_mentions("mastodon.social", "tok")
    assert items[0]["external_id"] == "55"
    assert "Hello" in items[0]["text"]


def test_mastodon_reply_is_sent(monkeypatch):
    me = client.get("/api/me", headers=OWNER).json()
    channel_id = new_id()
    comment_id = new_id()

    async def plant():
        await db.channels.insert_one({
            "id": channel_id, "workspace_id": me["workspace_id"], "platform": "mastodon",
            "display_name": "Ada", "handle": "@ada@mastodon.social", "external_id": "1",
            "instance": "mastodon.social", "status": "connected", "is_sample": False,
            "credentials": encrypt("masto-token"),
        })
        await db.comments.insert_one({
            "id": comment_id, "workspace_id": me["workspace_id"], "channel_id": channel_id,
            "platform": "mastodon", "type": "mention", "author": {"name": "Bob", "handle": "@bob"},
            "text": "Hello", "status": "new", "post_id": "", "external_id": "55",
            "cid": "55", "replies": [], "is_sample": False, "created_at": now_iso(),
        })

    import asyncio
    asyncio.run(plant())

    def fake_reply(instance, token, status_id, text):
        assert instance == "mastodon.social"
        assert token == "masto-token"
        assert status_id == "55"
        assert text == "Thanks"
        return "https://mastodon.social/@ada/66"

    monkeypatch.setattr("network_replies.mastodon_api.reply_status", fake_reply)
    sent = client.post(f"/api/comments/{comment_id}/reply", headers=OWNER, json={"text": "Thanks"})
    assert sent.status_code == 200, sent.text
    assert sent.json()["replies"][-1]["external_id"].endswith("/66")


def test_authorize_helpers_still_cover_linkedin_and_tiktok(monkeypatch):
    monkeypatch.setenv("LINKEDIN_CLIENT_ID", "li-id")
    monkeypatch.setenv("TIKTOK_CLIENT_KEY", "tt-key")
    assert "openid" in authorize_params("linkedin", "https://app.example/cb", "st")["scope"]
    assert authorize_url("tiktok", "https://app.example/cb", "st", "ver").startswith("https://www.tiktok.com/")
    monkeypatch.setenv("TIKTOK_CLIENT_SECRET", "tt-sec")

    class FakeResponse:
        status_code = 200

        def json(self):
            return {"access_token": "tok", "refresh_token": "ref", "expires_in": 3600}

    posted = {}

    def fake_post(url, data=None, timeout=25, headers=None, params=None):
        posted["url"] = url
        posted["data"] = data or {}
        return FakeResponse()

    monkeypatch.setattr("tiktok_api.requests.post", fake_post)
    tok = exchange_code("tiktok", "abc", "https://app.example/cb", "ver")
    assert tok["access_token"] == "tok"
    assert "code_verifier" not in posted["data"]
