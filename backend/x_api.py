"""X (Twitter) API v2: OAuth 2.0 with PKCE, and text posts."""
import base64
import hashlib
import os
import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import quote, urlencode

import requests
from requests.auth import HTTPBasicAuth

from platforms import PLATFORMS

API = "https://api.x.com/2"
TOKEN_URL = "https://api.x.com/2/oauth2/token"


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
    return body.get("detail") or body.get("error_description") or body.get("title") or f"X returned {response.status_code}"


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


def post_tweet(token: str, text: str) -> str:
    response = requests.post(f"{API}/tweets", json={"text": text}, headers=_bearer(token), timeout=20)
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
