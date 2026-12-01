"""Single source of truth for Postry plans: limits, pricing copy, and features.

Enforced today:
- ai_limit  → AI request quota per calendar month (None = unlimited)
- seats     → members + pending invites in a workspace (None = unlimited)
- workspaces → workspaces a user may own (None = unlimited)
"""

PLANS = {
    "free": {
        "key": "free",
        "name": "Free",
        "tagline": "Find your voice",
        "monthly": 0,
        "yearly": 0,
        "ai_limit": 50,
        "seats": 1,
        "workspaces": 1,
        "popular": False,
        "features": [
            "AI Writer, Ask Postry, Brand Voice",
            "Gemini tools: search, code, vision & images*",
            "Calendar, Queue & Publishing Studio",
            "Unified Inbox, Community & Viral Library",
            "50 AI requests / month · 1 seat · 1 workspace",
        ],
    },
    "creator": {
        "key": "creator",
        "name": "Creator",
        "tagline": "For people who post every week",
        "monthly": 29,
        "yearly": 20,
        "ai_limit": 1500,
        "seats": 3,
        "workspaces": 3,
        "popular": True,
        "features": [
            "Everything in Free",
            "1,500 AI requests / month (30× Free)",
            "3 seats for you, a teammate or ghostwriter",
            "Up to 3 workspaces (one per brand)",
            "Repurpose, weekly drafts & voice analysis at scale",
        ],
    },
    "studio": {
        "key": "studio",
        "name": "Studio",
        "tagline": "For teams and agencies",
        "monthly": 79,
        "yearly": 55,
        "ai_limit": None,
        "seats": None,
        "workspaces": None,
        "popular": False,
        "features": [
            "Everything in Creator",
            "Unlimited AI requests — no meter to watch",
            "Unlimited seats for teammates & reviewers",
            "Unlimited workspaces, switch brands in a click",
            "Owner, editor & viewer roles + audit log",
        ],
    },
}

ORDER = ("free", "creator", "studio")
LOOKUPS = {
    "creator_monthly": "creator",
    "creator_yearly": "creator",
    "studio_monthly": "studio",
    "studio_yearly": "studio",
}


def catalog() -> list[dict]:
    return [dict(PLANS[k]) for k in ORDER]


def plan(key: str) -> dict:
    return PLANS.get(key) or PLANS["free"]


def ai_label(limit) -> str:
    return "Unlimited AI requests" if limit is None else f"{limit:,} AI requests / month"


def seats_label(n) -> str:
    if n is None:
        return "Unlimited seats"
    return "1 seat" if n == 1 else f"{n} seats"


def workspaces_label(n) -> str:
    if n is None:
        return "Unlimited workspaces"
    return "1 workspace" if n == 1 else f"{n} workspaces"


def public_card(key: str) -> dict:
    p = plan(key)
    return {
        "key": p["key"],
        "name": p["name"],
        "tagline": p["tagline"],
        "monthly": p["monthly"],
        "yearly": p["yearly"],
        "ai_limit": p["ai_limit"],
        "seats": p["seats"],
        "workspaces": p["workspaces"],
        "ai": ai_label(p["ai_limit"]),
        "seats_label": seats_label(p["seats"]),
        "workspaces_label": workspaces_label(p["workspaces"]),
        "features": list(p["features"]),
        "popular": bool(p.get("popular")),
    }
