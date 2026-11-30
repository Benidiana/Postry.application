import time
from datetime import datetime, timedelta, timezone

import pytest
import requests

from conftest import BASE_URL, VIEWER


def future(minutes=60 * 24):
    return (datetime.now(timezone.utc) + timedelta(minutes=minutes)).isoformat()


def chans(s):
    return {c["platform"]: c for c in s.get(f"{BASE_URL}/api/channels").json()}


# ---- Auth ----
class TestAuth:
    @pytest.mark.parametrize("path", ["/api/me", "/api/posts", "/api/channels", "/api/conversations", "/api/workspace", "/api/ai/status"])
    def test_401_without_token(self, path):
        assert requests.get(f"{BASE_URL}{path}").status_code == 401

    def test_200_with_token(self, owner):
        r = owner.get(f"{BASE_URL}/api/me")
        assert r.status_code == 200
        d = r.json()
        assert d["email"] == "owner+clerk_test@example.com" and d["role"] == "owner"


# ---- Seeding, isolation, roles (sequential) ----
class TestWorkspaceSecurity:
    def test_new_user_seeded(self, viewer):
        me = viewer.get(f"{BASE_URL}/api/me").json()
        assert me["role"] == "owner"
        for path in ["channels", "conversations", "comments", "posts", "media", "notifications"]:
            r = viewer.get(f"{BASE_URL}/api/{path}")
            assert r.status_code == 200, path
            items = r.json()
            items = items.get("items", items) if isinstance(items, dict) else items
            assert len(items) > 0, f"{path} empty"
            assert all(i.get("is_sample") for i in items), f"{path} not all sample"

    def test_isolation(self, owner, viewer):
        a_ws = owner.get(f"{BASE_URL}/api/me").json()["workspace_id"]
        b_ws = viewer.get(f"{BASE_URL}/api/me").json()["workspace_id"]
        assert a_ws != b_ws
        post_id = owner.get(f"{BASE_URL}/api/posts").json()[0]["id"]
        conv_id = owner.get(f"{BASE_URL}/api/conversations").json()[0]["id"]
        assert viewer.get(f"{BASE_URL}/api/posts/{post_id}").status_code == 404
        assert viewer.get(f"{BASE_URL}/api/conversations/{conv_id}").status_code == 404
        r = viewer.get(f"{BASE_URL}/api/me", headers={"X-Workspace-Id": a_ws})
        assert r.json()["workspace_id"] == b_ws
        assert viewer.get(f"{BASE_URL}/api/posts/{post_id}", headers={"X-Workspace-Id": a_ws}).status_code == 404

    def test_roles(self, owner, viewer):
        a_ws = owner.get(f"{BASE_URL}/api/me").json()["workspace_id"]
        owner_uid = owner.get(f"{BASE_URL}/api/me").json()["user_id"]
        b_uid = viewer.get(f"{BASE_URL}/api/me").json()["user_id"]
        r = owner.post(f"{BASE_URL}/api/workspace/invites", json={"email": VIEWER, "role": "viewer"})
        assert r.status_code == 200 and r.json()["status"] == "added"
        try:
            h = {"X-Workspace-Id": a_ws}
            me = viewer.get(f"{BASE_URL}/api/me", headers=h).json()
            assert me["workspace_id"] == a_ws and me["role"] == "viewer"
            assert viewer.get(f"{BASE_URL}/api/posts", headers=h).status_code == 200
            assert viewer.post(f"{BASE_URL}/api/posts", json={"caption": "TEST_x"}, headers=h).status_code == 403
            pid = owner.get(f"{BASE_URL}/api/posts").json()[0]["id"]
            assert viewer.patch(f"{BASE_URL}/api/posts/{pid}", json={"caption": "TEST_hack"}, headers=h).status_code == 403
            assert viewer.patch(f"{BASE_URL}/api/workspace", json={"name": "hack"}, headers=h).status_code == 403
            assert viewer.get(f"{BASE_URL}/api/audit", headers=h).status_code == 403
            r = owner.patch(f"{BASE_URL}/api/workspace/members/{owner_uid}", json={"role": "editor"})
            assert r.status_code == 409
        finally:
            owner.delete(f"{BASE_URL}/api/workspace/members/{b_uid}")
        assert viewer.get(f"{BASE_URL}/api/me", headers={"X-Workspace-Id": a_ws}).json()["workspace_id"] != a_ws


