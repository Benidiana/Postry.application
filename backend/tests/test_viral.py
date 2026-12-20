# Viral Library API tests: seed, filters, sort, trending, score, CRUD, roles, isolation, preset
import concurrent.futures
from datetime import datetime, timedelta, timezone

import pytest

from conftest import BASE_URL, VIEWER

V = f"{BASE_URL}/api/viral"


@pytest.fixture(scope="module")
def created(owner):
    ids = []
    yield ids
    for i in ids:
        owner.delete(f"{V}/{i}")


def _all(s, **params):
    r = s.get(V, params=params)
    assert r.status_code == 200, r.text
    return r.json()


# ---- Seed + shape ----
class TestSeed:
    def test_seeded_12_sample(self, owner):
        items = _all(owner)
        samples = [p for p in items if p.get("is_sample")]
        assert len(samples) == 12, len(samples)
        for p in items:
            assert "_id" not in p
            assert p["score"] == round(p["views"] / max(p["followers"], 1), 1)
            assert isinstance(p["trending"], bool)

    def test_trending_rule(self, owner):
        cutoff = (datetime.now(timezone.utc) - timedelta(hours=24)).isoformat()
        items = _all(owner)
        for p in items:
            assert p["trending"] == (p["posted_at"] >= cutoff and p["views"] >= 100000), p["author_handle"]
        assert any(p["trending"] for p in items)

    def test_concurrent_first_seed_no_duplicates(self, owner):
        wss = owner.get(f"{BASE_URL}/api/workspaces").json()
        ws = next((w for w in wss if w.get("name") == "TEST_iter2_seed_ws"), None)
        if not ws:
            pytest.skip("no TEST workspace")
        h = {"X-Workspace-Id": ws["id"]}
        with concurrent.futures.ThreadPoolExecutor(6) as ex:
            list(ex.map(lambda _: owner.get(V, headers=h), range(6)))
        n = len([p for p in owner.get(V, headers=h).json() if p.get("is_sample")])
        assert n == 12, f"race seeded {n} sample posts"


# ---- Filters + sort ----
class TestFilters:
    def test_min_views(self, owner):
        items = _all(owner, min_views=500000)
        assert items and all(p["views"] >= 500000 for p in items)

    def test_days(self, owner):
        cutoff = (datetime.now(timezone.utc) - timedelta(days=1, minutes=1)).isoformat()
        items = _all(owner, days=1)
        assert items and all(p["posted_at"] >= cutoff for p in items)
        assert len(items) < len(_all(owner))

    def test_max_followers(self, owner):
        items = _all(owner, max_followers=5000)
        assert items and all(p["followers"] <= 5000 for p in items)

    def test_min_score(self, owner):
        items = _all(owner, min_score=100)
        assert items and all(p["score"] >= 100 for p in items)

    def test_formats(self, owner):
        items = _all(owner, formats="launch,list")
        assert items and {p["format"] for p in items} <= {"launch", "list"}
        assert {p["format"] for p in items} == {"launch", "list"}

    def test_keywords_or(self, owner):
        a = _all(owner, keywords="cold email")
        b = _all(owner, keywords="pricing")
        both = _all(owner, keywords="cold email,pricing")
        assert a and b and len(both) == len({p["id"] for p in a + b})

    def test_author(self, owner):
        items = _all(owner, author="@theomarsh,ines-duarte")
        assert {p["author_handle"] for p in items} == {"@theomarsh", "ines-duarte"}

    def test_q(self, owner):
        items = _all(owner, q="GUIDE")
        assert items and all("guide" in p["text"].lower() for p in items)

    @pytest.mark.parametrize("q", ["(", "[", "*", "+?", "\\", ".*"])
    def test_q_regex_safe(self, owner, q):
        r = owner.get(V, params={"q": q})
        assert r.status_code == 200

    def test_q_dotstar_literal(self, owner):
        assert _all(owner, q=".*") == []

    @pytest.mark.parametrize("sort,key", [("views", "views"), ("score", "score"), ("likes", "likes"), ("newest", "posted_at")])
    def test_sort(self, owner, sort, key):
        vals = [p[key] for p in _all(owner, sort=sort)]
        assert vals == sorted(vals, reverse=True)

    def test_combined(self, owner):
        items = _all(owner, min_views=100000, max_followers=25000, formats="launch", sort="score")
        assert all(p["views"] >= 100000 and p["followers"] <= 25000 and p["format"] == "launch" for p in items)


