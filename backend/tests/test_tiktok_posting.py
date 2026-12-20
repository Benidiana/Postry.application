"""Media upload, TikTok creator info, FILE_UPLOAD posting, and status polling."""
import asyncio
import io
import os

os.environ["POSTRY_DEV_AUTH"] = "1"
os.environ.pop("MONGO_URL", None)
os.environ.pop("CLERK_SECRET_KEY", None)
os.environ.setdefault("DB_NAME", "postry_tiktok_posting_test")
os.environ.pop("TOKEN_ENCRYPTION_KEY", None)

import pytest
from starlette.testclient import TestClient

from core import db, encrypt, new_id, now_iso
from server import app
from tiktok_api import (
    chunk_plan,
    fetch_publish_status,
    publish,
    query_creator_info,
    source_info_for_upload,
    upload_video_chunks,
    video_init_payload,
)

client = TestClient(app)
OWNER = {"Authorization": "Bearer dev", "X-Dev-Role": "owner"}

# Tiny ftyp box so the upload is treated as a real file, not a text stub.
MP4_BYTES = b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom" + b"\x00" * 64
JPEG_BYTES = b"\xff\xd8\xff\xe0" + b"\x00" * 32 + b"\xff\xd9"


class FakeResp:
    def __init__(self, status_code=200, payload=None, content=b"{}"):
        self.status_code = status_code
        self._payload = payload if payload is not None else {}
        self.content = content if content != b"{}" else b'{"ok":true}'

    def json(self):
        return self._payload


