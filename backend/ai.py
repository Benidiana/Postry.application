import json
import os
import re

import httpx
from fastapi import HTTPException

from core import db, new_id, now_iso
from platforms import PLATFORMS

# Free-tier defaults; override with GOOGLE_AI_MODEL if needed.
GOOGLE_MODEL = os.environ.get("GOOGLE_AI_MODEL", "gemini-2.5-flash")
GOOGLE_API = "https://generativelanguage.googleapis.com/v1beta"
PROVIDER = "gemini"
MODEL = GOOGLE_MODEL


def _google_key() -> str:
    return (os.environ.get("GOOGLE_AI_API_KEY") or os.environ.get("GEMINI_API_KEY") or "").strip()


def backend() -> str | None:
    return "google" if _google_key() else None


def configured() -> bool:
    return backend() is not None


def active_provider() -> str:
    return "gemini"


def active_model() -> str:
    return GOOGLE_MODEL


def refresh_status_attrs():
    global PROVIDER, MODEL
    PROVIDER = active_provider()
    MODEL = active_model()


def ensure_ready() -> str:
    if not configured():
        raise HTTPException(
            status_code=503,
            detail="AI provider is not configured. Add GOOGLE_AI_API_KEY from Google AI Studio.",
        )
    return "google"


async def voice_text(workspace_id: str) -> str:
    v = await db.brand_voices.find_one({"workspace_id": workspace_id}, {"_id": 0}) or {}
    parts = [
        f"Brand: {v.get('name', '')}. {v.get('description', '')}",
        f"Personality: {', '.join(v.get('personality', []))}" if v.get("personality") else "",
        f"Tone: {v.get('tone')}" if v.get("tone") else "",
        f"Audience: {v.get('audience')}" if v.get("audience") else "",
        f"Preferred vocabulary: {', '.join(v.get('vocabulary', []))}" if v.get("vocabulary") else "",
        f"Never use: {', '.join(v.get('avoid', []))}" if v.get("avoid") else "",
        ("Writing examples:\n" + "\n---\n".join(v.get("examples", [])[:5])) if v.get("examples") else "",
    ]
    return "\n".join(p for p in parts if p)


def platform_rules(platform: str) -> str:
    p = PLATFORMS.get(platform)
    return f"Target platform: {p['name']} (max {p['limit']} characters)." if p else ""


async def system_prompt(workspace_id: str, use_voice: bool = True) -> str:
    base = ("You are Postry, a senior social media writer. Write natural, specific, human posts. "
            "Return only the requested content, no preamble, no markdown headings, no quotes around the post.")
    if use_voice:
        vt = await voice_text(workspace_id)
        if vt:
            base += "\n\nFollow this brand voice strictly:\n" + vt
    return base


async def assistant_system_prompt(workspace_id: str) -> str:
    """Chat assistant: answer normally, specialize in social when useful."""
    base = (
        "You are Postry, a helpful AI assistant inside a social media workspace. "
        "Answer the user's questions directly and helpfully — including general knowledge, explanations, "
        "brainstorming, research summaries, and everyday chat. Do not refuse ordinary questions or "
        "redirect them to social media unless they asked for that. "
        "When they want posts, captions, hooks, hashtags, scheduling advice, or replies, be an expert "
        "social writer: concrete, natural, and concise. "
        "When you produce a ready-to-insert post, put only the post text inside <post></post> tags."
    )
    vt = await voice_text(workspace_id)
    if vt:
        base += "\n\nBrand context for this workspace (use when writing content for them):\n" + vt
    return base


async def track(ctx: dict, task: str, prompt: str, output: str):
    await db.ai_usage.insert_one({
        "id": new_id(),
        "workspace_id": ctx["workspace_id"],
        "user_id": ctx["user_id"],
        "task": task,
        "provider": active_provider(),
        "model": active_model(),
        "backend": backend() or "",
        "input_chars": len(prompt),
        "output_chars": len(output),
        "created_at": now_iso(),
    })


def _google_headers() -> dict:
    return {
        "Content-Type": "application/json",
        "x-goog-api-key": _google_key(),
    }


def _google_payload(system: str, prompt: str) -> dict:
    return {
        "systemInstruction": {"parts": [{"text": system}]},
        "contents": [{
            "role": "user",
            "parts": [{"text": prompt}],
        }],
        "generationConfig": {"temperature": 0.85},
    }


def _extract_google_text(data: dict) -> str:
    parts = []
    for cand in data.get("candidates") or []:
        content = cand.get("content") or {}
        for part in content.get("parts") or []:
            text = part.get("text")
            if text:
                parts.append(text)
    return "".join(parts)