# ---- CRUD / roles / isolation ----
class TestCrud:
    def test_save_and_delete(self, owner, created):
        body = {"platform": "x", "author_name": "TEST_Author", "author_handle": "@test_author", "followers": 1000,
                "text": "TEST_viral post zebraquux", "views": 50000, "likes": 10, "format": "thread"}
        r = owner.post(V, json=body)
        assert r.status_code == 200, r.text
        d = r.json()
        created.append(d["id"])
        assert d["score"] == 50.0 and d["is_sample"] is False and "_id" not in d
        found = _all(owner, q="zebraquux")
        assert len(found) == 1 and found[0]["id"] == d["id"]
        assert owner.delete(f"{V}/{d['id']}").status_code == 200
        assert _all(owner, q="zebraquux") == []
        assert owner.delete(f"{V}/{d['id']}").status_code == 404

    @pytest.mark.parametrize("body", [
        {"author_name": "", "text": "x"}, {"author_name": "A", "text": "  "}, {"author_name": "A", "text": "x", "format": "bogus"}, {"text": "x"}])
    def test_save_422(self, owner, body):
        assert owner.post(V, json=body).status_code == 422

    def test_isolation(self, owner, viewer, created):
        r = owner.post(V, json={"author_name": "TEST_iso", "text": "TEST_iso post", "format": "story"})
        pid = r.json()["id"]
        created.append(pid)
        assert pid not in [p["id"] for p in viewer.get(V).json()]
        assert viewer.delete(f"{V}/{pid}").status_code == 404
        assert pid in [p["id"] for p in _all(owner)]

    def test_viewer_403(self, owner, viewer, created):
        a_ws = owner.get(f"{BASE_URL}/api/me").json()["workspace_id"]
        b_uid = viewer.get(f"{BASE_URL}/api/me").json()["user_id"]
        r = owner.post(f"{BASE_URL}/api/workspace/invites", json={"email": VIEWER, "role": "viewer"})
        assert r.status_code == 200
        try:
            h = {"X-Workspace-Id": a_ws}
            assert viewer.get(V, headers=h).status_code == 200
            assert viewer.post(V, json={"author_name": "TEST_v", "text": "TEST_v"}, headers=h).status_code == 403
            sid = _all(owner)[0]["id"]
            assert viewer.delete(f"{V}/{sid}", headers=h).status_code == 403
            # viewer has own preset in that workspace
            assert viewer.get(f"{V}/preset", headers=h).status_code == 200
        finally:
            owner.delete(f"{BASE_URL}/api/workspace/members/{b_uid}")


# ---- Import from X ----
class TestImportX:
    def test_import_requires_channel(self, owner):
        r = owner.post(f"{V}/import/x", json={"sources": ["bookmarks", "likes"]})
        assert r.status_code == 412, r.text
        assert "Connect" in r.json()["detail"]

    def test_import_422_empty_sources(self, owner):
        assert owner.post(f"{V}/import/x", json={"sources": []}).status_code == 422

    def test_import_422_search_without_query(self, owner):
        r = owner.post(f"{V}/import/x", json={"sources": ["search"], "query": ""})
        # No X channel yet → 412 takes precedence once validation of query happens after channel check.
        # With no channel: 412. With channel and empty query/keywords: 422.
        assert r.status_code in (412, 422), r.text

    def test_viewer_cannot_import(self, owner, viewer):
        a_ws = owner.get(f"{BASE_URL}/api/me").json()["workspace_id"]
        b_uid = viewer.get(f"{BASE_URL}/api/me").json()["user_id"]
        r = owner.post(f"{BASE_URL}/api/workspace/invites", json={"email": VIEWER, "role": "viewer"})
        assert r.status_code == 200
        try:
            h = {"X-Workspace-Id": a_ws}
            assert viewer.post(f"{V}/import/x", json={"sources": ["likes"]}, headers=h).status_code == 403
        finally:
            owner.delete(f"{BASE_URL}/api/workspace/members/{b_uid}")


