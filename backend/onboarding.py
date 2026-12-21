"""Per-user onboarding catalogs, validation, and status helpers.

Postry stores accounts in MongoDB. These fields are additive on the user
document, so existing deployments pick them up without a destructive
migration. A missing `onboarding_completed` value means the user has not
finished the intermediary onboarding page yet.
"""
from __future__ import annotations

from fastapi import HTTPException

from core import NO_ID, db

ROLES = (
    {"id": "solo_creator", "label": "Solo Creator"},
    {"id": "founder", "label": "Founder / Startup"},
    {"id": "small_business", "label": "Small Business"},
    {"id": "agency", "label": "Agency / Social Media Manager"},
    {"id": "educator", "label": "Educator / Coach"},
    {"id": "brand", "label": "Brand / E-commerce"},
    {"id": "other", "label": "Other"},
)

INTERESTS = (
    {"id": "tech_ai", "label": "Tech & AI"},
    {"id": "business_startups", "label": "Business & Startups"},
    {"id": "marketing_growth", "label": "Marketing & Growth"},
    {"id": "finance_investing", "label": "Finance & Investing"},
    {"id": "lifestyle_wellness", "label": "Lifestyle & Wellness"},
    {"id": "education", "label": "Education"},
    {"id": "entertainment_culture", "label": "Entertainment & Culture"},
    {"id": "ecommerce_products", "label": "E-commerce & Products"},
    {"id": "travel_food", "label": "Travel & Food"},
    {"id": "news_commentary", "label": "News & Commentary"},
    {"id": "design_creativity", "label": "Design & Creativity"},
    {"id": "fitness_sports", "label": "Fitness & Sports"},
)

PLATFORMS = (
    {"id": "x", "label": "X"},
    {"id": "linkedin", "label": "LinkedIn"},
    {"id": "threads", "label": "Threads"},
    {"id": "facebook", "label": "Facebook"},
    {"id": "youtube", "label": "YouTube"},
    {"id": "tiktok", "label": "TikTok"},
    {"id": "bluesky", "label": "Bluesky"},
    {"id": "instagram", "label": "Instagram"},
)

GOALS = (
    {"id": "grow_audience", "label": "Grow audience"},
    {"id": "stay_consistent", "label": "Stay consistent"},
    {"id": "automate_multi_account", "label": "Automate multi-account posting"},
    {"id": "repurpose_content", "label": "Repurpose content across platforms"},
    {"id": "drive_traffic_sales", "label": "Drive traffic & sales"},
    {"id": "save_time_ai", "label": "Save time with AI"},
)

CADENCES = (
    {"id": "daily", "label": "Daily"},
    {"id": "few_times_week", "label": "A few times a week"},
    {"id": "weekly", "label": "Weekly"},
    {"id": "flexible", "label": "Flexible"},
)

TONES = (
    {"id": "professional", "label": "Professional"},
    {"id": "warm", "label": "Warm"},
    {"id": "witty", "label": "Witty"},
    {"id": "bold", "label": "Bold"},
    {"id": "educational", "label": "Educational"},
    {"id": "conversational", "label": "Conversational"},
)

ROLE_IDS = {item["id"] for item in ROLES}
INTEREST_IDS = {item["id"] for item in INTERESTS}
PLATFORM_IDS = {item["id"] for item in PLATFORMS}
GOAL_IDS = {item["id"] for item in GOALS}
CADENCE_IDS = {item["id"] for item in CADENCES}
TONE_IDS = {item["id"] for item in TONES}

EMPTY_PREFERENCES = {
    "role": "",
    "interests": [],
    "platforms": [],
    "goals": [],
    "cadence": "",
    "tone": "",
}


def catalog() -> dict:
    return {
        "roles": list(ROLES),
        "interests": list(INTERESTS),
        "platforms": list(PLATFORMS),
        "goals": list(GOALS),
        "cadences": list(CADENCES),
        "tones": list(TONES),
    }


def _unique(values) -> list[str]:
    seen = []
    for item in values or []:
        key = str(item or "").strip()
        if key and key not in seen:
            seen.append(key)
    return seen


