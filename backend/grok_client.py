"""Server-side Grok client for ready-made automations. The key never leaves this process."""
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



async def complete(system: str, user: str) -> str:
    key = api_key()
    if not key:
        raise HTTPException(status_code=503, detail="Automation isn’t switched on yet. Please try again later.")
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
        raise HTTPException(status_code=502, detail="Automation couldn’t be reached. Please try again in a moment.") from exc
    if response.status_code >= 400:
        raise HTTPException(status_code=502, detail="Automation couldn’t complete that. Please try again in a moment.")
    try:
        data = response.json()
        text = data["choices"][0]["message"]["content"]
    except (KeyError, IndexError, TypeError, ValueError) as exc:
        raise HTTPException(status_code=502, detail="Automation returned an unreadable response. Please try again.") from exc
    text = (text or "").strip()
    if not text:
        raise HTTPException(status_code=502, detail="Automation returned an empty response. Please try again.")
    return text
