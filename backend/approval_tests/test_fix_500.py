"""Regression: agent task HTTP 500 after arch deploy.

Root cause: usage_ledger rows always carried idempotency_key=None and
server.py created a unique SPARSE index on it. MongoDB sparse indexes
still index explicit nulls, so the second reservation in one task
(ai_credits after assist_turns) raised DuplicateKeyError -> 500.
Fix: omit the field when absent, partial string-only index, counter
rollback on insert failure. This fake enforces sparse-unique semantics.
Run: python -m pytest backend/approval_tests/test_fix_500.py
"""
import asyncio
import sys
import types
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
core = types.ModuleType("core")


class Coll:
    def __init__(self, sparse_unique_key=None):
        self.docs = []
        self.sparse_unique_key = sparse_unique_key
        self.fail_inserts = False

    async def insert_one(self, doc):
        if self.fail_inserts:
            raise Exception("insert failed")
        if any("_id" in doc and d.get("_id") == doc["_id"] for d in self.docs):
            raise Exception("duplicate _id")
        k = self.sparse_unique_key
        if k and k in doc:  # sparse: missing excluded, explicit null indexed
            if any(k in d and d[k] == doc[k] for d in self.docs):
                raise Exception("E11000 duplicate key (sparse unique)")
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
        self.usage_counters = Coll()
        self.usage_ledger = Coll(sparse_unique_key="idempotency_key")
        self.workspaces = Coll()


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

import usage_ledger as ul  # noqa: E402


def run(coro):
    return asyncio.get_event_loop_policy().new_event_loop().run_until_complete(coro)


def test_two_reserves_one_task_no_500():
    async def go():
        # Exactly run_task's pair, repeatedly (screenshot: 3 attempts).
        for _ in range(3):
            await ul.reserve("ws1", "assist_turns", 1, None,
                             provider="muse", action="agent.task")
            await ul.reserve("ws1", "ai_credits", 5, None,
                             provider="muse", action="agent.task")
        assert all("idempotency_key" not in d for d in core.db.usage_ledger.docs)
        assert await ul.used("ws1", "assist_turns") == 3
    run(go())


def test_idempotency_key_still_dedupes():
    async def go():
        e1 = await ul.reserve("ws2", "ai_credits", 3, None, provider="gemini",
                              action="write", idempotency_key="k-1")
        e2 = await ul.reserve("ws2", "ai_credits", 3, None, provider="gemini",
                              action="write", idempotency_key="k-1")
        assert e1 == e2
    run(go())


def test_counter_rolled_back_on_insert_failure():
    async def go():
        core.db.usage_ledger.fail_inserts = True
        try:
            await ul.reserve("ws3", "assist_turns", 1, None,
                             provider="muse", action="agent.task")
            raise AssertionError("must raise")
        except Exception as exc:
            assert getattr(exc, "status_code", None) == 503  # friendly, not 500
        finally:
            core.db.usage_ledger.fail_inserts = False
        assert await ul.used("ws3", "assist_turns") == 0  # no leaked quota
    run(go())


def test_server_index_is_partial_not_sparse():
    src = (Path(__file__).resolve().parents[1] / "server.py").read_text()
    assert "partialFilterExpression" in src and "sparse=True" not in src
    assert 'drop_index("idempotency_key")' in src
    assert '"Cache-Control": "no-cache"' in src  # stale bundle/tab guard