def _creator_ok(**extra):
    data = {
        "creator_avatar_url": "https://tt.example/a.jpg",
        "creator_username": "studio.tt",
        "creator_nickname": "Studio TikTok",
        "privacy_level_options": ["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "SELF_ONLY"],
        "comment_disabled": False,
        "duet_disabled": False,
        "stitch_disabled": True,
        "max_video_post_duration_sec": 180,
    }
    data.update(extra)
    return FakeResp(200, {"data": data, "error": {"code": "ok", "message": ""}})


def _workspace_id():
    me = client.get("/api/me", headers=OWNER).json()
    return me["workspace_id"]


def _live_tiktok_channel(workspace_id: str) -> dict:
    channel = {
        "id": new_id(),
        "workspace_id": workspace_id,
        "platform": "tiktok",
        "display_name": "Studio TikTok",
        "handle": "@studio.tt",
        "external_id": "open-live-1",
        "status": "connected",
        "is_sample": False,
        "credentials": encrypt("tt-access"),
        "refresh_token": encrypt("tt-refresh"),
        "token_expires_at": "",
        "created_at": now_iso(),
    }
    asyncio.run(db.channels.insert_one(dict(channel)))
    return channel


def test_chunk_plan_follows_tiktok_file_upload_rules():
    assert chunk_plan(1234) == (1234, 1)
    size, count = chunk_plan(12 * 1024 * 1024)
    assert size == 10 * 1024 * 1024
    assert count == 1  # remainder under 5 MB is folded into the last chunk
    size, count = chunk_plan(16 * 1024 * 1024)
    assert size == 10 * 1024 * 1024
    assert count == 2
    info = source_info_for_upload(16 * 1024 * 1024)
    assert info["source"] == "FILE_UPLOAD"
    assert info["total_chunk_count"] == 2


def test_direct_post_payload_defaults_interactions_off():
    payload = video_init_payload("hello", 1234, "PUBLIC_TO_EVERYONE")
    assert payload["source_info"]["source"] == "FILE_UPLOAD"
    assert payload["post_info"]["privacy_level"] == "PUBLIC_TO_EVERYONE"
    assert payload["post_info"]["disable_comment"] is True
    assert payload["post_info"]["disable_duet"] is True
    assert payload["post_info"]["disable_stitch"] is True
    assert payload["post_info"]["brand_organic_toggle"] is False
    assert payload["post_info"]["brand_content_toggle"] is False


def test_query_creator_info_and_posting_limit(monkeypatch):
    monkeypatch.setattr("tiktok_api.requests.post", lambda *a, **k: _creator_ok())
    info = query_creator_info("tok")
    assert info["creator_nickname"] == "Studio TikTok"
    assert info["privacy_level_options"] == ["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "SELF_ONLY"]
    assert info["stitch_disabled"] is True
    assert info["max_video_post_duration_sec"] == 180
    assert info["can_post"] is True

    monkeypatch.setattr(
        "tiktok_api.requests.post",
        lambda *a, **k: FakeResp(200, {"data": {}, "error": {"code": "spam_risk_too_many_posts", "message": "too many"}}),
    )
    blocked = query_creator_info("tok")
    assert blocked["can_post"] is False
    assert blocked["posting_limit_status"] == "spam_risk_too_many_posts"
    assert "posting limit" in blocked["posting_limit_message"].lower()


def test_upload_video_chunks_puts_content_range(monkeypatch):
    seen = []

    def fake_put(url, data=None, headers=None, timeout=0):
        seen.append({"url": url, "len": len(data), "range": headers["Content-Range"], "type": headers["Content-Type"]})
        last = headers["Content-Range"].endswith(f"/{len(MP4_BYTES)}") and headers["Content-Range"].split("-")[1].startswith(str(len(MP4_BYTES) - 1))
        return FakeResp(201 if last else 206, {})

    monkeypatch.setattr("tiktok_api.requests.put", fake_put)
    uploaded = upload_video_chunks("https://upload.tiktok.example/put", MP4_BYTES, "video/mp4")
    assert uploaded == len(MP4_BYTES)
    assert seen[0]["range"] == f"bytes 0-{len(MP4_BYTES) - 1}/{len(MP4_BYTES)}"
    assert seen[0]["type"] == "video/mp4"


def test_fetch_publish_status(monkeypatch):
    monkeypatch.setattr(
        "tiktok_api.requests.post",
        lambda *a, **k: FakeResp(200, {"data": {"status": "PUBLISH_COMPLETE", "uploaded_bytes": 99}, "error": {"code": "ok"}}),
    )
    status = fetch_publish_status("tok", "v_pub_file~1")
    assert status["status"] == "PUBLISH_COMPLETE"
    assert status["publish_id"] == "v_pub_file~1"
    assert status["uploaded_bytes"] == 99


def test_direct_and_inbox_file_upload(monkeypatch):
    calls = {"init": [], "put": 0}

    def fake_post(url, headers=None, json=None, timeout=0, data=None):
        if url.endswith("/creator_info/query/"):
            return _creator_ok()
        if url.endswith("/video/init/") or url.endswith("/inbox/video/init/"):
            calls["init"].append({"url": url, "json": json})
            return FakeResp(200, {"data": {"publish_id": "pub-1", "upload_url": "https://upload.tiktok.example/put"}, "error": {"code": "ok"}})
        if url.endswith("/status/fetch/"):
            status = "SEND_TO_USER_INBOX" if calls["init"][-1]["url"].endswith("/inbox/video/init/") else "PUBLISH_COMPLETE"
            return FakeResp(200, {"data": {"status": status, "uploaded_bytes": len(MP4_BYTES)}, "error": {"code": "ok"}})
        raise AssertionError(url)

    def fake_put(url, data=None, headers=None, timeout=0):
        calls["put"] += 1
        assert url == "https://upload.tiktok.example/put"
        assert data == MP4_BYTES
        return FakeResp(201, {})

    monkeypatch.setattr("tiktok_api.requests.post", fake_post)
    monkeypatch.setattr("tiktok_api.requests.put", fake_put)
    media = [{"kind": "video", "content_type": "video/mp4", "data": MP4_BYTES, "duration": 12}]
    direct = publish("tok", "hello tiktok", media, post={
        "tiktok_post_mode": "direct",
        "tiktok_privacy": "PUBLIC_TO_EVERYONE",
        "tiktok_allow_comment": False,
        "tiktok_disclose_commercial": False,
    })
    assert direct["publish_id"] == "pub-1"
    assert direct["status"] == "PUBLISH_COMPLETE"
    assert calls["init"][0]["json"]["source_info"]["source"] == "FILE_UPLOAD"
    assert calls["init"][0]["json"]["post_info"]["privacy_level"] == "PUBLIC_TO_EVERYONE"
    assert calls["init"][0]["json"]["post_info"]["disable_comment"] is True

    inbox = publish("tok", "hello tiktok", media, post={"tiktok_post_mode": "inbox"})
    assert inbox["status"] == "SEND_TO_USER_INBOX"
    assert calls["init"][1]["url"].endswith("/inbox/video/init/")
    assert "post_info" not in calls["init"][1]["json"]
    assert calls["put"] == 2


def test_direct_post_requires_privacy_and_respects_duration(monkeypatch):
    monkeypatch.setattr("tiktok_api.requests.post", lambda *a, **k: _creator_ok())
    media = [{"kind": "video", "content_type": "video/mp4", "data": MP4_BYTES, "duration": 12}]
    with pytest.raises(ValueError, match="privacy"):
        publish("tok", "hello", media, post={"tiktok_post_mode": "direct"})
    with pytest.raises(ValueError, match="180"):
        publish("tok", "hello", [{"kind": "video", "data": MP4_BYTES, "duration": 240}], post={
            "tiktok_post_mode": "direct", "tiktok_privacy": "SELF_ONLY",
        })


def test_media_upload_endpoint_accepts_video_and_image():
    video = client.post(
        "/api/media/upload",
        headers={"Authorization": "Bearer dev", "X-Dev-Role": "owner"},
        files={"file": ("clip.mp4", io.BytesIO(MP4_BYTES), "video/mp4")},
        data={"duration": "8.5"},
    )
    assert video.status_code == 200, video.text
    body = video.json()
    assert body["kind"] == "video"
    assert body["content_type"] == "video/mp4"
    assert body["size"] == len(MP4_BYTES)
    assert body["duration"] == 8.5
    fetched = client.get(f"/api/media/{body['id']}/file", headers=OWNER)
    assert fetched.status_code == 200
    assert fetched.content == MP4_BYTES

    image = client.post(
        "/api/media/upload",
        headers={"Authorization": "Bearer dev", "X-Dev-Role": "owner"},
        files={"file": ("shot.jpg", io.BytesIO(JPEG_BYTES), "image/jpeg")},
    )
    assert image.status_code == 200, image.text
    assert image.json()["kind"] == "image"

    rejected = client.post(
        "/api/media/upload",
        headers={"Authorization": "Bearer dev", "X-Dev-Role": "owner"},
        files={"file": ("notes.txt", io.BytesIO(b"hello"), "text/plain")},
    )
    assert rejected.status_code == 415


def test_creator_info_endpoint_and_publish_status(monkeypatch):
    workspace_id = _workspace_id()
    channel = _live_tiktok_channel(workspace_id)

    def fake_post(url, headers=None, json=None, timeout=0, data=None):
        if "creator_info" in url:
            return _creator_ok()
        if url.endswith("/video/init/"):
            return FakeResp(200, {"data": {"publish_id": "pub-live", "upload_url": "https://upload.tiktok.example/put"}, "error": {"code": "ok"}})
        if url.endswith("/status/fetch/"):
            return FakeResp(200, {"data": {"status": "PROCESSING_UPLOAD", "uploaded_bytes": 10}, "error": {"code": "ok"}})
        raise AssertionError(url)

    monkeypatch.setattr("tiktok_api.requests.post", fake_post)
    monkeypatch.setattr("tiktok_api.requests.put", lambda *a, **k: FakeResp(201, {}))
    monkeypatch.setattr("tiktok_api.time.sleep", lambda *_: None)

    info = client.get(f"/api/channels/{channel['id']}/tiktok/creator-info", headers=OWNER)
    assert info.status_code == 200, info.text
    assert info.json()["creator_nickname"] == "Studio TikTok"
    assert info.json()["max_video_post_duration_sec"] == 180

    uploaded = client.post(
        "/api/media/upload",
        headers={"Authorization": "Bearer dev", "X-Dev-Role": "owner"},
        files={"file": ("clip.mp4", io.BytesIO(MP4_BYTES), "application/octet-stream")},
        data={"duration": "9"},
    ).json()
    created = client.post("/api/posts", headers=OWNER, json={
        "caption": "Sandbox review clip",
        "channel_ids": [channel["id"]],
        "media_ids": [uploaded["id"]],
        "tiktok_post_mode": "direct",
        "tiktok_privacy": "SELF_ONLY",
    }).json()
    published = client.post(f"/api/posts/{created['id']}/publish", headers=OWNER)
    assert published.status_code == 200, published.text
    delivery = published.json()["deliveries"][0]
    assert delivery["publish_id"] == "pub-live"
    assert delivery["tiktok_status"] == "PROCESSING_UPLOAD"
    assert "publish_id pub-live" in (delivery.get("note") or "")

    monkeypatch.setattr(
        "tiktok_api.requests.post",
        lambda *a, **k: FakeResp(200, {"data": {"status": "PUBLISH_COMPLETE", "uploaded_bytes": len(MP4_BYTES)}, "error": {"code": "ok"}}),
    )
    polled = client.get(f"/api/posts/{created['id']}/tiktok/status", headers=OWNER)
    assert polled.status_code == 200, polled.text
    latest = polled.json()["deliveries"][0]
    assert latest["tiktok_status"] == "PUBLISH_COMPLETE"
    assert latest["publish_id"] == "pub-live"

    asyncio.run(db.channels.delete_one({"id": channel["id"]}))
    asyncio.run(db.posts.delete_one({"id": created["id"]}))
    asyncio.run(db.media.delete_one({"id": uploaded["id"]}))
