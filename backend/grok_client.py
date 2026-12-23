"""Server-side Grok client. The key never leaves this process."""
import os

import httpx
from fastapi import HTTPException

API = "https://api.x.ai/v1/chat/completions"  # xAI API host (api.grok.com was wrong: every call failed)


def api_key() -> str:
    return (os.environ.get("GROK_API_KEY") or "").strip()


def model() -> str:
    return (os.environ.get("GROK_MODEL") or "grok-4.7").strip() or "grok-4.7"


def configured() -> bool:
    return bool(api_key())


async def chat(messages: list[dict], tools: list[dict] | None = None) -> dict:
    """One Grok turn. Returns the assistant message, including any tool calls."""
    key = api_key()
    if not key:
        raise HTTPException(status_code=503, detail="Account assistant isn’t switched on yet. Please try again later.")
    payload = {"model": model(), "messages": messages, "temperature": 0.4}
    if tools:
        payload["tools"] = tools
        payload["tool_choice"] = "auto"
    try:
        async with httpx.AsyncClient(timeout=90.0) as client:
            response = await client.post(
                API,
                headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
                json=payload,
            )
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail="Account assistant couldn’t be reached. Please try again in a moment.") from exc
    if response.status_code >= 400:
        raise HTTPException(status_code=502, detail="Account assistant couldn’t complete that. Please try again in a moment.")
    try:
        message = response.json()["choices"][0]["message"]
    except (KeyError, IndexError, TypeError, ValueError) as exc:
        raise HTTPException(status_code=502, detail="Account assistant returned an unreadable response. Please try again.") from exc
    if not isinstance(message, dict):
        raise HTTPException(status_code=502, detail="Account assistant returned an unreadable response. Please try again.")
    message["role"] = "assistant"
    message["content"] = message.get("content") or ""
    return message


async def complete(system: str, user: str) -> str:
    key = api_key()
    if not key:
        raise HTTPException(status_code=503, detail="Account assistant isn’t switched on yet. Please try again later.")
    try:
        async with httpx.AsyncClient(timeout=60.0) as client:
            response = await client.post(
                API,
                headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
                json={
                    "model": model(),
                    "messages": [
                        {"role": "system", "content": system},
                        {"role": "user", "content": user[:8000]},
                    ],
                    "temperature": 0.4,
                },
            )
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail="Account assistant couldn’t be reached. Please try again in a moment.") from exc
    if response.status_code >= 400:
        raise HTTPException(status_code=502, detail="Account assistant couldn’t complete that. Please try again in a moment.")
    try:
        data = response.json()
        text = data["choices"][0]["message"]["content"]
    except (KeyError, IndexError, TypeError, ValueError) as exc:
        raise HTTPException(status_code=502, detail="Account assistant returned an unreadable response. Please try again.") from exc
    text = (text or "").strip()
    if not text:
        raise HTTPException(status_code=502, detail="Account assistant returned an empty response. Please try again.")
    return text
