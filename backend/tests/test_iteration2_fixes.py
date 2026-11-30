# Regression tests for iteration_1 fixes (regex escaping, AI platform validation, publish-now time, seed media, audits)
from datetime import datetime, timedelta, timezone

import pytest

from conftest import BASE_URL


def future(minutes=60 * 24):
    return (datetime.now(timezone.utc) + timedelta(minutes=minutes)).isoformat()


def chans(s, h=None):
    return {c["platform"]: c for c in s.get(f"{BASE_URL}/api/channels", headers=h or {}).json()}


# ---- Regex special characters in search ----
class TestRegexSearch:
    @pytest.mark.parametrize("path", ["posts", "conversations", "comments", "media"])
    @pytest.mark.parametrize("q", ["(", "[", "*", "+?", "\\", ".*"])
    def test_special_chars(self, owner, path, q):
        r = owner.get(f"{BASE_URL}/api/{path}", params={"q": q})
        assert r.status_code == 200, f"{path} q={q} -> {r.status_code}"
        assert isinstance(r.json(), list)

    def test_literal_match(self, owner):
        # ".*" must be literal, not match-all
        all_posts = owner.get(f"{BASE_URL}/api/posts").json()
        lit = owner.get(f"{BASE_URL}/api/posts", params={"q": ".*"}).json()
        assert len(lit) < len(all_posts)


# ---- AI platform validation ----
class TestAIPlatform:
    def test_hashtags_unknown(self, owner):
        r = owner.post(f"{BASE_URL}/api/ai/hashtags", json={"text": "hello", "platform": "myspace"})
        assert r.status_code == 422

    def test_variants_unknown(self, owner):
        r = owner.post(f"{BASE_URL}/api/ai/variants", json={"brief": "hello", "platform": "myspace"})
        assert r.status_code == 422

    def test_write_unknown(self, owner):
        r = owner.post(f"{BASE_URL}/api/ai/write/stream", json={"action": "generate", "brief": "hello", "platform": "myspace"})
        assert r.status_code == 422

    def test_hashtags_dedup(self, owner):
        r = owner.post(f"{BASE_URL}/api/ai/hashtags", json={"text": "Coffee coffee coffee shop opening, #coffee", "platform": "instagram"}, timeout=120)
        assert r.status_code == 200
        tags = r.json()["hashtags"]
        assert tags and len(tags) == len(set(tags)) and all(t.startswith("#") for t in tags)


# ---- Publish now on a future-scheduled post ----
class TestPublishNow:
    created = []

    def test_publish_now_sets_now(self, owner):
        c = chans(owner)
        p = owner.post(f"{BASE_URL}/api/posts", json={"caption": "TEST_publish_now_future", "channel_ids": [c["linkedin"]["id"]]}).json()
        self.created.append(p["id"])
        r = owner.post(f"{BASE_URL}/api/posts/{p['id']}/schedule", json={"scheduled_at": future(60 * 24 * 5)})
        assert r.status_code == 200
        r = owner.post(f"{BASE_URL}/api/posts/{p['id']}/publish")
        assert r.status_code == 200 and r.json()["status"] == "published"
        g = owner.get(f"{BASE_URL}/api/posts/{p['id']}").json()
        at = datetime.fromisoformat(g["scheduled_at"].replace("Z", "+00:00"))
        assert abs((datetime.now(timezone.utc) - at).total_seconds()) < 300, g["scheduled_at"]

    @classmethod
    def teardown_class(cls):
        from conftest import session_for, OWNER
        s = session_for(OWNER)
        for pid in cls.created:
            s.delete(f"{BASE_URL}/api/posts/{pid}")


# ---- Conversation patch validation + bulk comment audit ----
class TestSocialFixes:
    def test_conv_invalid(self, owner):
        conv = owner.get(f"{BASE_URL}/api/conversations").json()[0]
        assert owner.patch(f"{BASE_URL}/api/conversations/{conv['id']}", json={"status": "bogus"}).status_code == 422
        assert owner.patch(f"{BASE_URL}/api/conversations/{conv['id']}", json={"priority": "urgent"}).status_code == 422
        r = owner.patch(f"{BASE_URL}/api/conversations/{conv['id']}", json={"priority": conv["priority"]})
        assert r.status_code == 200 and r.json()["priority"] == conv["priority"]

    def test_bulk_audit(self, owner):
        cs = owner.get(f"{BASE_URL}/api/comments").json()
        target = cs[0]
        orig = target["status"]
        new = "flagged" if orig != "flagged" else "new"
        r = owner.post(f"{BASE_URL}/api/comments/bulk", json={"ids": [target["id"]], "status": new})
        assert r.status_code == 200 and r.json()["updated"] == 1
        try:
            ev = owner.get(f"{BASE_URL}/api/audit").json()
            assert any(e.get("action", e.get("type", "")) == f"comment.bulk_{new}" or f"comment.bulk_{new}" in str(e) for e in ev[:10])
        finally:
            owner.post(f"{BASE_URL}/api/comments/bulk", json={"ids": [target["id"]], "status": orig})
        assert owner.post(f"{BASE_URL}/api/comments/bulk", json={"ids": [target["id"]], "status": "bogus"}).status_code == 422


# ---- Seed: failed IG post has media; retry (schedule) succeeds in a fresh TEST workspace ----
class TestSeedRetry:
    def test_seed_failed_ig_retry(self, owner):
        r = owner.post(f"{BASE_URL}/api/workspaces", json={"name": "TEST_iter2_seed_ws", "with_sample": True})
        assert r.status_code == 200, r.text
        ws = r.json()["id"]
        h = {"X-Workspace-Id": ws}
        failed = owner.get(f"{BASE_URL}/api/posts", params={"status": "failed"}, headers=h).json()
        assert len(failed) == 1
        fp = failed[0]
        assert fp["media_ids"], "failed sample post has no media"
        r = owner.post(f"{BASE_URL}/api/posts/{fp['id']}/schedule", json={"scheduled_at": future(2), "timezone": "UTC"}, headers=h)
        assert r.status_code == 200, r.text
        assert r.json()["status"] == "scheduled"
        # Move back so background publisher doesn't need to run; leave workspace (no delete endpoint)
        owner.post(f"{BASE_URL}/api/posts/{fp['id']}/unschedule", headers=h)