def _require_ids(values, allowed: set[str], field: str) -> list[str]:
    cleaned = _unique(values)
    unknown = [item for item in cleaned if item not in allowed]
    if unknown:
        raise HTTPException(status_code=422, detail=f"Unknown {field}: {', '.join(unknown)}")
    return cleaned


def _optional_id(value, allowed: set[str], field: str) -> str:
    key = str(value or "").strip()
    if not key:
        return ""
    if key not in allowed:
        raise HTTPException(status_code=422, detail=f"Unknown {field}: {key}")
    return key


def normalize_preferences(payload: dict | None, existing: dict | None = None) -> dict:
    current = {**EMPTY_PREFERENCES, **(existing or {})}
    data = payload or {}
    if "role" in data and data["role"] is not None:
        current["role"] = _optional_id(data.get("role"), ROLE_IDS, "role")
    if "interests" in data and data["interests"] is not None:
        current["interests"] = _require_ids(data.get("interests"), INTEREST_IDS, "interests")
    if "platforms" in data and data["platforms"] is not None:
        current["platforms"] = _require_ids(data.get("platforms"), PLATFORM_IDS, "platforms")
    if "goals" in data and data["goals"] is not None:
        current["goals"] = _require_ids(data.get("goals"), GOAL_IDS, "goals")
    if "cadence" in data and data["cadence"] is not None:
        current["cadence"] = _optional_id(data.get("cadence"), CADENCE_IDS, "cadence")
    if "tone" in data and data["tone"] is not None:
        current["tone"] = _optional_id(data.get("tone"), TONE_IDS, "tone")
    current["interests"] = _unique(current.get("interests"))
    current["platforms"] = _unique(current.get("platforms"))
    current["goals"] = _unique(current.get("goals"))
    return current


def preferences_complete(prefs: dict | None) -> bool:
    prefs = prefs or {}
    return bool(
        prefs.get("role") in ROLE_IDS
        and prefs.get("interests")
        and prefs.get("platforms")
        and prefs.get("goals")
    )


def require_complete(prefs: dict) -> None:
    missing = []
    if prefs.get("role") not in ROLE_IDS:
        missing.append("role")
    if not prefs.get("interests"):
        missing.append("interests")
    if not prefs.get("platforms"):
        missing.append("platforms")
    if not prefs.get("goals"):
        missing.append("goals")
    if missing:
        raise HTTPException(
            status_code=422,
            detail=f"Finish these before entering the workspace: {', '.join(missing)}",
        )


async def user_onboarding_record(user_id: str) -> dict:
    user = await db.users.find_one(
        {"user_id": user_id},
        {"_id": 0, "onboarding_completed": 1, "onboarding_completed_at": 1, "onboarding": 1},
    ) or {}
    prefs = {**EMPTY_PREFERENCES, **(user.get("onboarding") or {})}
    completed = bool(user.get("onboarding_completed"))
    return {
        "onboarding_completed": completed,
        "onboarding_completed_at": user.get("onboarding_completed_at"),
        "preferences": prefs,
    }


def needs_onboarding(*, admin: bool, needs_checkout: bool, completed: bool) -> bool:
    """Paid non-admins must finish onboarding before the workspace."""
    if admin or needs_checkout:
        return False
    return not completed


async def onboarding_flags(user_id: str, *, admin: bool, needs_checkout: bool) -> dict:
    record = await user_onboarding_record(user_id)
    completed = record["onboarding_completed"]
    return {
        "onboarding_completed": completed,
        "onboarding_completed_at": record["onboarding_completed_at"],
        "needs_onboarding": needs_onboarding(admin=admin, needs_checkout=needs_checkout, completed=completed),
    }


async def ensure_onboarding_schema() -> None:
    """Safe init for existing user documents. Missing fields stay unset until save."""
    try:
        await db.users.create_index("user_id", unique=True)
    except Exception:
        pass
    # Touch the collection so a fresh Mongo/mongomock database has the users store.
    await db.users.find_one({}, NO_ID)
