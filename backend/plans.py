"""Single source of truth for Postry plans — Postel-shaped catalog.

Tiers: Starter ($18/$9) → Pro → Team → Agency (Postel-shaped).
Unlimited hosted AI starts on Team (and Agency). Images stay capped for margin.

Starter and Pro offer a $1 / 10-day trial; after that Stripe auto-bills the plan price.
"""

# $1 for 10 days, then automatic upgrade to the chosen plan price.
TRIAL = {"days": 10, "amount_cents": 100, "label": "$1 for 10 days"}

PLANS = {
    "starter": {
        "key": "starter",
        "name": "Starter",
        "tagline": "For solo creators and founders",
        "monthly": 18,
        "yearly": 9,
        "ai_limit": 300,
        "image_limit": 0,
        "seats": 1,
        "workspaces": 1,
        "byo_ai": False,
        "popular": False,
        "freemium": False,
        "trial": dict(TRIAL),
        "features": [
            "AI Writer, Ask Postry, Brand Voice",
            "Gemini chat, search & code",
            "Calendar, Queue & Publishing Studio",
            "Unified Inbox, Community & Viral Library",
            "$1 for 10 days, then auto-continues at plan price",
            "Cancel anytime — we’ll remind you before the trial ends",
        ],
    },
    "pro": {
        "key": "pro",
        "name": "Pro",
        "tagline": "For people who post every day",
        "monthly": 49,
        "yearly": 29,
        "ai_limit": 1000,
        "image_limit": 40,
        "seats": 3,
        "workspaces": 1,
        "byo_ai": True,
        "popular": True,
        "freemium": False,
        "trial": dict(TRIAL),
        "features": [
            "Everything in Starter",
            "Hosted image generation included",
            "Repurpose, weekly drafts & voice analysis",
            "Connect your own Google AI key",
            "$1 for 10 days, then auto-continues at plan price",
            "Cancel anytime — we’ll remind you before the trial ends",
        ],
    },
    "team": {
        "key": "team",
        "name": "Team",
        "tagline": "For startups and growing teams",
        "monthly": 99,
        "yearly": 79,
        "ai_limit": None,
        "image_limit": 100,
        "seats": 5,
        "workspaces": 1,
        "byo_ai": True,
        "popular": False,
        "freemium": False,
        "trial": None,
        "features": [
            "Everything in Pro",
            "Unlimited hosted AI requests",
            "5 seats for editors & reviewers",
            "Owner, editor & viewer roles + audit log",
        ],
    },
    "agency": {
        "key": "agency",
        "name": "Agency",
        "tagline": "For agencies running client brands",
        "monthly": 199,
        "yearly": 159,
        "ai_limit": None,
        "image_limit": 200,
        "seats": None,
        "workspaces": 30,
        "byo_ai": True,
        "popular": False,
        "freemium": False,
        "trial": None,
        "features": [
            "Everything in Team",
            "Up to 30 workspaces (client brands)",
            "Unlimited seats",
            "Unlimited hosted AI requests",
            "BYO Google AI key for client work on your bill",
        ],
    },
}

ORDER = ("starter", "pro", "team", "agency")

# Stripe lookup keys → plan. Legacy creator/studio keys still resolve.
LOOKUPS = {
    "starter_monthly": "starter",
    "starter_yearly": "starter",
    "pro_monthly": "pro",
    "pro_yearly": "pro",
    "team_monthly": "team",
    "team_yearly": "team",
    "agency_monthly": "agency",
    "agency_yearly": "agency",
    "creator_monthly": "pro",
    "creator_yearly": "pro",
    "studio_monthly": "team",
    "studio_yearly": "team",
}

# Old workspace.plan values → current keys
ALIASES = {
    "free": "starter",
    "creator": "pro",
    "studio": "team",
}

DEFAULT_PLAN = "starter"


def normalize(key: str | None) -> str:
    k = (key or DEFAULT_PLAN).lower()
    k = ALIASES.get(k, k)
    return k if k in PLANS else DEFAULT_PLAN


def catalog() -> list[dict]:
    return [dict(PLANS[k]) for k in ORDER]


def plan(key: str) -> dict:
    return PLANS[normalize(key)]


def is_paid(key: str) -> bool:
    return bool(plan(key)["monthly"])


def trial_of(key: str) -> dict | None:
    t = plan(key).get("trial")
    return dict(t) if t else None


def ai_label(limit) -> str:
    return "Unlimited" if limit is None else f"{limit:,}"


def image_label(limit) -> str:
    if limit is None:
        return "Unlimited"
    if limit == 0:
        return "—"
    return f"{limit:,}"


def seats_label(n) -> str:
    if n is None:
        return "Unlimited"
    return str(n)


def workspaces_label(n) -> str:
    if n is None:
        return "Unlimited"
    if n >= 30:
        return f"Up to {n}"
    return str(n)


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
        "freemium": bool(p.get("freemium")),
        "trial": trial_of(p["key"]),
        "ai": "Unlimited AI requests" if p["ai_limit"] is None else f"{p['ai_limit']:,} AI requests / month",
        "images": "No hosted image generation" if p["image_limit"] == 0 else f"{p['image_limit']:,} hosted images / month",
        "seats_label": "Unlimited seats" if p["seats"] is None else (f"{p['seats']} seat" if p["seats"] == 1 else f"{p['seats']} seats"),
        "workspaces_label": (
            "Unlimited workspaces" if p["workspaces"] is None
            else ("1 workspace" if p["workspaces"] == 1 else f"Up to {p['workspaces']} workspaces" if p["workspaces"] >= 30 else f"{p['workspaces']} workspaces")
        ),
        "features": list(p["features"]),
        "popular": bool(p.get("popular")),
    }
