"""Single source of truth for Postry plans: limits, pricing copy, and features.

Strategy (Postel-style, priced under competitors):
- Free → try the full product with a small hosted AI allotment
- Creator → capped hosted AI + BYO key (most chosen)
- Studio → unlimited hosted AI + unlimited seats/workspaces + BYO
  (images stay capped — they cost more on Google’s API)

Enforced today:
- ai_limit     → hosted AI requests per calendar month (None = unlimited hosted)
- image_limit  → hosted image generations per month (0 = not included)
- seats        → members + pending invites (None = unlimited)
- workspaces   → workspaces a user may own (None = unlimited)
- byo_ai       → workspace may attach its own Google AI key (skips hosted quotas)
"""

PLANS = {
    "free": {
        "key": "free",
        "name": "Free",
        "tagline": "For trying Postry on one brand",
        "monthly": 0,
        "yearly": 0,
        "ai_limit": 50,
        "image_limit": 0,
        "seats": 1,
        "workspaces": 1,
        "byo_ai": False,
        "popular": False,
        "features": [
            "AI Writer, Ask Postry, Brand Voice",
            "Gemini chat, search & code",
            "Calendar, Queue & Publishing Studio",
            "Unified Inbox, Community & Viral Library",
        ],
    },
    "creator": {
        "key": "creator",
        "name": "Creator",
        "tagline": "For people who post every week",
        "monthly": 24,
        "yearly": 16,
        "ai_limit": 1500,
        "image_limit": 40,
        "seats": 3,
        "workspaces": 3,
        "byo_ai": True,
        "popular": True,
        "features": [
            "Everything in Free",
            "Hosted image generation included",
            "Repurpose, weekly drafts & voice analysis",
            "Connect your own Google AI key when you outgrow the meter",
        ],
    },
    "studio": {
        "key": "studio",
        "name": "Studio",
        "tagline": "For teams and agencies",
        "monthly": 69,
        "yearly": 48,
        "ai_limit": None,
        "image_limit": 200,
        "seats": None,
        "workspaces": None,
        "byo_ai": True,
        "popular": False,
        "features": [
            "Everything in Creator",
            "Unlimited hosted AI requests",
            "Unlimited seats & workspaces",
            "Owner, editor & viewer roles + audit log",
            "BYO Google AI key when you want usage on your Google bill",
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


def image_label(limit) -> str:
    if limit is None:
        return "Unlimited hosted images"
    if limit == 0:
        return "No hosted image generation"
    return f"{limit:,} hosted images / month"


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
        "image_limit": p["image_limit"],
        "seats": p["seats"],
        "workspaces": p["workspaces"],
        "byo_ai": bool(p.get("byo_ai")),
        "ai": ai_label(p["ai_limit"]),
        "images": image_label(p["image_limit"]),
        "seats_label": seats_label(p["seats"]),
        "workspaces_label": workspaces_label(p["workspaces"]),
        "features": list(p["features"]),
        "popular": bool(p.get("popular")),
    }
