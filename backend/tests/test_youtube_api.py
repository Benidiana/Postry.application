"""YouTube OAuth helpers, resumable upload builder, and comment helpers."""
from datetime import datetime, timedelta, timezone

import requests

from platforms import is_configured, public_platforms, validate_post
from youtube_api import (
    TEXT_POST_NOTE,
    authorize_params,
    authorize_url,
    comment_threads_params,
    comments_insert_body,
    configured,
    exchange_code,
    fetch_channel,
    insert_comment_reply,
    list_comment_threads,
    needs_refresh,
    oauth_state_matches,
    redirect_uri,
    refresh_access_token,
    upload_video,
    videos_insert_request,
    watch_url,
)


def test_oauth_state_matches():
    stored = {"state": "abc", "platform": "youtube"}
    assert oauth_state_matches(stored, "youtube", "abc") is True
    assert oauth_state_matches(stored, "youtube", "other") is False
    assert oauth_state_matches(stored, "x", "abc") is False
    assert oauth_state_matches(None, "youtube", "abc") is False
    assert oauth_state_matches(stored, "youtube", "") is False


def test_needs_refresh_near_expiry():
    soon = (datetime.now(timezone.utc) + timedelta(seconds=30)).isoformat()
    later = (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat()
    past = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
    assert needs_refresh(soon) is True
    assert needs_refresh(later) is False
    assert needs_refresh(past) is True
    assert needs_refresh("") is False
    assert needs_refresh("not-a-date") is True


def test_redirect_uri_default_and_override(monkeypatch):
    monkeypatch.delenv("YOUTUBE_REDIRECT_URI", raising=False)
    assert redirect_uri("https://postry.onrender.com") == "https://postry.onrender.com/api/oauth/youtube/callback"
    monkeypatch.setenv("YOUTUBE_REDIRECT_URI", "https://custom.example/api/oauth/youtube/callback")
    assert redirect_uri("https://postry.onrender.com") == "https://custom.example/api/oauth/youtube/callback"


def test_unconfigured_without_credentials(monkeypatch):
    monkeypatch.delenv("YOUTUBE_CLIENT_ID", raising=False)
    monkeypatch.delenv("YOUTUBE_CLIENT_SECRET", raising=False)
    monkeypatch.delenv("GOOGLE_CLIENT_ID", raising=False)
    monkeypatch.delenv("GOOGLE_CLIENT_SECRET", raising=False)
    assert configured() is False
    assert is_configured("youtube") is False
    youtube = next(p for p in public_platforms("https://app.example") if p["key"] == "youtube")
    assert youtube["configured"] is False
    assert youtube["required_env"] == ["YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET"]
    assert youtube["redirect_uri"] == "https://app.example/api/oauth/youtube/callback"
    assert youtube["publishing_supported"] is True


def test_authorize_url_requests_offline_consent(monkeypatch):
    monkeypatch.setenv("YOUTUBE_CLIENT_ID", "yt-id")
    params = authorize_params("https://app.example/api/oauth/youtube/callback", "csrf")
    assert params["access_type"] == "offline"
    assert params["prompt"] == "consent"
    url = authorize_url("https://app.example/api/oauth/youtube/callback", "csrf")
    assert url.startswith("https://accounts.google.com/o/oauth2/v2/auth?")
    assert "access_type=offline" in url
    assert "prompt=consent" in url
    assert "state=csrf" in url


def test_refresh_access_token(monkeypatch):
    monkeypatch.setenv("YOUTUBE_CLIENT_ID", "yt-id")
    monkeypatch.setenv("YOUTUBE_CLIENT_SECRET", "yt-sec")
    captured = {}

    class FakeResponse:
        status_code = 200

        def json(self):
            return {"access_token": "fresh", "expires_in": 3600}

    def fake_post(url, data=None, timeout=25, headers=None, params=None, json=None):
        captured["url"] = url
        captured["data"] = data
        return FakeResponse()

    monkeypatch.setattr(requests, "post", fake_post)
    tok = refresh_access_token("refresh-1")
    assert tok["access_token"] == "fresh"
    assert captured["url"] == "https://oauth2.googleapis.com/token"
    assert captured["data"]["grant_type"] == "refresh_token"
    assert captured["data"]["refresh_token"] == "refresh-1"
    assert captured["data"]["client_id"] == "yt-id"


def test_exchange_code(monkeypatch):
    monkeypatch.setenv("YOUTUBE_CLIENT_ID", "yt-id")
    monkeypatch.setenv("YOUTUBE_CLIENT_SECRET", "yt-sec")

    class FakeResponse:
        status_code = 200

        def json(self):
            return {"access_token": "tok", "refresh_token": "ref", "expires_in": 3600}

    monkeypatch.setattr(requests, "post", lambda *a, **k: FakeResponse())
    tok = exchange_code("abc", "https://app.example/api/oauth/youtube/callback")
    assert tok["refresh_token"] == "ref"


def test_fetch_channel(monkeypatch):
    class FakeResponse:
        status_code = 200

        def json(self):
            return {
                "items": [{
                    "id": "UC123",
                    "snippet": {
                        "title": "Lumen Atelier",
                        "customUrl": "@lumenatelier",
                        "thumbnails": {"default": {"url": "https://img.example/a.jpg"}},
                    },
                }]
            }

    monkeypatch.setattr(requests, "get", lambda *a, **k: FakeResponse())
    profile = fetch_channel("tok")
    assert profile["external_id"] == "UC123"
    assert profile["display_name"] == "Lumen Atelier"
    assert profile["handle"] == "@lumenatelier"
    assert profile["avatar_url"] == "https://img.example/a.jpg"


def test_videos_insert_request_builder():
    url, params, headers, body = videos_insert_request(
        "Kiln morning",
        "A slow firing.\n\n#ceramics",
        ["shorts", "studio"],
        "unlisted",
        "video/mp4",
        2048,
    )
    assert url == "https://www.googleapis.com/upload/youtube/v3/videos"
    assert params == {"uploadType": "resumable", "part": "snippet,status"}
    assert headers["X-Upload-Content-Type"] == "video/mp4"
    assert headers["X-Upload-Content-Length"] == "2048"
    assert body["snippet"]["title"] == "Kiln morning"
    assert body["snippet"]["tags"] == ["shorts", "studio"]
    assert body["status"]["privacyStatus"] == "unlisted"
    public = videos_insert_request("T", "D")[3]
    assert public["status"]["privacyStatus"] == "public"


def test_upload_video_resumable(monkeypatch):
    calls = []

    class StartResponse:
        status_code = 200
        headers = {"Location": "https://upload.example/session"}

        def json(self):
            return {}

    class PutResponse:
        status_code = 200
        headers = {}

        def json(self):
            return {"id": "vid99"}

    def fake_post(url, params=None, headers=None, json=None, timeout=30, data=None):
        calls.append(("post", url, params, json))
        return StartResponse()

    def fake_put(url, data=None, headers=None, timeout=180):
        calls.append(("put", url, data))
        return PutResponse()

    monkeypatch.setattr(requests, "post", fake_post)
    monkeypatch.setattr(requests, "put", fake_put)
    video_id = upload_video("tok", b"video-bytes", "video/mp4", "Title", "Desc", ["tag"], "private")
    assert video_id == "vid99"
    assert watch_url(video_id) == "https://www.youtube.com/watch?v=vid99"
    assert calls[0][0] == "post"
    assert calls[0][2]["uploadType"] == "resumable"
    assert calls[0][3]["status"]["privacyStatus"] == "private"
    assert calls[1] == ("put", "https://upload.example/session", b"video-bytes")


def test_comment_threads_params_and_list(monkeypatch):
    params = comment_threads_params("UC123")
    assert params["part"] == "snippet,replies"
    assert params["allThreadsRelatedToChannelId"] == "UC123"
    assert params["order"] == "time"
    assert params["maxResults"] == 25

    class FakeResponse:
        status_code = 200

        def json(self):
            return {
                "items": [
                    {
                        "id": "thread1",
                        "snippet": {
                            "topLevelComment": {
                                "id": "cmt1",
                                "snippet": {
                                    "authorDisplayName": "Riley Chen",
                                    "authorChannelId": {"value": "UCviewer"},
                                    "textOriginal": "Lovely glaze",
                                    "publishedAt": "2026-12-01T10:00:00Z",
                                },
                            }
                        },
                    },
                    {
                        "id": "thread2",
                        "snippet": {
                            "topLevelComment": {
                                "id": "cmt-own",
                                "snippet": {
                                    "authorDisplayName": "Lumen",
                                    "authorChannelId": {"value": "UC123"},
                                    "textOriginal": "Thanks",
                                    "publishedAt": "2026-12-01T11:00:00Z",
                                },
                            }
                        },
                    },
                ]
            }

    captured = {}

    def fake_get(url, headers=None, params=None, timeout=25):
        captured["url"] = url
        captured["params"] = params
        return FakeResponse()

    monkeypatch.setattr(requests, "get", fake_get)
    items = list_comment_threads("tok", "UC123")
    assert captured["url"] == "https://www.googleapis.com/youtube/v3/commentThreads"
    assert captured["params"]["allThreadsRelatedToChannelId"] == "UC123"
    assert len(items) == 1
    assert items[0]["external_id"] == "cmt1"
    assert items[0]["text"] == "Lovely glaze"


def test_comments_insert_helper(monkeypatch):
    body = comments_insert_body("cmt1", "Thank you")
    assert body == {"snippet": {"parentId": "cmt1", "textOriginal": "Thank you"}}
    captured = {}

    class FakeResponse:
        status_code = 200

        def json(self):
            return {"id": "reply9"}

    def fake_post(url, headers=None, params=None, json=None, timeout=25, data=None):
        captured["url"] = url
        captured["params"] = params
        captured["json"] = json
        return FakeResponse()

    monkeypatch.setattr(requests, "post", fake_post)
    assert insert_comment_reply("tok", "cmt1", "Thank you") == "reply9"
    assert captured["url"] == "https://www.googleapis.com/youtube/v3/comments"
    assert captured["params"] == {"part": "snippet"}
    assert captured["json"]["snippet"]["parentId"] == "cmt1"


def test_validate_youtube_text_post_is_honest():
    errors = validate_post(
        {"caption": "Studio note", "platform_captions": {}},
        [{"platform": "youtube", "display_name": "Lumen", "status": "connected"}],
        [],
    )
    assert TEXT_POST_NOTE in errors
