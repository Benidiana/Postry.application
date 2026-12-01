import os

import pytest

import ai


@pytest.fixture(autouse=True)
def clear_ai_env(monkeypatch):
    monkeypatch.delenv("GOOGLE_AI_API_KEY", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("EMERGENT_LLM_KEY", raising=False)
    monkeypatch.delenv("GOOGLE_AI_MODEL", raising=False)
    ai.refresh_status_attrs()
    yield
    ai.refresh_status_attrs()


def test_prefers_google_key(monkeypatch):
    monkeypatch.setenv("GOOGLE_AI_API_KEY", "test-google")
    monkeypatch.setenv("EMERGENT_LLM_KEY", "test-emergent")
    assert ai.backend() == "google"
    assert ai.configured() is True
    assert ai.active_model() == "gemini-2.0-flash"


def test_falls_back_to_emergent_when_no_google(monkeypatch):
    monkeypatch.setenv("EMERGENT_LLM_KEY", "test-emergent")
    monkeypatch.setattr(ai, "LlmChat", object)
    assert ai.backend() == "emergent"
    assert ai.active_model() == "gemini-3-flash-preview"


def test_unconfigured(monkeypatch):
    assert ai.backend() is None
    assert ai.configured() is False
    with pytest.raises(Exception) as exc:
        ai.ensure_ready()
    assert getattr(exc.value, "status_code", None) == 503


def test_google_complete(monkeypatch):
    import asyncio

    monkeypatch.setenv("GOOGLE_AI_API_KEY", "test-google")

    class FakeResponse:
        status_code = 200

        def json(self):
            return {"candidates": [{"content": {"parts": [{"text": "Hello from Gemini"}]}}]}

        @property
        def text(self):
            return ""

    class FakeClient:
        def __init__(self, *a, **k):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def post(self, *a, **k):
            return FakeResponse()

    monkeypatch.setattr(ai.httpx, "AsyncClient", FakeClient)

    async def fake_track(*a, **k):
        return None

    monkeypatch.setattr(ai, "track", fake_track)
    out = asyncio.run(ai.complete({"workspace_id": "w", "user_id": "u"}, "test", "sys", "hi"))
    assert out == "Hello from Gemini"


def test_extract_google_text():
    data = {"candidates": [{"content": {"parts": [{"text": "A"}, {"text": "B"}]}}]}
    assert ai._extract_google_text(data) == "AB"
