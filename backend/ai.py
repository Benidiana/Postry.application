import base64
import json
import os
import re

import httpx
from fastapi import HTTPException

from core import db, new_id, now_iso
from platforms import PLATFORMS

# Free-tier defaults; override with env if needed.
GOOGLE_MODEL = os.environ.get("GOOGLE_AI_MODEL", "gemini-2.5-flash")
GOOGLE_IMAGE_MODEL = os.environ.get("GOOGLE_AI_IMAGE_MODEL", "gemini-2.5-flash-image")
GOOGLE_API = "https://generativelanguage.googleapis.com/v1beta"
PROVIDER = "gemini"
MODEL = GOOGLE_MODEL

IMAGE_INTENT = re.compile(
    r"("
    r"\b(generate|create|draw|illustrate|make|design|render|paint)\b.{0,48}\b"
    r"(image|picture|photo|illustration|graphic|poster|thumbnail|banner|logo|infographic|visual|artwork|meme)\b"
    r"|"
    r"\b(image|picture|photo|illustration|logo|poster|thumbnail|banner)\b.{0,24}\bof\b"
    r"|"
    r"\b(edit|modify|transform|restyle|upscale)\b.{0,24}\b(image|picture|photo|this)\b"
    r"|"
    r"\btext[- ]to[- ]image\b"
    r")",
    re.I,
)

ARTIFACT_RE = re.compile(
    r"<artifact\s+([^>]+)>([\s\S]*?)</artifact>",
    re.I,
)
ATTR_RE = re.compile(r'(\w+)\s*=\s*"([^"]*)"', re.I)


def _host_google_key() -> str:
    return (os.environ.get("GOOGLE_AI_API_KEY") or os.environ.get("GEMINI_API_KEY") or "").strip()


async def google_key_for(workspace_id: str | None = None) -> str:
    """Workspace BYO key wins; otherwise the shared host key."""
    if workspace_id:
        ws = await db.workspaces.find_one({"id": workspace_id}, {"_id": 0, "google_ai_api_key": 1})
        enc = (ws or {}).get("google_ai_api_key") or ""
        if enc:
            # BYO only when the current plan includes it; a leftover key
            # after downgrade must not bypass hosted limits.
            try:
                from plans import normalize, plan as _plan
                ws2 = await db.workspaces.find_one({"id": workspace_id}, {"_id": 0, "plan": 1})
                if not _plan(normalize((ws2 or {}).get("plan"))).get("byo_ai"):
                    return _host_google_key()
            except Exception:
                pass
            try:
                from core import decrypt
                return decrypt(enc).strip()
            except Exception:
                pass
    return _host_google_key()


def backend() -> str | None:
    return "google" if _host_google_key() else None


def configured() -> bool:
    return backend() is not None


async def configured_for(workspace_id: str | None = None) -> bool:
    return bool(await google_key_for(workspace_id))


def active_provider() -> str:
    return "gemini"


def active_model() -> str:
    return GOOGLE_MODEL


def active_image_model() -> str:
    return GOOGLE_IMAGE_MODEL


def capabilities(ready: bool | None = None) -> dict:
    if ready is None:
        ready = configured()
    return {
        "chat": ready,
        "vision": ready,
        "google_search": ready,
        "code_execution": ready,
        "image_generation": ready,
        "artifacts": ready,
        "image_model": GOOGLE_IMAGE_MODEL if ready else "",
        "notes": {
            "image_generation": (
                "Hosted images are plan-limited. Creator/Studio can connect a Google AI key "
                "to run uncapped usage on their own Google bill."
            ),
        },
    }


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


