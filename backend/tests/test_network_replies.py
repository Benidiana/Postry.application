"""Public replies on X and Bluesky. Sample threads stay local."""
import os

os.environ["POSTRY_DEV_AUTH"] = "1"
os.environ.pop("MONGO_URL", None)
os.environ.pop("CLERK_SECRET_KEY", None)
os.environ.pop("CLERK_PUBLISHABLE_KEY", None)
os.environ.setdefault("DB_NAME", "postry_replies_test")

from starlette.testclient import TestClient  # noqa: E402

from core import db, encrypt, new_id, now_iso  # noqa: E402
from server import app  # noqa: E402

client = TestClient(app)
OWNER = {"Authorization": "Bearer dev", "X-Dev-Role": "owner"}


def _run(coro):
    import asyncio
    try:
        loop = asyncio.get_event_loop()
        if loop.is_running():
            raise RuntimeError("running")
        return loop.run_until_complete(coro)
    except RuntimeError:
        return asyncio.run(coro)


def test_sample_inbox_reply_stays_local():
    convs = client.get("/api/conversations", headers=OWNER).json()
    sample = next(c for c in convs if c.get("is_sample"))
    sent = client.post(f"/api/conversations/{sample['id']}/messages", headers=OWNER, json={"text": "Thanks, we will help."})
    assert sent.status_code == 200, sent.text
    assert sent.json()["delivery"] == "sample"


def test_x_comment_reply_is_sent(monkeypatch):
    me = client.get("/api/me", headers=OWNER).json()
    channel_id = new_id()
    comment_id = new_id()

    async def plant():
        await db.channels.insert_one({
            "id": channel_id, "workspace_id": me["workspace_id"], "platform": "x",
            "display_name": "Real X", "handle": "@real", "external_id": "999",
            "status": "connected", "is_sample": False, "credentials": encrypt("token"),
        })
        await db.comments.insert_one({
            "id": comment_id, "workspace_id": me["workspace_id"], "channel_id": channel_id,
            "platform": "x", "type": "mention", "author": {"name": "Ada", "handle": "@ada"},
            "text": "Hello", "status": "new", "post_id": "", "external_id": "12345",
            "cid": "", "replies": [], "is_sample": False, "created_at": now_iso(),
        })

    _run(plant())

    def fake_reply(token, tweet_id, text):
        assert token == "token"
        assert tweet_id == "12345"
        assert text == "Thanks Ada"
        return "67890"

    async def bearer(_channel):
        return "token"

    monkeypatch.setattr("network_replies.x_bearer", bearer)
    monkeypatch.setattr("network_replies.reply_tweet", fake_reply)
    sent = client.post(f"/api/comments/{comment_id}/reply", headers=OWNER, json={"text": "Thanks Ada"})
    assert sent.status_code == 200, sent.text
    body = sent.json()
    assert body["status"] == "replied"
    assert body["replies"][-1]["external_id"] == "67890"


def test_youtube_comment_reply_is_sent(monkeypatch):
    me = client.get("/api/me", headers=OWNER).json()
    channel_id = new_id()
    comment_id = new_id()

    async def plant():
        await db.channels.insert_one({
            "id": channel_id, "workspace_id": me["workspace_id"], "platform": "youtube",
            "display_name": "Real YT", "handle": "@real", "external_id": "UC999",
            "status": "connected", "is_sample": False, "credentials": encrypt("token"),
        })
        await db.comments.insert_one({
            "id": comment_id, "workspace_id": me["workspace_id"], "channel_id": channel_id,
            "platform": "youtube", "type": "comment", "author": {"name": "Riley", "handle": "@riley"},
            "text": "Nice Short", "status": "new", "post_id": "", "external_id": "cmt-yt-1",
            "cid": "thread-1", "replies": [], "is_sample": False, "created_at": now_iso(),
        })

    _run(plant())

    def fake_reply(token, parent_id, text):
        assert token == "token"
        assert parent_id == "cmt-yt-1"
        assert text == "Thanks Riley"
        return "yt-reply-1"

    async def bearer(_channel):
        return "token"

    monkeypatch.setattr("network_replies.youtube_bearer", bearer)
    monkeypatch.setattr("network_replies.insert_comment_reply", fake_reply)
    sent = client.post(f"/api/comments/{comment_id}/reply", headers=OWNER, json={"text": "Thanks Riley"})
    assert sent.status_code == 200, sent.text
    body = sent.json()
    assert body["status"] == "replied"
    assert body["replies"][-1]["external_id"] == "yt-reply-1"


def test_other_networks_stay_blocked():
    me = client.get("/api/me", headers=OWNER).json()
    channel_id = new_id()
    comment_id = new_id()

    async def plant():
        await db.channels.insert_one({
            "id": channel_id, "workspace_id": me["workspace_id"], "platform": "linkedin",
            "display_name": "Real LI", "handle": "li", "external_id": "li-1",
            "status": "connected", "is_sample": False, "credentials": encrypt("token"),
        })
        await db.comments.insert_one({
            "id": comment_id, "workspace_id": me["workspace_id"], "channel_id": channel_id,
            "platform": "linkedin", "type": "comment", "author": {"name": "Bo", "handle": "bo"},
            "text": "Nice", "status": "new", "post_id": "", "external_id": "urn:li:1",
            "replies": [], "is_sample": False, "created_at": now_iso(),
        })

    _run(plant())
    sent = client.post(f"/api/comments/{comment_id}/reply", headers=OWNER, json={"text": "Thanks"})
    assert sent.status_code == 409


def test_sync_imports_a_mention_once(monkeypatch):
    me = client.get("/api/me", headers=OWNER).json()
    channel_id = new_id()

    async def plant():
        await db.channels.insert_one({
            "id": channel_id, "workspace_id": me["workspace_id"], "platform": "x",
            "display_name": "Sync X", "handle": "@sync", "external_id": "42",
            "status": "connected", "is_sample": False, "credentials": encrypt("token"),
            "mentions_synced_at": "",
        })

    _run(plant())

    def mentions(_token, _user_id):
        return [{
            "external_id": "555", "cid": "", "kind": "mention",
            "author_name": "Ada", "author_handle": "@ada", "text": "Hey @sync", "created_at": now_iso(),
        }]

    async def bearer(_channel):
        return "token"

    monkeypatch.setattr("network_replies.x_bearer", bearer)
    monkeypatch.setattr("network_replies.list_mentions", mentions)
    first = client.post("/api/mentions/sync", headers=OWNER)
    assert first.status_code == 200, first.text
    assert first.json()["added"] == 1
    second = client.post("/api/mentions/sync", headers=OWNER)
    assert second.json()["added"] == 0
    comments = client.get("/api/comments", headers=OWNER).json()
    assert any(c.get("external_id") == "555" and c["is_sample"] is False for c in comments)