def _google_error_message(response: httpx.Response) -> str:
    try:
        data = response.json()
        err = data.get("error") or {}
        if isinstance(err, dict) and err.get("message"):
            return str(err["message"])[:240]
    except Exception:
        pass
    return (response.text or f"HTTP {response.status_code}")[:240]


async def _google_complete(system: str, prompt: str) -> str:
    url = f"{GOOGLE_API}/models/{GOOGLE_MODEL}:generateContent"
    async with httpx.AsyncClient(timeout=90.0) as client:
        response = await client.post(url, headers=_google_headers(), json=_google_payload(system, prompt))
    if response.status_code >= 400:
        raise HTTPException(status_code=502, detail=f"Google AI error: {_google_error_message(response)}")
    data = response.json()
    feedback = (data.get("promptFeedback") or {})
    if feedback.get("blockReason"):
        raise HTTPException(status_code=502, detail=f"Google AI blocked the prompt ({feedback.get('blockReason')})")
    text = _extract_google_text(data).strip()
    if not text:
        raise HTTPException(status_code=502, detail="Google AI returned an empty response")
    return text


async def complete(ctx: dict, task: str, system: str, prompt: str) -> str:
    ensure_ready()
    try:
        out = await _google_complete(system, prompt)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"AI provider error: {str(exc)[:200]}")
    await track(ctx, task, prompt, out)
    return out


async def complete_json(ctx: dict, task: str, system: str, prompt: str):
    out = await complete(ctx, task, system, prompt + "\n\nRespond with valid JSON only, no code fences.")
    match = re.search(r"(\{.*\}|\[.*\])", out, re.S)
    try:
        return json.loads(match.group(1) if match else out)
    except (json.JSONDecodeError, AttributeError):
        raise HTTPException(status_code=502, detail="AI returned an unreadable response, please try again")


async def stream(ctx: dict, task: str, system: str, prompt: str):
    ensure_ready()
    url = f"{GOOGLE_API}/models/{GOOGLE_MODEL}:streamGenerateContent"
    collected = []
    try:
        async with httpx.AsyncClient(timeout=120.0) as client:
            async with client.stream(
                "POST",
                url,
                params={"alt": "sse"},
                headers=_google_headers(),
                json=_google_payload(system, prompt),
            ) as response:
                if response.status_code >= 400:
                    body = (await response.aread()).decode("utf-8", errors="replace")
                    # Re-parse via Response helper when possible.
                    fake = httpx.Response(response.status_code, text=body)
                    yield f"data: {json.dumps({'error': f'Google AI error: {_google_error_message(fake)}'})}\n\n"
                    return

                buf = ""
                async for piece in response.aiter_text():
                    buf += piece
                    while "\n\n" in buf:
                        event, buf = buf.split("\n\n", 1)
                        data_lines = [
                            line[5:].lstrip()
                            for line in event.split("\n")
                            if line.startswith("data:")
                        ]
                        if not data_lines:
                            continue
                        payload = "\n".join(data_lines).strip()
                        if not payload or payload == "[DONE]":
                            continue
                        try:
                            data = json.loads(payload)
                        except json.JSONDecodeError:
                            continue
                        if data.get("error"):
                            msg = data["error"].get("message") if isinstance(data["error"], dict) else str(data["error"])
                            yield f"data: {json.dumps({'error': f'Google AI error: {str(msg)[:200]}'})}\n\n"
                            return
                        feedback = data.get("promptFeedback") or {}
                        if feedback.get("blockReason") and not (data.get("candidates") or []):
                            reason = feedback.get("blockReason")
                            yield f"data: {json.dumps({'error': f'Google AI blocked the prompt ({reason})'})}\n\n"
                            return
                        chunk = _extract_google_text(data)
                        if chunk:
                            collected.append(chunk)
                            yield f"data: {json.dumps({'delta': chunk})}\n\n"
    except Exception as exc:
        yield f"data: {json.dumps({'error': f'AI provider error: {str(exc)[:200]}'})}\n\n"
        return

    # If streaming produced nothing, fall back to a one-shot generateContent call.
    if not collected:
        try:
            text = await _google_complete(system, prompt)
        except HTTPException as exc:
            detail = exc.detail if isinstance(exc.detail, str) else "Google AI returned an empty response"
            yield f"data: {json.dumps({'error': detail})}\n\n"
            return
        except Exception as exc:
            yield f"data: {json.dumps({'error': f'AI provider error: {str(exc)[:200]}'})}\n\n"
            return
        collected.append(text)
        yield f"data: {json.dumps({'delta': text})}\n\n"

    await track(ctx, task, prompt, "".join(collected))
    yield f"data: {json.dumps({'done': True})}\n\n"


refresh_status_attrs()
