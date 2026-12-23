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


def _clean(value: str | None) -> str:
    """Strip whitespace and accidental surrounding quotes from env values."""
    v = (value or "").strip()
    if len(v) >= 2 and v[0] == v[-1] and v[0] in ("'", '"'):
        v = v[1:-1].strip()
    return v


def base_url() -> str:
    """Normalise MODEL_API_BASE: accept host, /v1, or full endpoint."""
    base = (_clean(os.environ.get("MODEL_API_BASE")) or "https://api.meta.ai/v1").rstrip("/")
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


def model_ids(payload) -> list[str]:
    """Extract ids from /v1/models in any documented/observed shape.

    OpenAI-standard is {"data": [{"id": ...}]}; also tolerate
    {"models": [...]} / bare list / {"id"|"name"|"model": ...} items,
    so a shape change can never masquerade as 'no models available'.
    """
    items = []
    if isinstance(payload, dict):
        for field in ("data", "models", "items"):
            if isinstance(payload.get(field), list):
                items = payload[field]
                break
    elif isinstance(payload, list):
        items = payload
    ids = []
    for item in items:
        if isinstance(item, str):
            ids.append(item)
        elif isinstance(item, dict):
            for field in ("id", "name", "model"):
                if isinstance(item.get(field), str) and item[field]:
                    ids.append(item[field])
                    break
    return ids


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
    return bool(_clean(os.environ.get("MODEL_API_KEY"))) or os.environ.get("AGENT_TEST_MOCK") == "1"


async def _post(client, key: str, model: str, messages: list[dict], tools) -> "httpx.Response":
    payload = {"model": model, "messages": messages}
    if tools:
        payload.update(tools=tools, tool_choice="auto")
    return await client.post(base_url() + "/chat/completions",
                             headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"}, json=payload)


async def chat(model: str, messages: list[dict], tools: list[dict] | None = None) -> dict:
    if os.environ.get("AGENT_TEST_MOCK") == "1":
        return {"message": {"role": "assistant", "content": "[mock] Done. Nothing was sent or published."},
                "usage": {"prompt_tokens": 100, "completion_tokens": 20}, "cost_eur": cost_eur(model, 100, 20), "model": model}
    key = _clean(os.environ.get("MODEL_API_KEY"))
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
                        available = model_ids(lr.json())
                    except Exception:
                        available = []
                # Diagnostics only: model ids, list status, base URL and
                # key format — never the key itself.
                diag = (f"GET /models -> HTTP {lr.status_code}; "
                        f"models for this key: {', '.join(available) if available else '(none listed)'}; "
                        f"base: {base_url()}; "
                        f"key format LLM_*: {'yes' if key.startswith('LLM_') else 'NO'}")
                fallback = choose_model(model, available)
                if fallback and fallback != model:
                    used = fallback
                    r = await _post(client, key, used, messages, tools)
                    if r.status_code == 404:
                        raise HTTPException(502, f"Meta Model API: {model} and fallback {used} "
                                                 f"both returned 404 ({_error_detail(r)}). {diag}")
                elif fallback == model:
                    raise HTTPException(502, f"Meta Model API: model {model} is listed for this key "
                                             f"but chat returned 404 — {_error_detail(r)}. {diag}")
                else:
                    raise HTTPException(502, f"Meta Model API: no Muse Spark/Ember model is available "
                                             f"to this API key yet ({_error_detail(r)}). {diag}. "
                                             f"If the playground shows muse-spark-1.3, this key is in a "
                                             f"different team/project or Render still holds the old key: "
                                             f"create the key in the playground's project and replace "
                                             f"MODEL_API_KEY in Render, then redeploy.")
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
