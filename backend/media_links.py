"""Signed public media URLs for networks that fetch attachments by URL."""
from __future__ import annotations

import hashlib
import hmac
import os
import time


def public_origin() -> str:
    for key in ("PUBLIC_APP_URL", "RENDER_EXTERNAL_URL"):
        value = (os.environ.get(key) or "").strip().rstrip("/")
        if value:
            return value
    for origin in os.environ.get("CORS_ORIGINS", "").split(","):
        origin = origin.strip().rstrip("/")
        if origin and origin != "*":
            return origin
    return ""


def _secret() -> bytes:
    key = (os.environ.get("TOKEN_ENCRYPTION_KEY") or os.environ.get("MEDIA_SIGNING_KEY") or "postry-dev-media").encode()
    return key


def sign_media(media_id: str, expires: int) -> str:
    payload = f"{media_id}:{expires}".encode()
    return hmac.new(_secret(), payload, hashlib.sha256).hexdigest()


def signed_media_url(media_id: str, origin: str = "", ttl: int = 3600) -> str:
    host = (origin or public_origin()).rstrip("/")
    if not host:
        raise ValueError("Set PUBLIC_APP_URL so Instagram and Threads can fetch the attached media.")
    expires = int(time.time()) + int(ttl)
    sig = sign_media(media_id, expires)
    return f"{host}/api/public/media/{media_id}?exp={expires}&sig={sig}"


def verify_media_sig(media_id: str, expires: str | int, sig: str) -> bool:
    try:
        exp = int(expires)
    except (TypeError, ValueError):
        return False
    if exp < int(time.time()):
        return False
    expected = sign_media(media_id, exp)
    return hmac.compare_digest(expected, sig or "")