# ---- Engage (like / reply) ----
class TestEngage:
    def test_like_requires_channel(self, owner):
        r = owner.post(f"{V}/engage/like", json={"external_id": "1234567890", "liked": True, "platform": "x"})
        assert r.status_code == 412, r.text

    def test_like_rejects_non_numeric_x(self, owner):
        r = owner.post(f"{V}/engage/like", json={"external_id": "abc", "liked": True, "platform": "x"})
        assert r.status_code == 422, r.text

    def test_like_bluesky_requires_channel(self, owner):
        r = owner.post(f"{V}/engage/like", json={"external_id": "at://did:plc:x/app.bsky.feed.post/abc", "liked": True, "platform": "bluesky"})
        assert r.status_code == 412, r.text

    def test_reply_requires_text(self, owner):
        r = owner.post(f"{V}/engage/reply", json={"external_id": "1234567890", "text": "  ", "platform": "x"})
        assert r.status_code == 422, r.text

    def test_reply_requires_channel(self, owner):
        r = owner.post(f"{V}/engage/reply", json={"external_id": "1234567890", "text": "Nice post", "platform": "x"})
        assert r.status_code == 412, r.text

    def test_like_youtube_requires_channel(self, owner):
        r = owner.post(f"{V}/engage/like", json={"external_id": "dQw4w9wgGcQ", "liked": True, "platform": "youtube"})
        assert r.status_code == 412, r.text

    def test_like_threads_capability(self, owner):
        r = owner.post(f"{V}/engage/like", json={"external_id": "t1", "liked": True, "platform": "threads"})
        assert r.status_code == 409, r.text

    def test_reply_linkedin_capability(self, owner):
        r = owner.post(f"{V}/engage/reply", json={"external_id": "urn:li:share:1", "text": "Hi", "platform": "linkedin"})
        assert r.status_code == 409, r.text


# ---- Discover by topic ----
class TestDiscover:
    def test_discover_trending_defaults(self, owner):
        r = owner.get(f"{V}/discover")
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["mode"] == "trending"
        assert isinstance(body["posts"], list)
        assert len(body["posts"]) <= 10
        if body["posts"]:
            scores = [p["score"] for p in body["posts"]]
            assert scores == sorted(scores, reverse=True)

    def test_discover_topic_falls_back_to_library(self, owner):
        r = owner.get(f"{V}/discover", params={"topic": "GUIDE", "min_likes": 0})
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["topic"] == "GUIDE"
        assert body["source"] == "library" or "x" in str(body["source"]) or "youtube" in str(body["source"])
        assert isinstance(body["posts"], list)
        if body["source"] == "library":
            assert body["posts"]
            assert all(p.get("saved") for p in body["posts"])
            assert body["posts"][0]["score"] >= body["posts"][-1]["score"]

    def test_discover_author_falls_back_to_library(self, owner):
        r = owner.get(f"{V}/discover", params={"author": "@theomarsh", "min_likes": 0})
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["mode"] == "author"
        assert body["source"] == "library" or "x" in str(body["source"]) or "youtube" in str(body["source"])
        if body["source"] == "library":
            assert body["posts"]
            assert all("theomarsh" in (p.get("author_handle") or "").lower() or "theo" in (p.get("author_name") or "").lower() for p in body["posts"])

    def test_discover_save_422(self, owner):
        assert owner.post(f"{V}/discover/save", json={"posts": []}).status_code == 422


# ---- Preset ----
class TestPreset:
    def test_preset_roundtrip(self, owner):
        orig = owner.get(f"{V}/preset").json()
        try:
            body = {"keywords": ["launch", "pricing"], "authors": ["@theomarsh"], "sort": "views", "min_views": 10000, "days": 7,
                    "max_followers": 25000, "min_score": 5, "formats": ["launch"], "notify_enabled": True, "notify_min": 5}
            r = owner.put(f"{V}/preset", json=body)
            assert r.status_code == 200, r.text
            g = owner.get(f"{V}/preset").json()
            for k, v in body.items():
                assert g[k] == v, k
            assert "_id" not in g
            assert owner.put(f"{V}/preset", json={**body, "formats": ["nope"]}).status_code == 422
        finally:
            keep = {k: orig[k] for k in ["keywords", "authors", "sort", "min_views", "days", "max_followers", "min_score", "formats", "notify_enabled", "notify_min"] if k in orig}
            owner.put(f"{V}/preset", json=keep)

    def test_preset_per_user(self, owner, viewer):
        g = viewer.get(f"{V}/preset").json()
        assert g.get("user_id") != owner.get(f"{BASE_URL}/api/me").json()["user_id"]
