"""Fix-all-AIs regression tests. Run: python -m pytest backend/approval_tests -q
(or plain python this file). No network, no keys, no spend."""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import types
for _m in ("httpx", "fastapi", "platforms"):
    sys.modules.setdefault(_m, types.ModuleType(_m))
sys.modules["fastapi"].HTTPException = type("HTTPException", (Exception,), {})
sys.modules["platforms"].PLATFORMS = {}
for _a in ("Response", "AsyncClient", "HTTPError"):
    setattr(sys.modules["httpx"], _a, type(_a, (Exception,), {}))
sys.modules.setdefault("core", types.ModuleType("core"))
for _n in ("db", "audit", "new_id", "now_iso", "decrypt"):
    setattr(sys.modules["core"], _n, object())

def test_grok_domain():
    import grok_client
    assert grok_client.API == "https://api.x.ai/v1/chat/completions"

def test_gemini_capabilities_byok_shape():
    import ai
    assert ai.capabilities(True)["chat"] is True   # BYO-key workspace
    assert ai.capabilities(False)["chat"] is False

def test_muse_tools_real_drafts_and_calendar():
    # muse_agent imports core/db in app; check source contract instead of importing.
    src = open(os.path.join(os.path.dirname(__file__), "..", "muse_agent.py")).read()
    assert "db.posts.insert_one" in src and "muse_agent_drafts" not in src
    assert "schedule_post" in src and "assist_turns" in src
    assert "muse_agent_messages" in src  # persisted history

def test_customer_errors_no_diagnostics():
    for f in ("muse_client.py", "grok_client.py"):
        src = open(os.path.join(os.path.dirname(__file__), "..", f)).read()
        for leak in ("MODEL_API_KEY on the server", "GROK_API_KEY on the server",
                     "returned HTTP {", "key format LLM"):
            # key-format string may exist only in a server-side log line
            if leak == "key format LLM":
                assert "raise HTTPException" not in src.split(leak)[0].rsplit("\n",1)[-1]
            else:
                assert leak not in src, (f, leak)

def test_agent_ui_no_decorative_controls():
    jsx = open(os.path.join(os.path.dirname(__file__), "..", "..",
               "frontend/src/pages/Agent.jsx")).read()
    for bad in ("Search tasks", 'aria-label="Attach"', 'aria-label="Voice"',
                "Creator Clips", "faceless"):
        assert bad not in jsx, bad
    assert "/muse-agent/history" in jsx

if __name__ == "__main__":
    for name, fn in sorted(globals().items()):
        if name.startswith("test_"):
            fn(); print("PASS", name)