# ---- Posts lifecycle ----
class TestPosts:
    created = []

    def _new(self, owner, **kw):
        r = owner.post(f"{BASE_URL}/api/posts", json={"caption": "TEST_post caption", **kw})
        assert r.status_code == 200, r.text
        p = r.json()
        self.created.append(p["id"])
        return p

    def test_draft_patch_get(self, owner):
        p = self._new(owner)
        assert p["status"] == "draft"
        r = owner.patch(f"{BASE_URL}/api/posts/{p['id']}", json={"caption": "TEST_updated"})
        assert r.status_code == 200 and r.json()["caption"] == "TEST_updated"
        assert owner.get(f"{BASE_URL}/api/posts/{p['id']}").json()["caption"] == "TEST_updated"

    def test_schedule_validation(self, owner):
        c = chans(owner)
        p = self._new(owner)
        u = f"{BASE_URL}/api/posts/{p['id']}/schedule"
        r = owner.post(u, json={"scheduled_at": future()})
        assert r.status_code == 422 and "channel" in str(r.json()).lower()
        owner.patch(f"{BASE_URL}/api/posts/{p['id']}", json={"channel_ids": [c["linkedin"]["id"]]})
        r = owner.post(u, json={"scheduled_at": (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()})
        assert r.status_code == 422 and "past" in str(r.json()).lower()
        owner.patch(f"{BASE_URL}/api/posts/{p['id']}", json={"channel_ids": [c["x"]["id"]], "caption": "a" * 281})
        r = owner.post(u, json={"scheduled_at": future()})
        assert r.status_code == 422 and "281" in str(r.json())
        owner.patch(f"{BASE_URL}/api/posts/{p['id']}", json={"channel_ids": [c["instagram"]["id"]], "caption": "TEST_ig"})
        r = owner.post(u, json={"scheduled_at": future()})
        assert r.status_code == 422 and "media" in str(r.json()).lower()

    def test_schedule_unschedule_duplicate_archive(self, owner):
        c = chans(owner)
        p = self._new(owner, channel_ids=[c["linkedin"]["id"]])
        r = owner.post(f"{BASE_URL}/api/posts/{p['id']}/schedule", json={"scheduled_at": future()})
        assert r.status_code == 200 and r.json()["status"] == "scheduled"
        r = owner.post(f"{BASE_URL}/api/posts/{p['id']}/unschedule")
        assert r.status_code == 200 and r.json()["status"] == "draft"
        r = owner.post(f"{BASE_URL}/api/posts/{p['id']}/duplicate")
        assert r.status_code == 200 and r.json()["id"] != p["id"] and r.json()["status"] == "draft"
        self.created.append(r.json()["id"])
        assert owner.delete(f"{BASE_URL}/api/posts/{p['id']}").status_code == 200
        assert owner.get(f"{BASE_URL}/api/posts/{p['id']}").json()["status"] == "archived"

    def test_publish_now_sample(self, owner):
        c = chans(owner)
        p = self._new(owner, channel_ids=[c["linkedin"]["id"]])
        r = owner.post(f"{BASE_URL}/api/posts/{p['id']}/publish")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["status"] == "published"
        assert "not sent" in d["deliveries"][0].get("note", "").lower()
        assert owner.post(f"{BASE_URL}/api/posts/{p['id']}/publish").status_code == 409

    def test_queue_reorder(self, owner):
        c = chans(owner)
        a = self._new(owner, channel_ids=[c["linkedin"]["id"]])
        b = self._new(owner, channel_ids=[c["linkedin"]["id"]])
        ta, tb = future(60 * 24 * 300), future(60 * 24 * 301)
        owner.post(f"{BASE_URL}/api/posts/{a['id']}/schedule", json={"scheduled_at": ta})
        owner.post(f"{BASE_URL}/api/posts/{b['id']}/schedule", json={"scheduled_at": tb})
        sa = owner.get(f"{BASE_URL}/api/posts/{a['id']}").json()["scheduled_at"]
        sb = owner.get(f"{BASE_URL}/api/posts/{b['id']}").json()["scheduled_at"]
        r = owner.post(f"{BASE_URL}/api/queue/reorder", json={"ids": [b["id"], a["id"]]})
        assert r.status_code == 200
        assert owner.get(f"{BASE_URL}/api/posts/{b['id']}").json()["scheduled_at"] == sa
        assert owner.get(f"{BASE_URL}/api/posts/{a['id']}").json()["scheduled_at"] == sb

    def test_background_publisher(self, owner):
        c = chans(owner)
        p = self._new(owner, channel_ids=[c["bluesky"]["id"]])
        r = owner.post(f"{BASE_URL}/api/posts/{p['id']}/schedule", json={"scheduled_at": future(0.5)})
        assert r.status_code == 200
        status = None
        for _ in range(16):
            time.sleep(5)
            status = owner.get(f"{BASE_URL}/api/posts/{p['id']}").json()["status"]
            if status == "published":
                break
        assert status == "published"

    @classmethod
    def teardown_class(cls):
        from conftest import session_for, OWNER
        s = session_for(OWNER)
        for pid in cls.created:
            s.delete(f"{BASE_URL}/api/posts/{pid}")


# ---- AI (Gemini) ----
def sse_text(resp):
    import json
    out = ""
    for line in resp.iter_lines(decode_unicode=True):
        if line and line.startswith("data: "):
            try:
                out += json.loads(line[6:]).get("delta", "")
            except Exception:
                pass
    return out


class TestAI:
    def test_write_stream_and_usage(self, owner):
        before = owner.get(f"{BASE_URL}/api/ai/status").json()
        assert before["configured"] is True
        r = owner.post(f"{BASE_URL}/api/ai/write/stream", json={"action": "generate", "brief": "TEST launch of our spring candle line", "platform": "x"}, stream=True, timeout=120)
        assert r.status_code == 200
        txt = sse_text(r)
        assert len(txt) > 20
        for action in ("shorten", "rewrite"):
            r = owner.post(f"{BASE_URL}/api/ai/write/stream", json={"action": action, "text": txt, "platform": "x"}, stream=True, timeout=120)
            assert r.status_code == 200 and len(sse_text(r)) > 10
        after = owner.get(f"{BASE_URL}/api/ai/status").json()
        assert after["requests_this_month"] > before["requests_this_month"]

    def test_write_validation(self, owner):
        assert owner.post(f"{BASE_URL}/api/ai/write/stream", json={"action": "generate", "brief": ""}).status_code == 422

    def test_variants_hashtags_repurpose(self, owner):
        r = owner.post(f"{BASE_URL}/api/ai/variants", json={"brief": "TEST coffee shop opening", "platform": "linkedin"}, timeout=120)
        assert r.status_code == 200 and len(r.json()["variants"]) >= 2
        r = owner.post(f"{BASE_URL}/api/ai/hashtags", json={"text": "Our new coffee shop opens Monday", "platform": "instagram"}, timeout=120)
        assert r.status_code == 200 and all(h.startswith("#") for h in r.json()["hashtags"]) and r.json()["hashtags"]
        r = owner.post(f"{BASE_URL}/api/ai/repurpose", json={"source": "We opened a coffee shop in Lisbon with local beans.", "targets": ["x", "linkedin"]}, timeout=120)
        assert r.status_code == 200
        res = r.json()["results"]
        assert res["x"] and res["linkedin"]

    def test_reply_and_summary(self, owner):
        conv = owner.get(f"{BASE_URL}/api/conversations").json()[0]["id"]
        r = owner.post(f"{BASE_URL}/api/ai/reply-suggestions", json={"conversation_id": conv}, timeout=120)
        assert r.status_code == 200 and len(r.json()["suggestions"]) == 3
        r = owner.post(f"{BASE_URL}/api/ai/summary", json={"conversation_id": conv}, timeout=120)
        assert r.status_code == 200 and r.json().get("summary")

    def test_voice_analyze(self, owner):
        v = owner.get(f"{BASE_URL}/api/voice").json()
        r = owner.post(f"{BASE_URL}/api/ai/voice/analyze", timeout=120)
        if not v.get("examples"):
            assert r.status_code == 422
        else:
            assert r.status_code == 200 and r.json().get("personality")

    def test_assistant(self, owner):
        r = owner.post(f"{BASE_URL}/api/ai/assistant/stream", json={"message": "TEST write a one-line X post about tea", "page": "home"}, stream=True, timeout=120)
        assert r.status_code == 200
        txt = sse_text(r)
        assert len(txt) > 5
        time.sleep(1)
        h = owner.get(f"{BASE_URL}/api/ai/assistant/history").json()
        assert any(m["role"] == "assistant" for m in h)


# ---- Social endpoints ----
class TestSocial:
    def test_oauth_412(self, owner):
        r = owner.post(f"{BASE_URL}/api/channels/linkedin/oauth/start")
        assert r.status_code == 412
        assert "LINKEDIN_CLIENT_ID" in str(r.json())

    def test_bluesky_invalid(self, owner):
        r = owner.post(f"{BASE_URL}/api/channels/bluesky", json={"handle": "nonexistent-test-xyz.bsky.social", "app_password": "aaaa-bbbb-cccc-dddd"}, timeout=30)
        assert r.status_code == 400

    def test_reply_conversation_sample(self, owner):
        conv = owner.get(f"{BASE_URL}/api/conversations").json()[0]["id"]
        r = owner.post(f"{BASE_URL}/api/conversations/{conv}/messages", json={"text": "TEST_reply thanks!"})
        assert r.status_code == 200 and r.json()["delivery"] == "sample"
        d = owner.get(f"{BASE_URL}/api/conversations/{conv}").json()
        assert any(m["text"] == "TEST_reply thanks!" for m in d["messages"])

    def test_regex_injection(self, owner):
        r = owner.get(f"{BASE_URL}/api/posts", params={"q": "("})
        assert r.status_code == 200, f"unescaped regex -> {r.status_code}"
