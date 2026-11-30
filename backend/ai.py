import json
import os
import re

try:
    from emergentintegrations.llm.chat import LlmChat, StreamDone, TextDelta, UserMessage
except ImportError:  # local runs without the Emergent LLM package
    LlmChat = StreamDone = TextDelta = UserMessage = None
from fastapi import HTTPException

from core import db, new_id, now_iso
from platforms import PLATFORMS

PROVIDER, MODEL = "gemini", "gemini-3-flash-preview"


def configured() -> bool:
    return bool(os.environ.get("EMERGENT_LLM_KEY")) and LlmChat is not None


def _chat(system: str) -> LlmChat:
    if not configured():
        raise HTTPException(status_code=503, detail="AI provider is not configured")
    return LlmChat(api_key=os.environ["EMERGENT_LLM_KEY"], session_id=new_id(), system_message=system).with_model(PROVIDER, MODEL)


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
    await db.ai_usage.insert_one({"id": new_id(), "workspace_id": ctx["workspace_id"], "user_id": ctx["user_id"],
                                  "task": task, "provider": PROVIDER, "model": MODEL, "input_chars": len(prompt),
                                  "output_chars": len(output), "created_at": now_iso()})


async def complete(ctx: dict, task: str, system: str, prompt: str) -> str:
    try:
        out = await _chat(system).send_message(UserMessage(text=prompt))
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"AI provider error: {str(exc)[:200]}")
    out = out if isinstance(out, str) else str(out)
    await track(ctx, task, prompt, out)
    return out.strip()


async def complete_json(ctx: dict, task: str, system: str, prompt: str):
    out = await complete(ctx, task, system, prompt + "\n\nRespond with valid JSON only, no code fences.")
    match = re.search(r"(\{.*\}|\[.*\])", out, re.S)
    try:
        return json.loads(match.group(1) if match else out)
    except (json.JSONDecodeError, AttributeError):
        raise HTTPException(status_code=502, detail="AI returned an unreadable response, please try again")


async def stream(ctx: dict, task: str, system: str, prompt: str):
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
    await track(ctx, task, prompt, "".join(collected))
    yield f"data: {json.dumps({'done': True})}\n\n"
