"""Automation policy helpers shared by the ready-made automations.

The Grok account-assistant chat was removed: Ask Postry is the chat surface,
Postry Agent is the action surface, and Account Automation keeps only the
premade automations plus these guardrail/quiet-hours helpers.
"""
from datetime import datetime


def in_quiet(local_dt: datetime, start: str, end: str) -> bool:
    if not start or not end:
        return False
    minutes = local_dt.hour * 60 + local_dt.minute
    sh, sm = (int(part) for part in start.split(":"))
    eh, em = (int(part) for part in end.split(":"))
    start_m, end_m = sh * 60 + sm, eh * 60 + em
    if start_m == end_m:
        return False
    if start_m < end_m:
        return start_m <= minutes < end_m
    return minutes >= start_m or minutes < end_m


def policy_check(accounts: list[dict], caption: str, when_local: datetime | None, counts: dict) -> dict:
    """Return allow, escalate, or block from the stored rules. The model cannot override this."""
    decision = "allow"
    reasons = []

    def bump(level: str, reason: str):
        nonlocal decision
        reasons.append(reason)
        if level == "block" or decision == "block":
            decision = "block"
        elif decision != "block":
            decision = "escalate"

    low = (caption or "").lower()
    for account in accounts:
        rules = account.get("guardrails") or {}
        name = account.get("display_name") or account.get("platform") or "Account"
        if rules.get("paused"):
            bump("block", f"{name} is paused.")
        for word in rules.get("banned_words") or []:
            if word and word.lower() in low:
                bump("block", f"{name} bans “{word}”.")
        for topic in rules.get("avoid_topics") or []:
            if topic and topic.lower() in low:
                bump("block", f"{name} avoids “{topic}”.")
        if when_local and in_quiet(when_local, rules.get("quiet_start") or "", rules.get("quiet_end") or ""):
            bump("escalate", f"That time is inside quiet hours for {name}.")
        used = counts.get(account["id"], {"day": 0, "week": 0})
        day_cap = int(rules.get("max_per_day") if rules.get("max_per_day") is not None else 3)
        week_cap = int(rules.get("max_per_week") if rules.get("max_per_week") is not None else 14)
        if used["day"] >= day_cap:
            bump("escalate", f"{name} is at its daily cap of {day_cap}.")
        if used["week"] >= week_cap:
            bump("escalate", f"{name} is at its weekly cap of {week_cap}.")
    return {"decision": decision, "reasons": reasons}


def mode_for(accounts: list[dict], handover: bool, copilot: bool = False) -> str:
    levels = []
    for account in accounts:
        level = account.get("autonomy") or "assist"
        if level == "handover" and not handover:
            level = "assist"
        if level == "copilot" and not copilot:
            level = "assist"
        levels.append(level)
    if any(level == "assist" for level in levels):
        return "assist"
    if any(level == "copilot" for level in levels):
        return "copilot"
    return "handover"


def outcome_for(mode: str, decision: str) -> str:
    if decision == "block":
        return "block"
    if mode == "assist" or decision == "escalate":
        return "approve"
    return "auto"
