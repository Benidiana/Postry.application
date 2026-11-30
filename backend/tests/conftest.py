import os
import subprocess

import pytest
import requests


def _base():
    url = os.environ.get("REACT_APP_BACKEND_URL", "")
    candidates = [
        "/app/frontend/.env",
        os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "frontend", ".env")),
    ]
    if not url:
        for path in candidates:
            if not os.path.exists(path):
                continue
            with open(path) as f:
                for line in f:
                    if line.startswith("REACT_APP_BACKEND_URL="):
                        url = line.split("=", 1)[1].strip().strip('"').strip("'")
            if url:
                break
    return (url or "http://127.0.0.1:8841").rstrip("/")


BASE_URL = _base()
OWNER = "owner+clerk_test@example.com"
VIEWER = "viewer+clerk_test@example.com"


def token_for(email):
    out = subprocess.run(["python", "/app/scripts/clerk_token.py", email], capture_output=True, text=True, timeout=60)
    tok = out.stdout.strip().splitlines()[-1] if out.stdout.strip() else ""
    if not tok:
        pytest.skip(f"could not get token for {email}: {out.stderr[:200]}")
    return tok


def session_for(email):
    s = requests.Session()
    s.headers.update({"Authorization": f"Bearer {token_for(email)}", "Content-Type": "application/json"})
    return s


@pytest.fixture(scope="session")
def owner():
    return session_for(OWNER)


@pytest.fixture(scope="session")
def viewer():
    return session_for(VIEWER)


@pytest.fixture(scope="session")
def base():
    return BASE_URL
