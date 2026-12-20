"""Viral Library capability flags per network.

These describe what Postry can do with the OAuth scopes currently granted in
production. The UI uses the flags to hide broken like/reply buttons.
"""
from __future__ import annotations

from platforms import PLATFORMS

LIVE_PLATFORMS = (
    "x",
    "bluesky",
    "youtube",
    "threads",
    "facebook",
    "linkedin",
    "mastodon",
    "instagram",
    "tiktok",
)

CAPABILITIES: dict[str, dict] = {
    "x": {
        "discover": True,
        "import": True,
        "like": True,
        "reply": True,
        "import_sources": ("following", "search", "bookmarks", "likes"),
        "like_note": "",
        "reply_note": "",
        "discover_note": "",
    },
    "bluesky": {
        "discover": True,
        "import": True,
        "like": True,
        "reply": True,
        "import_sources": ("following", "search"),
        "like_note": "",
        "reply_note": "",
        "discover_note": "",
    },
    "youtube": {
        "discover": True,
        "import": True,
        "like": True,
        "reply": True,
        "import_sources": ("following", "search"),
        "like_note": "",
        "reply_note": "",
        "discover_note": "",
    },
    "threads": {
        "discover": True,
        "import": True,
        "like": False,
        "reply": True,
        "import_sources": ("following", "search"),
        "like_note": "Threads API has no public like endpoint.",
        "reply_note": "",
        "discover_note": "Keyword search uses threads_keyword_search after reconnecting Threads. Own threads still load with threads_basic.",
    },
    "facebook": {
        "discover": True,
        "import": True,
        "like": True,
        "reply": True,
        "import_sources": ("following", "search"),
        "like_note": "",
        "reply_note": "",
        "discover_note": "Search a topic, Page handle, or URL to load public Facebook Page posts. Official Page reads still run when Meta allows them.",
    },
    "linkedin": {
        "discover": True,
        "import": True,
        "like": False,
        "reply": False,
        "import_sources": ("following",),
        "like_note": "LinkedIn likes need Community Management API partner access.",
        "reply_note": "LinkedIn comments need Community Management API partner access.",
        "discover_note": "Search a topic, creator, or URL to load public LinkedIn posts and articles. Likes and comments still need Community Management API partner access.",
    },
    "mastodon": {
        "discover": True,
        "import": True,
        "like": True,
        "reply": True,
        "import_sources": ("following", "search"),
        "like_note": "",
        "reply_note": "",
        "discover_note": "",
    },
    "instagram": {
        "discover": True,
        "import": True,
        "like": False,
        "reply": True,
        "import_sources": ("following",),
        "like_note": "Instagram’s API has no public like endpoint for media.",
        "reply_note": "",
        "discover_note": "Own media loads with instagram_business_basic. Hashtag search needs Public Content Access.",
    },
    "tiktok": {
        "discover": True,
        "import": True,
        "like": False,
        "reply": False,
        "import_sources": ("following",),
        "like_note": "TikTok likes need extra partner approval beyond posting scopes.",
        "reply_note": "TikTok comments need extra partner approval beyond posting scopes.",
        "discover_note": "Search a topic, hashtag, @handle, or URL to load public TikTok videos. Official video listing still needs the video.list scope.",
    },
}

REPLY_LIMITS = {
    "x": 280,
    "bluesky": 300,
    "threads": 500,
    "mastodon": 500,
    "instagram": 2200,
    "facebook": 8000,
    "youtube": 5000,
    "linkedin": 1250,
    "tiktok": 150,
}


def capability(platform: str) -> dict:
    key = (platform or "").strip().lower()
    meta = CAPABILITIES.get(key) or {
        "discover": False,
        "import": False,
        "like": False,
        "reply": False,
        "import_sources": (),
        "like_note": "This network is not supported in Viral Library.",
        "reply_note": "This network is not supported in Viral Library.",
        "discover_note": "This network is not supported in Viral Library.",
    }
    name = (PLATFORMS.get(key) or {}).get("name") or key
    return {"platform": key, "name": name, **meta, "import_sources": list(meta.get("import_sources") or [])}


def all_capabilities() -> list[dict]:
    return [capability(key) for key in LIVE_PLATFORMS]


def can_like(platform: str) -> bool:
    return bool(capability(platform).get("like"))


def can_reply(platform: str) -> bool:
    return bool(capability(platform).get("reply"))


def like_blocked_detail(platform: str) -> str:
    cap = capability(platform)
    return cap.get("like_note") or f"Likes on {cap.get('name') or platform} aren’t available with the current API scopes."


def reply_blocked_detail(platform: str) -> str:
    cap = capability(platform)
    return cap.get("reply_note") or f"Replies on {cap.get('name') or platform} aren’t available with the current API scopes."
