"""One adapter per network.

Automations call this registry for every platform. X, Bluesky, and YouTube
already publish and reply. The other networks are registered now, so connecting
one later uses the same draft, approval, and send path. Until that network can
send, an approved item stays queued instead of being dropped.
"""
from platforms import PLATFORMS

# Live senders today. Adding a network later means filling these in, not
# rewriting the automations.
LIVE_PUBLISH = frozenset({"x", "bluesky", "youtube"})
LIVE_MENTIONS = frozenset({"x", "bluesky", "youtube"})
LIVE_REPLY = frozenset({"x", "bluesky", "youtube"})


def adapter(platform: str) -> dict:
    meta = PLATFORMS.get(platform) or {}
    return {
        "platform": platform,
        "name": meta.get("name") or platform,
        "publish": platform in LIVE_PUBLISH,
        "mentions": platform in LIVE_MENTIONS,
        "reply": platform in LIVE_REPLY,
    }


def all_adapters() -> list[dict]:
    return [adapter(key) for key in PLATFORMS]


def can_publish(platform: str) -> bool:
    return adapter(platform)["publish"]


def can_read_mentions(platform: str) -> bool:
    return adapter(platform)["mentions"]


def can_reply(platform: str) -> bool:
    return adapter(platform)["reply"]