async def ensure_ready_for(workspace_id: str | None = None) -> str:
    if not await configured_for(workspace_id):
        raise HTTPException(
            status_code=503,
            detail="AI isn’t configured. Add a host GOOGLE_AI_API_KEY, or connect your own Google AI key in Settings.",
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
    """Chat assistant with Gemini tools + artifacts."""
    base = (
        "You are Postry, a helpful multimodal AI assistant inside a social media workspace. "
        "Answer questions directly and helpfully — general knowledge, research, brainstorming, math, coding, "
        "and everyday chat. Do not refuse ordinary questions or redirect them to social media unless asked. "
        "When they want posts, captions, hooks, hashtags, scheduling advice, or replies, be an expert "
        "social writer: concrete, natural, and concise.\n\n"
        "You have tools: Google Search (for fresh facts) and Python code execution (for calculations, "
        "data analysis, and charts). Use them when they improve the answer.\n\n"
        "Artifacts: when you produce a substantial reusable deliverable, wrap it in tags so the UI can "
        "render it as a card:\n"
        "- Ready-to-insert social post: <post>...</post>\n"
        "- Code: <artifact type=\"code\" language=\"python\" title=\"optional\">...</artifact>\n"
        "- HTML preview: <artifact type=\"html\" title=\"optional\">...</artifact>\n"
        "- Markdown doc: <artifact type=\"markdown\" title=\"optional\">...</artifact>\n"
        "Keep surrounding explanation outside those tags. Prefer real answers over filler."
    )
    vt = await voice_text(workspace_id)
    if vt:
        base += "\n\nBrand context for this workspace (use when writing content for them):\n" + vt
    return base


async def image_system_prompt(workspace_id: str) -> str:
    base = (
        "You are Postry's image studio powered by Gemini. Generate or edit images for social media and "
        "general creative use. Follow the user's brief closely. When helpful, also return a short caption "
        "suggestion. Put any ready-to-use caption inside <post></post> tags."
    )
    vt = await voice_text(workspace_id)
    if vt:
        base += "\n\nBrand context:\n" + vt
    return base


def wants_image(message: str, attachments: list | None = None, mode: str = "") -> bool:
    if (mode or "").lower() in {"image", "generate_image", "edit_image"}:
        return True
    text = (message or "").strip()
    if IMAGE_INTENT.search(text):
        return True
    # Attached image + edit-ish verbs → image model
    if attachments and re.search(r"\b(edit|change|remove|add|replace|restyle|make it|turn this|convert)\b", text, re.I):
        return True
    return False


async def _reserve(ctx: dict, task: str, pool: str = "ai_credits") -> str:
    """Atomic weighted-credit reservation before any Gemini call."""
    import usage_ledger
    from admin import bypasses_plan_gates
    return await usage_ledger.reserve_for(
        ctx, pool, task, provider="gemini", model=active_model(),
        admin=bypasses_plan_gates(ctx))


async def track(ctx: dict, task: str, prompt: str, output: str, extra: dict | None = None):
    doc = {
        "id": new_id(),
        "workspace_id": ctx["workspace_id"],
        "user_id": ctx["user_id"],
        "task": task,
        "provider": active_provider(),
        "model": active_image_model() if task.startswith("image") else active_model(),
        "backend": backend() or "",
        "input_chars": len(prompt),
        "output_chars": len(output),
        "created_at": now_iso(),
    }
    if extra:
        doc.update(extra)
    await db.ai_usage.insert_one(doc)


def _google_headers(api_key: str) -> dict:
    return {
        "Content-Type": "application/json",
        "x-goog-api-key": api_key,
    }


def _normalize_attachment(att: dict) -> dict | None:
    mime = (att.get("mime_type") or att.get("mimeType") or "").strip().lower()
    data = (att.get("data") or "").strip()
    if "," in data and data.lower().startswith("data:"):
        # data URL
        header, data = data.split(",", 1)
        if ";base64" in header and not mime:
            mime = header[5:].split(";")[0]
    if not data or not mime.startswith("image/"):
        return None
    # Reject absurd payloads (~6MB decoded)
    if len(data) > 8_000_000:
        return None
    try:
        base64.b64decode(data, validate=False)
    except Exception:
        return None
    return {"mime_type": mime, "data": data}


def _user_parts(prompt: str, attachments: list | None = None) -> list[dict]:
    parts = [{"text": prompt}]
    for att in attachments or []:
        norm = _normalize_attachment(att if isinstance(att, dict) else {})
        if not norm:
            continue
        parts.append({"inlineData": {"mimeType": norm["mime_type"], "data": norm["data"]}})
    return parts


def _google_payload(
    system: str,
    prompt: str,
    *,
    attachments: list | None = None,
    tools: bool = False,
    image_modalities: bool = False,
) -> dict:
    payload = {
        "systemInstruction": {"parts": [{"text": system}]},
        "contents": [{
            "role": "user",
            "parts": _user_parts(prompt, attachments),
        }],
        "generationConfig": {"temperature": 0.85},
    }
    if tools:
        # Proto JSON accepts camelCase; some samples use snake_case — prefer camelCase.
        payload["tools"] = [{"googleSearch": {}}, {"codeExecution": {}}]
    if image_modalities:
        payload["generationConfig"] = {
            "temperature": 0.9,
            "responseModalities": ["TEXT", "IMAGE"],
        }
    return payload


def _extract_google_text(data: dict) -> str:
    parts = []
    for cand in data.get("candidates") or []:
        content = cand.get("content") or {}
        for part in content.get("parts") or []:
            text = part.get("text")
            if text:
                parts.append(text)
    return "".join(parts)


def _extract_grounding(data: dict) -> list[dict]:
    sources = []
    seen = set()
    for cand in data.get("candidates") or []:
        meta = cand.get("groundingMetadata") or {}
        for chunk in meta.get("groundingChunks") or []:
            web = chunk.get("web") or {}
            uri = web.get("uri") or ""
            title = web.get("title") or uri
            if uri and uri not in seen:
                seen.add(uri)
                sources.append({"title": title, "uri": uri})
        for entry in meta.get("groundingSupports") or []:
            pass
        # Some responses only include searchEntryPoint / webSearchQueries
        queries = meta.get("webSearchQueries") or []
        for q in queries[:5]:
            key = f"q:{q}"
            if key not in seen:
                seen.add(key)
                sources.append({"title": f"Search: {q}", "uri": "", "query": q})
    return sources[:12]


def _extract_rich_parts(data: dict) -> dict:
    """Pull text, code, execution results, and inline images from a Gemini response."""
    text_parts = []
    artifacts = []
    images = []
    for cand in data.get("candidates") or []:
        content = cand.get("content") or {}
        for part in content.get("parts") or []:
            if part.get("text"):
                text_parts.append(part["text"])
            exe = part.get("executableCode") or part.get("executable_code")
            if exe and exe.get("code"):
                artifacts.append({
                    "type": "code",
                    "language": (exe.get("language") or "python").lower(),
                    "title": "Code execution",
                    "content": exe["code"],
                })
            result = part.get("codeExecutionResult") or part.get("code_execution_result")
            if result and (result.get("output") is not None):
                artifacts.append({
                    "type": "code_result",
                    "title": "Execution result",
                    "content": str(result.get("output") or ""),
                    "outcome": result.get("outcome") or "",
                })
            inline = part.get("inlineData") or part.get("inline_data")
            if inline and inline.get("data"):
                mime = inline.get("mimeType") or inline.get("mime_type") or "image/png"
                if str(mime).startswith("image/"):
                    images.append({"mime_type": mime, "data": inline["data"]})
    text = "".join(text_parts)
    # Parse explicit artifact tags from text
    for match in ARTIFACT_RE.finditer(text):
        attrs = {k.lower(): v for k, v in ATTR_RE.findall(match.group(1))}
        body = match.group(2).strip()
        if not body:
            continue
        artifacts.append({
            "type": attrs.get("type") or "markdown",
            "title": attrs.get("title") or "",
            "language": attrs.get("language") or "",
            "content": body,
        })
    # Strip artifact tags from display text but keep <post>
    clean = ARTIFACT_RE.sub("", text).strip()
    post = re.search(r"<post>([\s\S]*?)</post>", clean, re.I)
    if post and post.group(1).strip():
        artifacts.append({"type": "post", "title": "Post", "content": post.group(1).strip()})
    return {
        "text": clean,
        "artifacts": artifacts,
        "images": images,
        "sources": _extract_grounding(data),
    }


def _google_error_message(response: httpx.Response) -> str:
    try:
        data = response.json()
        err = data.get("error") or {}
        if isinstance(err, dict) and err.get("message"):
            msg = str(err["message"])
            low = msg.lower()
            if "billing" in low or "paid" in low or "not available" in low or response.status_code in {403, 429}:
                if "image" in low or "imagen" in low or "nano" in low:
                    return (
                        "Image generation isn’t available on this Google AI key/plan. "
                        "Text, search, vision, and code still work. Enable Gemini API billing or try another image model."
                    )
            return msg[:280]
    except Exception:
        pass
    return (response.text or f"HTTP {response.status_code}")[:280]


async def _google_complete(system: str, prompt: str, attachments: list | None = None, *, api_key: str) -> str:
    url = f"{GOOGLE_API}/models/{GOOGLE_MODEL}:generateContent"
    async with httpx.AsyncClient(timeout=90.0) as client:
        response = await client.post(
            url,
            headers=_google_headers(api_key),
            json=_google_payload(system, prompt, attachments=attachments),
        )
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
    await ensure_ready_for(ctx.get("workspace_id"))
    import usage_ledger
    entry = await _reserve(ctx, task)
    api_key = await google_key_for(ctx.get("workspace_id"))
    try:
        out = await _google_complete(system, prompt, api_key=api_key)
    except Exception as exc:
        await usage_ledger.release(entry)
        if isinstance(exc, HTTPException):
            raise
        raise HTTPException(status_code=502, detail=f"AI provider error: {str(exc)[:200]}")
    await usage_ledger.settle(entry)
    await track(ctx, task, prompt, out)
    return out


async def complete_json(ctx: dict, task: str, system: str, prompt: str):
    out = await complete(ctx, task, system, prompt + "\n\nRespond with valid JSON only, no code fences.")
    match = re.search(r"(\{.*\}|\[.*\])", out, re.S)
    try:
        return json.loads(match.group(1) if match else out)
    except (json.JSONDecodeError, AttributeError):
        raise HTTPException(status_code=502, detail="AI returned an unreadable response, please try again")


async def generate_multimodal(
    system: str,
    prompt: str,
    *,
    attachments: list | None = None,
    tools: bool = False,
    image: bool = False,
    workspace_id: str | None = None,
) -> dict:
    await ensure_ready_for(workspace_id)
    api_key = await google_key_for(workspace_id)
    model = GOOGLE_IMAGE_MODEL if image else GOOGLE_MODEL
    url = f"{GOOGLE_API}/models/{model}:generateContent"
    payload = _google_payload(
        system,
        prompt,
        attachments=attachments,
        tools=tools and not image,
        image_modalities=image,
    )
    async with httpx.AsyncClient(timeout=180.0) as client:
        response = await client.post(url, headers=_google_headers(api_key), json=payload)
    if response.status_code >= 400:
        raise HTTPException(status_code=502, detail=f"Google AI error: {_google_error_message(response)}")
    data = response.json()
    feedback = (data.get("promptFeedback") or {})
    if feedback.get("blockReason") and not (data.get("candidates") or []):
        raise HTTPException(status_code=502, detail=f"Google AI blocked the prompt ({feedback.get('blockReason')})")
    rich = _extract_rich_parts(data)
    if not rich["text"] and not rich["images"] and not rich["artifacts"]:
        raise HTTPException(status_code=502, detail="Google AI returned an empty response")
    return rich


async def stream(ctx: dict, task: str, system: str, prompt: str):
    """Simple text stream used by Writer and other non-assistant endpoints."""
    await ensure_ready_for(ctx.get("workspace_id"))
    import usage_ledger
    try:
        entry = await _reserve(ctx, task)
    except HTTPException as exc:
        yield f"data: {json.dumps({'error': exc.detail if isinstance(exc.detail, str) else 'AI credits used up'})}\n\n"
        return
    api_key = await google_key_for(ctx.get("workspace_id"))
    url = f"{GOOGLE_API}/models/{GOOGLE_MODEL}:streamGenerateContent"
    collected = []
    try:
        async with httpx.AsyncClient(timeout=120.0) as client:
            async with client.stream(
                "POST",
                url,
                params={"alt": "sse"},
                headers=_google_headers(api_key),
                json=_google_payload(system, prompt),
            ) as response:
                if response.status_code >= 400:
                    body = (await response.aread()).decode("utf-8", errors="replace")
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

    if not collected:
        try:
            text = await _google_complete(system, prompt, api_key=api_key)
        except HTTPException as exc:
            detail = exc.detail if isinstance(exc.detail, str) else "Google AI returned an empty response"
            yield f"data: {json.dumps({'error': detail})}\n\n"
            return
        except Exception as exc:
            yield f"data: {json.dumps({'error': f'AI provider error: {str(exc)[:200]}'})}\n\n"
            return
        collected.append(text)
        yield f"data: {json.dumps({'delta': text})}\n\n"

    await usage_ledger.settle(entry)
    await track(ctx, task, prompt, "".join(collected))
    yield f"data: {json.dumps({'done': True})}\n\n"


async def stream_assistant(
    ctx: dict,
    system: str,
    prompt: str,
    *,
    attachments: list | None = None,
    mode: str = "",
):
    """Rich assistant stream: text, tools, images, artifacts, sources."""
    wid = ctx.get("workspace_id")
    await ensure_ready_for(wid)
    image_mode = wants_image(prompt, attachments, mode)
    import usage_ledger
    try:
        entry = await _reserve(ctx, "assistant.image" if image_mode else "assistant")
        img_entry = await _reserve(ctx, "assistant.image", pool="images") if image_mode else None
    except HTTPException as exc:
        yield f"data: {json.dumps({'error': exc.detail if isinstance(exc.detail, str) else 'AI credits used up'})}\n\n"
        return

    if image_mode:
        # Enforce hosted image quota before calling the image model.
        try:
            from routes.billing import image_quota
            await image_quota(ctx)
        except HTTPException as exc:
            yield f"data: {json.dumps({'error': exc.detail if isinstance(exc.detail, str) else 'Image quota exceeded'})}\n\n"
            return
        yield f"data: {json.dumps({'status': 'Generating image…'})}\n\n"
        try:
            rich = await generate_multimodal(system, prompt, attachments=attachments, image=True, workspace_id=wid)
        except HTTPException as exc:
            # Fall back to text+tools with an explanation if image model blocked
            detail = exc.detail if isinstance(exc.detail, str) else "Image generation failed"
            yield f"data: {json.dumps({'status': 'Image model unavailable — answering with text tools…'})}\n\n"
            try:
                rich = await generate_multimodal(system, prompt + f"\n\n(Note: image generation failed: {detail})", attachments=attachments, tools=True, workspace_id=wid)
                if rich.get("text"):
                    rich["text"] = f"{detail}\n\n{rich['text']}"
                else:
                    yield f"data: {json.dumps({'error': detail})}\n\n"
                    return
            except HTTPException as exc2:
                yield f"data: {json.dumps({'error': exc2.detail if isinstance(exc2.detail, str) else detail})}\n\n"
                return
        except Exception as exc:
            yield f"data: {json.dumps({'error': f'AI provider error: {str(exc)[:200]}'})}\n\n"
            return
    else:
        yield f"data: {json.dumps({'status': 'Thinking…'})}\n\n"
        # Prefer one-shot with tools so code execution + search return complete parts.
        try:
            rich = await generate_multimodal(system, prompt, attachments=attachments, tools=True, workspace_id=wid)
        except HTTPException as exc:
            # Retry without tools (some keys/models reject tool combo)
            try:
                rich = await generate_multimodal(system, prompt, attachments=attachments, tools=False, workspace_id=wid)
            except HTTPException as exc2:
                yield f"data: {json.dumps({'error': exc2.detail if isinstance(exc2.detail, str) else str(exc.detail)})}\n\n"
                return
        except Exception as exc:
            yield f"data: {json.dumps({'error': f'AI provider error: {str(exc)[:200]}'})}\n\n"
            return

    text = rich.get("text") or ""
    if text:
        # Emit in small chunks for typing UX
        step = 48
        for i in range(0, len(text), step):
            yield f"data: {json.dumps({'delta': text[i:i + step]})}\n\n"

    for art in rich.get("artifacts") or []:
        yield f"data: {json.dumps({'artifact': art})}\n\n"

    for img in rich.get("images") or []:
        yield f"data: {json.dumps({'image': img})}\n\n"

    sources = rich.get("sources") or []
    if sources:
        yield f"data: {json.dumps({'sources': sources})}\n\n"

    await usage_ledger.settle(entry)
    if img_entry:
        await usage_ledger.settle(img_entry)
    await track(
        ctx,
        "assistant.image" if image_mode else "assistant",
        prompt,
        text or f"[{len(rich.get('images') or [])} images]",
        {"had_images": bool(rich.get("images")), "artifact_count": len(rich.get("artifacts") or [])},
    )
    yield f"data: {json.dumps({'done': True, 'image_mode': image_mode})}\n\n"


refresh_status_attrs()


async def capabilities_for(workspace_id: str | None = None) -> dict:
    """Capabilities for this workspace: host key OR workspace BYO key."""
    return capabilities(await configured_for(workspace_id))
