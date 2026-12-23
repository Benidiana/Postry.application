"""Meta Model API client (OpenAI-compatible). Key server-side only: MODEL_API_KEY.

Docs (dev.meta.ai, checked 2026-12-23): base https://api.meta.ai/v1,
POST /v1/chat/completions, models muse-spark-1.3 / muse-ember-1.1.
A 404 is model_not_found: the model exists in docs but is not available
to this key/team. On 404 we list GET /v1/models for the key and retry
once with an available Muse text model, and surface Meta's own error
message otherwise instead of a bare status code.
"""
import os
import httpx
from fastapi import HTTPException
from muse_budget import cost_eur

PREFERRED = ["muse-spark-1.3", "muse-spark-1.2", "muse-spark-1.1",
             "muse-ember-1.1", "muse-ember-1.0"]


def base_url() -> str:
    """Normalise MODEL_API_BASE: accept host, /v1, or full endpoint."""
    base = (os.environ.get("MODEL_API_BASE") or "https://api.meta.ai/v1").strip().rstrip("/")
    if base.endswith("/chat/completions"):
        base = base[: -len("/chat/completions")]
    if base in ("https://api.meta.ai", "http://api.meta.ai"):
        base += "/v1"
    return base


def choose_model(requested: str, available: list[str]) -> str | None:
    """Pick requested if available, else best available Muse text model."""
    ids = [a for a in available if isinstance(a, str)]
    if requested in ids:
        return requested
    for cand in PREFERRED:
        if cand in ids:
            return cand
    for prefix in ("muse-spark-", "muse-ember-"):
        hits = sorted(i for i in ids if i.startswith(prefix) and "contributor" not in i)
        if hits:
            return hits[-1]
    return None


def _error_detail(r) -> str:
    try:
        err = (r.json() or {}).get("error") or {}
        msg = str(err.get("message") or "").strip()
        code = str(err.get("code") or "").strip()
        if msg:
            return f"{msg}" + (f" ({code})" if code else "")
    except Exception:
        pass
    return f"HTTP {r.status_code}"


def configured() -> bool:
    return bool((os.environ.get("MODEL_API_KEY") or "").strip()) or os.environ.get("AGENT_TEST_MOCK") == "1"


async def _post(client, key: str, model: str, messages: list[dict], tools) -> "httpx.Response":
    payload = {"model": model, "messages": messages}
    if tools:
        payload.update(tools=tools, tool_choice="auto")
    return await client.post(base_url() + "/chat/completions",
                             headers={"Authorization": f"Bearer {key}"}, json=payload)


async def chat(model: str, messages: list[dict], tools: list[dict] | None = None) -> dict:
    if os.environ.get("AGENT_TEST_MOCK") == "1":
        return {"message": {"role": "assistant", "content": "[mock] Done. Nothing was sent or published."},
                "usage": {"prompt_tokens": 100, "completion_tokens": 20}, "cost_eur": cost_eur(model, 100, 20), "model": model}
    key = (os.environ.get("MODEL_API_KEY") or "").strip()
    if not key:
        raise HTTPException(503, "Add MODEL_API_KEY on the server to turn on the Muse agent test.")
    used = model
    try:
        async with httpx.AsyncClient(timeout=90.0) as client:
            r = await _post(client, key, used, messages, tools)
            if r.status_code == 404:
                # model_not_found for this key/team: discover what it can use.
                lr = await client.get(base_url() + "/models",
                                      headers={"Authorization": f"Bearer {key}"})
                available = []
                if lr.status_code < 400:
                    try:
                        available = [m.get("id") for m in (lr.json() or {}).get("data") or []]
                    except Exception:
                        available = []
                fallback = choose_model(model, available)
                if fallback and fallback != model:
                    used = fallback
                    r = await _post(client, key, used, messages, tools)
                elif fallback == model:
                    raise HTTPException(502, f"Meta Model API: model {model} is listed for this key "
                                             f"but returned 404 — {_error_detail(r)}")
                else:
                    raise HTTPException(502, f"Meta Model API: no Muse Spark/Ember model is available "
                                             f"to this API key yet ({_error_detail(r)}). "
                                             f"Check model access in the Model API dashboard.")
    except httpx.HTTPError as exc:
        raise HTTPException(502, f"Meta Model API unreachable ({exc.__class__.__name__}).") from exc
    if r.status_code >= 400:
        raise HTTPException(502, f"Meta Model API error: {_error_detail(r)}")
    try:
        data = r.json(); message = data["choices"][0]["message"]; usage = data.get("usage") or {}
    except (KeyError, IndexError, TypeError, ValueError) as exc:
        raise HTTPException(502, "Meta Model API returned an unreadable response.") from exc
    cached = ((usage.get("prompt_tokens_details") or {}).get("cached_tokens") or 0)
    return {"message": message, "usage": usage, "model": used,
            "cost_eur": cost_eur(used, usage.get("prompt_tokens", 0), usage.get("completion_tokens", 0), cached)}
