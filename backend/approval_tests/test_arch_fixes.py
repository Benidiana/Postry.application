"""Architecture fixes: ledger atomicity, weights, trial/BYO/fair-use plans.
Run: python -m pytest backend/approval_tests/test_arch_fixes.py
No network, no spend. Fake in-memory Mongo with conditional update."""
import asyncio
import sys
import types
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

# Stub core (no Mongo) before importing usage_ledger.
core = types.ModuleType("core")


class Coll:
    def __init__(self):
        self.docs = []

    async def insert_one(self, doc):
        if any(d.get("_id") == doc.get("_id") and "_id" in doc for d in self.docs):
            raise Exception("duplicate")
        self.docs.append(dict(doc))

    async def find_one(self, q, proj=None):
        for d in self.docs:
            if all(d.get(k) == v for k, v in q.items()):
                return dict(d)
        return None

    async def find_one_and_update(self, q, upd, return_document=None):
        for d in self.docs:
            ok = True
            for k, v in q.items():
                if isinstance(v, dict) and "$lte" in v:
                    ok &= d.get(k, 0) <= v["$lte"]
                else:
                    ok &= d.get(k) == v
            if ok:
                for k, inc in upd.get("$inc", {}).items():
                    d[k] = d.get(k, 0) + inc
                for k, val in upd.get("$set", {}).items():
                    d[k] = val
                return dict(d)
        return None

    async def update_one(self, q, upd):
        for d in self.docs:
            if all(d.get(k) == v for k, v in q.items()):
                for k, inc in upd.get("$inc", {}).items():
                    d[k] = d.get(k, 0) + inc
                for k, val in upd.get("$set", {}).items():
                    d[k] = val


class DB:
    def __init__(self):
        self.usage_counters, self.usage_ledger, self.workspaces = Coll(), Coll(), Coll()


core.db = DB()
core.now_iso = lambda: "2026-12-23T00:00:00+00:00"
sys.modules["core"] = core
for _name in ("fastapi", "pymongo"):
    if _name not in sys.modules:
        try:
            __import__(_name)
        except ImportError:
            _m = types.ModuleType(_name)
            if _name == "fastapi":
                class HTTPException(Exception):
                    def __init__(self, status_code=None, detail=None):
                        self.status_code, self.detail = status_code, detail
                _m.HTTPException = HTTPException
            else:
                _m.ReturnDocument = types.SimpleNamespace(AFTER=True)
            sys.modules[_name] = _m

import plans  # noqa: E402
import usage_ledger as ul  # noqa: E402


def run(coro):
    return asyncio.get_event_loop_policy().new_event_loop().run_until_complete(coro)


def test_weights():
    assert ul.weight("hashtags") == 1
    assert ul.weight("weekly") == 10
    assert ul.weight("assistant.image") == 25
    assert ul.weight("write.rewrite") == 3


def test_trial_and_fair_use_limits():
    assert ul.effective_limits("starter", True) == {
        "ai_credits": 50, "images": 0, "assist_turns": 5, "on_trial": True}
    assert ul.effective_limits("pro", True)["assist_turns"] == 20
    assert ul.effective_limits("team")["ai_credits"] == 5000  # fair use, not unlimited
    card = plans.public_card("team")
    assert "across your accounts" in " ".join(card["features"])
    assert card["posts"] is None and card["for_you_drafts"] == 200
    assert "100 hosted images" in " ".join(card["features"])


def test_atomic_reserve_limit_and_release():
    async def go():
        e1 = await ul.reserve("ws1", "assist_turns", 1, 2, provider="grok", action="assist.turn")
        await ul.reserve("ws1", "assist_turns", 1, 2, provider="muse", action="agent.task")
        try:
            await ul.reserve("ws1", "assist_turns", 1, 2, provider="muse", action="agent.task")
            raise AssertionError("third turn must 402: shared pool")
        except Exception as exc:
            assert getattr(exc, "status_code", None) == 402
        await ul.release(e1)
        await ul.release(e1)  # idempotent
        assert await ul.used("ws1", "assist_turns") == 1
        await ul.reserve("ws1", "assist_turns", 1, 2, provider="grok", action="assist.turn")
        assert await ul.used("ws1", "assist_turns") == 2
    run(go())


def test_byo_gate():
    async def go():
        await core.db.workspaces.insert_one(
            {"id": "ws-starter", "plan": "starter", "google_ai_api_key": "enc"})
        await core.db.workspaces.insert_one(
            {"id": "ws-pro", "plan": "pro", "google_ai_api_key": "enc"})
        s = await ul.workspace_state("ws-starter")
        assert s["byo_connected"] and not s["byo_allowed"]  # downgrade-safe
        assert (await ul.workspace_state("ws-pro"))["byo_allowed"]
    run(go())


if __name__ == "__main__":
    for name, fn in sorted(dict(globals()).items()):
        if name.startswith("test_"):
            fn()
            print("pass", name)
