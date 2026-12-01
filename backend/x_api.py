"""X (Twitter) API v2: OAuth 2.0 with PKCE, media upload, and posts."""
import base64
import hashlib
import os
import secrets
import time
from datetime import datetime, timedelta, timezone
from urllib.parse import quote, urlencode

import requests
from requests.auth import HTTPBasicAuth

from platforms import PLATFORMS

API = "https://api.x.com/2"
TOKEN_URL = "https://api.x.com/2/oauth2/token"
CHUNK = 4 * 1024 * 1024


def client_id() -> str:
    return os.environ.get("X_CLIENT_ID", "")


def client_secret() -> str:
    return os.environ.get("X_CLIENT_SECRET", "")


def pkce_verifier() -> str:
    return secrets.token_urlsafe(64)[:96]


def code_challenge(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode()).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode()


def authorize_url(redirect_uri: str, state: str, verifier: str) -> str:
    params = {
        "response_type": "code",
        "client_id": client_id(),
        "redirect_uri": redirect_uri,
        "scope": PLATFORMS["x"]["scope"],
        "state": state,
        "code_challenge": code_challenge(verifier),
        "code_challenge_method": "S256",
    }
    return f"{PLATFORMS['x']['auth_url']}?{urlencode(params, quote_via=quote)}"


def _error(response: requests.Response) -> str:
    try:
        body = response.json()
    except Exception:
        return f"X returned {response.status_code}"
    errors = body.get("errors")
    if isinstance(errors, list) and errors:
        return errors[0].get("message") or errors[0].get("detail") or f"X returned {response.status_code}"
    detail = body.get("detail") or body.get("error_description") or body.get("title")
    if detail:
        return detail
    data = body.get("data") or {}
    processing = data.get("processing_info") or body.get("processing_info") or {}
    err = processing.get("error") or {}
    if err:
        return err.get("message") or err.get("name") or f"X returned {response.status_code}"
    return f"X returned {response.status_code}"


def _token(data: dict) -> dict:
    response = requests.post(TOKEN_URL, data=data, auth=HTTPBasicAuth(client_id(), client_secret()), timeout=20)
    if response.status_code != 200:
        raise ValueError(_error(response))
    body = response.json()
    if not body.get("access_token"):
        raise ValueError("X did not return an access token")
    return body


def exchange_code(code: str, verifier: str, redirect_uri: str) -> dict:
    return _token({
        "grant_type": "authorization_code",
        "code": code,
        "redirect_uri": redirect_uri,
        "code_verifier": verifier,
    })


def refresh_token(token: str) -> dict:
    return _token({"grant_type": "refresh_token", "refresh_token": token})


def expiry_iso(token: dict) -> str:
    seconds = max(60, int(token.get("expires_in") or 7200) - 120)
    return (datetime.now(timezone.utc) + timedelta(seconds=seconds)).isoformat()


def _bearer(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def user_me(token: str) -> dict:
    response = requests.get(f"{API}/users/me", headers=_bearer(token), params={"user.fields": "id,name,username,profile_image_url"}, timeout=20)
    if response.status_code == 401:
        raise PermissionError("X rejected the access token")
    if response.status_code != 200:
        raise ValueError(_error(response))
    data = response.json().get("data") or {}
    if not data.get("id") or not data.get("username"):
        raise ValueError("X did not return the signed-in account")
    return data


def media_category(content_type: str, kind: str = "") -> str:
    ctype = (content_type or "").lower()
    if ctype == "image/gif" or kind == "gif":
        return "tweet_gif"
    if ctype.startswith("video/") or kind == "video":
        return "tweet_video"
    return "tweet_image"


def _raise_upload(response: requests.Response) -> None:
    if response.status_code == 401:
        raise PermissionError("X rejected the access token")
    if response.status_code == 403:
        raise PermissionError("X needs media permission. Reconnect the channel in Postry.")
    if response.status_code == 429:
        raise TimeoutError("X rate limit. Postry will try again shortly.")
    if response.status_code not in (200, 201, 202, 204):
        raise ValueError(_error(response))


def _wait_ready(token: str, media_id: str, processing: dict | None) -> None:
    info = processing or {}
    while info.get("state") in ("pending", "in_progress"):
        time.sleep(max(1, int(info.get("check_after_secs") or 2)))
        response = requests.get(f"{API}/media/upload", headers=_bearer(token),
                                params={"command": "STATUS", "media_id": media_id}, timeout=30)
        _raise_upload(response)
        body = response.json() if response.content else {}
        info = (body.get("data") or {}).get("processing_info") or body.get("processing_info") or {}
        if info.get("state") == "failed":
            raise ValueError((info.get("error") or {}).get("message") or "X could not process the attachment")
    if info.get("state") == "failed":
        raise ValueError((info.get("error") or {}).get("message") or "X could not process the attachment")


def upload_media(token: str, data: bytes, content_type: str, kind: str = "") -> str:
    """Upload image, GIF, or video bytes and return an X media id."""
    if not data:
        raise ValueError("Attachment is empty")
    category = media_category(content_type, kind)
    ctype = content_type or ("video/mp4" if category == "tweet_video" else "image/jpeg")
    init = requests.post(
        f"{API}/media/upload/initialize",
        headers={**_bearer(token), "Content-Type": "application/json"},
        json={"media_type": ctype, "total_bytes": len(data), "media_category": category},
        timeout=30,
    )
    _raise_upload(init)
    media_id = ((init.json().get("data") or {}).get("id") or init.json().get("media_id_string") or init.json().get("media_id"))
    if not media_id:
        raise ValueError("X did not return a media id")
    media_id = str(media_id)

    index = 0
    for start in range(0, len(data), CHUNK):
        chunk = data[start:start + CHUNK]
        append = requests.post(
            f"{API}/media/upload/{media_id}/append",
            headers=_bearer(token),
            data={"segment_index": str(index)},
            files={"media": ("blob", chunk, ctype)},
            timeout=120,
        )
        _raise_upload(append)
        index += 1

    final = requests.post(f"{API}/media/upload/{media_id}/finalize", headers=_bearer(token), timeout=60)
    _raise_upload(final)
    body = final.json() if final.content else {}
    processing = (body.get("data") or {}).get("processing_info") or body.get("processing_info")
    _wait_ready(token, media_id, processing)
    return media_id


def post_tweet(token: str, text: str, media_ids: list[str] | None = None) -> str:
    payload = {"text": text}
    if media_ids:
        payload["media"] = {"media_ids": [str(mid) for mid in media_ids]}
    response = requests.post(f"{API}/tweets", json=payload, headers=_bearer(token), timeout=20)
    if response.status_code == 401:
        raise PermissionError("X rejected the access token")
    if response.status_code == 429:
        raise TimeoutError("X rate limit. Postry will try again shortly.")
    if response.status_code not in (200, 201):
        raise ValueError(_error(response))
    tweet_id = (response.json().get("data") or {}).get("id")
    if not tweet_id:
        raise ValueError("X did not return a post id")
    return tweet_id
