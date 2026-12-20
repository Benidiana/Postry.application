"""One adapter per network.

Automations call this registry for every platform. Connecting a network uses
the same draft, approval, and send path. Until that network can send, an
approved item stays queued instead of being dropped.
"""
from platforms import PLATFORMS, PUBLISHING, REPLYING

# Live senders after the remaining channel connectors landed. YouTube stays
# off this list until its own publishing path is wired.
LIVE_PUBLISH = PUBLISHING
LIVE_MENTIONS = REPLYING
LIVE_REPLY = REPLYING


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
