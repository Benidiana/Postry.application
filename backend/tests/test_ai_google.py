import asyncio
import os

import pytest

import ai


@pytest.fixture(autouse=True)
def clear_ai_env(monkeypatch):
    monkeypatch.delenv("GOOGLE_AI_API_KEY", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("GOOGLE_AI_MODEL", raising=False)
    ai.refresh_status_attrs()
    yield
    ai.refresh_status_attrs()


def test_google_key_configures(monkeypatch):
    monkeypatch.setenv("GOOGLE_AI_API_KEY", "test-google")
    assert ai.backend() == "google"
    assert ai.configured() is True
    assert ai.active_model() == "gemini-2.5-flash"


def test_unconfigured():
    assert ai.backend() is None
    assert ai.configured() is False
    with pytest.raises(Exception) as exc:
        ai.ensure_ready()
    assert getattr(exc.value, "status_code", None) == 503


def test_google_complete(monkeypatch):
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


def test_assistant_system_prompt_is_general(monkeypatch):
    async def no_voice(_wid):
        return ""

    monkeypatch.setattr(ai, "voice_text", no_voice)
    text = asyncio.run(ai.assistant_system_prompt("w"))
    assert "Answer the user's questions directly" in text
    assert "Do not refuse ordinary questions" in text
    assert "Return only the requested content" not in text


def test_google_payload_keeps_system_separate():
    payload = ai._google_payload("system rules", "who is donald trump")
    assert payload["systemInstruction"]["parts"][0]["text"] == "system rules"
    assert payload["contents"][0]["parts"][0]["text"] == "who is donald trump"


def test_stream_falls_back_when_sse_empty(monkeypatch):
    monkeypatch.setenv("GOOGLE_AI_API_KEY", "test-google")

    class FakeStreamResponse:
        status_code = 200

        async def aiter_text(self):
            if False:
                yield ""

        async def aread(self):
            return b""

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

    class FakeClient:
        def __init__(self, *a, **k):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        def stream(self, *a, **k):
            return FakeStreamResponse()

        async def post(self, *a, **k):
            class R:
                status_code = 200

                def json(self):
                    return {"candidates": [{"content": {"parts": [{"text": "fallback text"}]}}]}

                @property
                def text(self):
                    return ""

            return R()

    monkeypatch.setattr(ai.httpx, "AsyncClient", FakeClient)

    async def fake_track(*a, **k):
        return None

    monkeypatch.setattr(ai, "track", fake_track)

    async def collect():
        out = []
        async for chunk in ai.stream({"workspace_id": "w", "user_id": "u"}, "assistant", "sys", "hi"):
            out.append(chunk)
        return out

    chunks = asyncio.run(collect())
    joined = "".join(chunks)
    assert "fallback text" in joined
    assert '"done": true' in joined or '"done":true' in joined
