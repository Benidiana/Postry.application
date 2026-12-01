import json
import os
import re

import httpx
from fastapi import HTTPException

try:
    from emergentintegrations.llm.chat import LlmChat, StreamDone, TextDelta, UserMessage
except ImportError:  # local runs without the Emergent LLM package
    LlmChat = StreamDone = TextDelta = UserMessage = None

from core import db, new_id, now_iso
from platforms import PLATFORMS

# Free-tier friendly default for Google AI Studio keys.
GOOGLE_MODEL = os.environ.get("GOOGLE_AI_MODEL", "gemini-2.0-flash")
EMERGENT_PROVIDER, EMERGENT_MODEL = "gemini", "gemini-3-flash-preview"
GOOGLE_API = "https://generativelanguage.googleapis.com/v1beta"


def _google_key() -> str:
    return (os.environ.get("GOOGLE_AI_API_KEY") or os.environ.get("GEMINI_API_KEY") or "").strip()


def _emergent_key() -> str:
    return (os.environ.get("EMERGENT_LLM_KEY") or "").strip()


def backend() -> str | None:
    """Prefer free Google AI Studio when a key is present; otherwise Emergent."""
    if _google_key():
        return "google"
    if _emergent_key() and LlmChat is not None:
        return "emergent"
    return None


def configured() -> bool:
    return backend() is not None


def active_provider() -> str:
    return "gemini"


def active_model() -> str:
    kind = backend()
    if kind == "google":
        return GOOGLE_MODEL
    if kind == "emergent":
        return EMERGENT_MODEL
    return GOOGLE_MODEL


PROVIDER = "gemini"
MODEL = GOOGLE_MODEL


def ensure_ready() -> str:
    kind = backend()
    if not kind:
        raise HTTPException(
            status_code=503,
            detail="AI provider is not configured. Add GOOGLE_AI_API_KEY (free Gemini) or EMERGENT_LLM_KEY.",
        )
    return kind


def _chat(system: str):
    """Emergent-only helper kept for older call sites; prefer ensure_ready + complete/stream."""
    ensure_ready()
    if backend() != "emergent":
        raise HTTPException(status_code=503, detail="Emergent LLM is not configured")
    return LlmChat(api_key=_emergent_key(), session_id=new_id(), system_message=system).with_model(EMERGENT_PROVIDER, EMERGENT_MODEL)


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


def _google_payload(system: str, prompt: str) -> dict:
    return {
        "system_instruction": {"parts": [{"text": system}]},
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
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


async def _google_complete(system: str, prompt: str) -> str:
    key = _google_key()
    url = f"{GOOGLE_API}/models/{GOOGLE_MODEL}:generateContent"
    async with httpx.AsyncClient(timeout=90.0) as client:
        response = await client.post(url, params={"key": key}, json=_google_payload(system, prompt))
    if response.status_code >= 400:
        detail = response.text[:240]
        raise HTTPException(status_code=502, detail=f"Google AI error: {detail}")
    text = _extract_google_text(response.json()).strip()
    if not text:
        raise HTTPException(status_code=502, detail="Google AI returned an empty response")
    return text


async def _emergent_complete(system: str, prompt: str) -> str:
    try:
        out = await _chat(system).send_message(UserMessage(text=prompt))
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"AI provider error: {str(exc)[:200]}")
    return (out if isinstance(out, str) else str(out)).strip()


async def complete(ctx: dict, task: str, system: str, prompt: str) -> str:
    kind = ensure_ready()
    try:
        out = await (_google_complete(system, prompt) if kind == "google" else _emergent_complete(system, prompt))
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


async def _google_stream(system: str, prompt: str):
    key = _google_key()
    url = f"{GOOGLE_API}/models/{GOOGLE_MODEL}:streamGenerateContent"
    collected = []
    async with httpx.AsyncClient(timeout=120.0) as client:
        async with client.stream(
            "POST",
            url,
            params={"key": key, "alt": "sse"},
            json=_google_payload(system, prompt),
        ) as response:
            if response.status_code >= 400:
                body = (await response.aread()).decode("utf-8", errors="replace")[:240]
                yield f"data: {json.dumps({'error': f'Google AI error: {body}'})}\n\n"
                return
            async for line in response.aiter_lines():
                if not line:
                    continue
                if line.startswith("data:"):
                    payload = line[5:].strip()
                else:
                    payload = line.strip()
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
                chunk = _extract_google_text(data)
                if chunk:
                    collected.append(chunk)
                    yield f"data: {json.dumps({'delta': chunk})}\n\n"
    yield "".join(collected), True


async def _emergent_stream(system: str, prompt: str):
    chat = _chat(system)
    collected = []
    try:
        async for ev in chat.stream_message(UserMessage(text=prompt)):
            if isinstance(ev, TextDelta):
                collected.append(ev.content)
                yield f"data: {json.dumps({'delta': ev.content})}\n\n"
            elif isinstance(ev, StreamDone):
                break
    except Exception as exc:
        yield f"data: {json.dumps({'error': f'AI provider error: {str(exc)[:200]}'})}\n\n"
        return
    yield "".join(collected), True


async def stream(ctx: dict, task: str, system: str, prompt: str):
    kind = ensure_ready()
    collected = ""
    agen = _google_stream(system, prompt) if kind == "google" else _emergent_stream(system, prompt)
    async for item in agen:
        if isinstance(item, tuple) and item and item[-1] is True:
            collected = item[0]
            break
        yield item
    await track(ctx, task, prompt, collected)
    yield f"data: {json.dumps({'done': True})}\n\n"


# Keep module-level MODEL/PROVIDER in sync for status endpoints that read attributes.
def refresh_status_attrs():
    global PROVIDER, MODEL
    PROVIDER = active_provider()
    MODEL = active_model()


refresh_status_attrs()
