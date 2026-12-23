"""Single source of truth for Postry plans — Postel-shaped catalog.

Tiers: Starter ($18/$14) → Pro ($49/$39) → Team ($99/$79). Yearly ≈ 20% off.
Team AI is a large fair-use pool (5,000 weighted credits/mo), not truly
unlimited provider consumption. Images stay capped for margin.

Starter and Pro offer a $1 / 8-day trial; after that Stripe auto-bills the plan price.
"""

# $1 for 8 days, then automatic upgrade to the chosen plan price.
TRIAL = {"days": 8, "amount_cents": 100, "label": "$1 for 8 days"}

PLANS = {
    "starter": {
        "key": "starter",
        "name": "Starter",
        "tagline": "Solo creators",
        "monthly": 18,
        "yearly": 14,
        "ai_limit": 300,
        "image_limit": 0,
        "seats": 1,
        "workspaces": 1,
        "posts": 30,
        "for_you_drafts": 0,
        "byo_ai": False,
        "copilot": False,
        "handover": False,
        "assist_accounts": 1,
        "assist_turns": 20,
        "popular": False,
        "freemium": False,
        "trial": dict(TRIAL),
        "trial_limits": {"ai_credits": 50, "images": 0, "assist_turns": 5},
        "features": [
            "AI Writer, Ask Postry, Brand Voice",
            "300 AI credits, 30 posts a month",
            "Weekly drafts, Repurpose, Viral Library",
            "Calendar, Queue & Publishing Studio",
            "Public replies & Community",
            "20 Assist turns a month on 1 account. You approve every post.",
        ],
    },
    "pro": {
        "key": "pro",
        "name": "Pro",
        "tagline": "Daily posters",
        "monthly": 49,
        "yearly": 39,
        "ai_limit": 1000,
        "image_limit": 40,
        "seats": 3,
        "workspaces": 1,
        "posts": 100,
        "for_you_drafts": 60,
        "byo_ai": True,
        "copilot": False,
        "handover": False,
        "assist_accounts": 1,
        "assist_turns": 200,
        "popular": True,
        "freemium": False,
        "trial": dict(TRIAL),
        "trial_limits": {"ai_credits": 150, "images": 5, "assist_turns": 20},
        "features": [
            "Everything in Starter",
            "1,000 AI credits, 100 posts, 60 for-you drafts a month",
            "Hosted image generation, 40 a month",
            "Connect your own Google AI key",
            "200 Assist turns a month on 1 account. You approve every post.",
        ],
    },
    "team": {
        "key": "team",
        "name": "Team",
        "tagline": "Growing teams",
        "monthly": 99,
        "yearly": 79,
        "ai_limit": 5000,  # fair-use pool, sold as such (not unlimited)
        "image_limit": 100,
        "seats": None,
        "workspaces": 1,
        "posts": None,
        "for_you_drafts": 200,
        "byo_ai": True,
        "copilot": False,
        "handover": False,
        "assist_accounts": None,
        "assist_turns": 500,
        "popular": False,
        "freemium": False,
        "trial": None,
        "features": [
            "Everything in Pro",
            "Unlimited seats: owner, editor and viewer",
            "One brand voice shared by the team",
            "5,000 AI credits (fair use), unlimited posts, 200 for-you drafts, 100 hosted images a month",
            "500 Assist turns a month across your accounts. You still approve.",
        ],
    },
}

ORDER = ("starter", "pro", "team")

# Stripe lookup keys → plan. Legacy creator/studio/agency keys still resolve.
LOOKUPS = {
    "starter_monthly": "starter",
    "starter_yearly": "starter",
    "pro_monthly": "pro",
    "pro_yearly": "pro",
    "team_monthly": "team",
    "team_yearly": "team",
    "agency_monthly": "team",
    "agency_yearly": "team",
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
    "agency": "team",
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


def allows_handover(plan_key: str | None, workspace: dict | None = None) -> bool:
    """Full hand-over is off on Starter, Pro, and Team.

    A future per-account add-on sets workspace.handover_entitled.
    """
    if workspace and workspace.get("handover_entitled"):
        return True
    return bool(plan(plan_key).get("handover"))


def allows_copilot(plan_key: str | None, workspace: dict | None = None) -> bool:
    """Co-pilot is off on Starter, Pro, and Team. Same add-on flag can turn it on."""
    if workspace and (workspace.get("copilot_entitled") or workspace.get("handover_entitled")):
        return True
    return bool(plan(plan_key).get("copilot"))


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
        "posts": p.get("posts"),
        "for_you_drafts": p.get("for_you_drafts", 0),
        "byo_ai": bool(p.get("byo_ai")),
        "copilot": bool(p.get("copilot")),
        "handover": bool(p.get("handover")),
        "assist_accounts": p.get("assist_accounts"),
        "assist_turns": p.get("assist_turns"),
        "freemium": bool(p.get("freemium")),
        "trial": trial_of(p["key"]),
        "ai": f"{p['ai_limit']:,} AI credits / month" + (" (fair use)" if p["key"]=="team" else ""),
        "trial_limits": p.get("trial_limits"),
        "assist_scope": "across your accounts" if p["key"]=="team" else "on 1 account",
        "images": "No hosted image generation" if p["image_limit"] == 0 else f"{p['image_limit']:,} hosted images / month",
        "seats_label": "Unlimited seats" if p["seats"] is None else (f"{p['seats']} seat" if p["seats"] == 1 else f"{p['seats']} seats"),
        "workspaces_label": (
            "Unlimited workspaces" if p["workspaces"] is None
            else ("1 workspace" if p["workspaces"] == 1 else f"Up to {p['workspaces']} workspaces" if p["workspaces"] >= 30 else f"{p['workspaces']} workspaces")
        ),
        "features": list(p["features"]),
        "popular": bool(p.get("popular")),
    }
