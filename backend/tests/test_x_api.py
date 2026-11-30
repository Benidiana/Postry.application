import hashlib
import base64

from x_api import authorize_url, code_challenge, pkce_verifier


def test_pkce_is_s256():
    verifier = pkce_verifier()
    assert 43 <= len(verifier) <= 128
    challenge = code_challenge(verifier)
    expect = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    assert challenge == expect
    assert "=" not in challenge


def test_authorize_url_uses_s256(monkeypatch):
    monkeypatch.setenv("X_CLIENT_ID", "cid")
    monkeypatch.setenv("X_CLIENT_SECRET", "sec")
    verifier = "a" * 43
    url = authorize_url("https://app.example/api/oauth/x/callback", "state1", verifier)
    assert "code_challenge_method=S256" in url
    assert "code_verifier" not in url
    assert "client_id=cid" in url
    assert "tweet.write" in url
    assert verifier not in url
