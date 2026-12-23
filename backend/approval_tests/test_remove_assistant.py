"""Grok account-assistant chat removed; premade automations kept. No network."""
import pathlib
import sys
from datetime import datetime

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))


def read(path):
    return (ROOT / path).read_text()


def test_assistant_ui_gone_premade_kept():
    jsx = read("frontend/src/pages/AutomatedAccounts.jsx")
    assert "AccountAssistant" not in jsx
    assert "/accounts/assistant" not in jsx
    assert "/accounts/actions" not in jsx
    assert "ready-automations" in jsx
    assert "/accounts/automations" in jsx
    assert "acct-bot" not in read("frontend/src/workspace.css")


def test_assistant_routes_gone_automation_routes_kept():
    routes = read("backend/routes/accounts.py")
    assert '"/assistant"' not in routes
    assert "/assistant/history" not in routes
    assert "/actions/" not in routes
    assert "account_agent" not in routes
    for kept in ("/automations", "/automations/run", "/automations/{key}/connect",
                 "/automations/posts/{post_id}/approve",
                 "/automations/replies/{comment_id}/approve"):
        assert kept in routes


def test_grok_only_for_premade_automations():
    grok = read("backend/grok_client.py")
    assert "async def chat" not in grok
    assert "async def complete" in grok  # weekly drafts / fresh version / replies
    assert "assistant_system" not in read("backend/account_registry.py")


def test_policy_helpers_still_work_for_automations():
    from account_agent import in_quiet, outcome_for, policy_check

    assert in_quiet(datetime(2026, 12, 23, 23, 30), "22:00", "06:00") is True
    assert in_quiet(datetime(2026, 12, 23, 12, 0), "22:00", "06:00") is False
    account = {"id": "a", "display_name": "Ada", "guardrails": {
        "paused": False, "banned_words": ["cheap"], "avoid_topics": [],
        "max_per_day": 3, "max_per_week": 14, "quiet_start": "", "quiet_end": ""}}
    assert policy_check([account], "cheap tea", None, {"a": {"day": 0, "week": 0}})["decision"] == "block"
    assert outcome_for("assist", "allow") == "approve"
