"""Meta Model API client (OpenAI-compatible). Key server-side only: MODEL_API_KEY."""
import os
import httpx
from fastapi import HTTPException
from muse_budget import cost_eur

API = os.environ.get("MODEL_API_BASE", "https://api.meta.ai/v1").rstrip("/") + "/chat/completions"

def configured() -> bool:
    return bool((os.environ.get("MODEL_API_KEY") or "").strip()) or os.environ.get("AGENT_TEST_MOCK") == "1"

async def chat(model: str, messages: list[dict], tools: list[dict] | None = None) -> dict:
    if os.environ.get("AGENT_TEST_MOCK") == "1":
        return {"message": {"role": "assistant", "content": "[mock] Done. Nothing was sent or published."},
                "usage": {"prompt_tokens": 100, "completion_tokens": 20}, "cost_eur": cost_eur(model, 100, 20), "model": model}
    key = (os.environ.get("MODEL_API_KEY") or "").strip()
    if not key:
        raise HTTPException(503, "Add MODEL_API_KEY on the server to turn on the Muse agent test.")
    payload = {"model": model, "messages": messages, "temperature": 0.4}
    if tools:
        payload.update(tools=tools, tool_choice="auto")
    try:
        async with httpx.AsyncClient(timeout=90.0) as client:
            r = await client.post(API, headers={"Authorization": f"Bearer {key}"}, json=payload)
    except httpx.HTTPError as exc:
        raise HTTPException(502, f"Meta Model API unreachable ({exc.__class__.__name__}).") from exc
    if r.status_code >= 400:
        raise HTTPException(502, f"Meta Model API returned HTTP {r.status_code}.")
    try:
        data = r.json(); message = data["choices"][0]["message"]; usage = data.get("usage") or {}
    except (KeyError, IndexError, TypeError, ValueError) as exc:
        raise HTTPException(502, "Meta Model API returned an unreadable response.") from exc
    cached = ((usage.get("prompt_tokens_details") or {}).get("cached_tokens") or 0)
    return {"message": message, "usage": usage, "model": model,
            "cost_eur": cost_eur(model, usage.get("prompt_tokens", 0), usage.get("completion_tokens", 0), cached)}
