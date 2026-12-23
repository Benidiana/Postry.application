import base64

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

import ai
from core import db, editor_ctx, get_ctx, get_owned, new_id, now_iso
from routes.billing import ai_quota
from platforms import PLATFORMS
from routes import content as content_routes

router = APIRouter(prefix="/api/ai")
P = {"_id": 0}
SSE_HEADERS = {"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}

ACTIONS = {
    "generate": "Write a {platform} post from this brief. Tone: {tone}. Format: {format}.\n\nBrief:\n{brief}",
    "rewrite": "Rewrite this {platform} post with a fresh angle, same meaning. Tone: {tone}.\n\n{text}",
    "shorten": "Make this {platform} post noticeably shorter and tighter, keep the core idea and hook.\n\n{text}",
    "expand": "Expand this {platform} post with one more concrete detail or example, keep it natural.\n\n{text}",
    "hook": "Rewrite only the opening line of this post to be a stronger hook; return the full post.\n\n{text}",
    "polish": "Fix grammar, rhythm and clarity of this {platform} post without changing the voice.\n\n{text}",
    "custom": "Apply this instruction to the {platform} post: {instruction}\n\nPost:\n{text}",
}


class WriteIn(BaseModel):
    action: str = "generate"
    brief: str = ""
    text: str = ""
    instruction: str = ""
    platform: str = "linkedin"
    tone: str = "on-brand"
    format: str = "single post"
    use_voice: bool = True


class VariantsIn(BaseModel):
    text: str = ""
    brief: str = ""
    platform: str = "linkedin"
    count: int = 3


class TextIn(BaseModel):
    text: str
    platform: str = "linkedin"


class RepurposeIn(BaseModel):
    source: str
    targets: list[str]
    use_voice: bool = True


class ConvIn(BaseModel):
    conversation_id: str = ""
    comment_id: str = ""


class AssistantAttachment(BaseModel):
    mime_type: str
    data: str  # base64 (optionally data-URL)


class AssistantIn(BaseModel):
    message: str
    page: str = ""
    context: str = ""
    mode: str = ""  # "" | "image"
    attachments: list[AssistantAttachment] = Field(default_factory=list)


def _pname(platform: str) -> str:
    if platform not in PLATFORMS:
        raise HTTPException(status_code=422, detail="Unknown platform")
    return PLATFORMS[platform]["name"]


def _prompt(body: WriteIn) -> str:
    if body.action not in ACTIONS:
        raise HTTPException(status_code=422, detail="Unknown action")
    if body.action == "generate" and not body.brief.strip():
        raise HTTPException(status_code=422, detail="Add a brief first")
    if body.action != "generate" and not body.text.strip():
        raise HTTPException(status_code=422, detail="There's no text to work on yet")
    pname = _pname(body.platform)
    return ACTIONS[body.action].format(platform=pname, tone=body.tone, format=body.format, brief=body.brief,
                                       text=body.text, instruction=body.instruction) + "\n\n" + ai.platform_rules(body.platform)


@router.get("/status")
async def status(ctx: dict = Depends(get_ctx)):
    month = now_iso()[:7]
    used = await db.ai_usage.count_documents({"workspace_id": ctx["workspace_id"], "created_at": {"$gte": month}})
    caps = await ai.capabilities_for(ctx["workspace_id"])
    return {
        "configured": await ai.configured_for(ctx["workspace_id"]),
        "provider": ai.active_provider(),
        "model": ai.active_model(),
        "image_model": ai.active_image_model(),
        "backend": "google" if await ai.configured_for(ctx["workspace_id"]) else "",
        "requests_this_month": used,
        "capabilities": caps,
    }


@router.post("/write/stream")
async def write_stream(body: WriteIn, ctx: dict = Depends(editor_ctx), _q: dict = Depends(ai_quota)):
    prompt = _prompt(body)
    system = await ai.system_prompt(ctx["workspace_id"], body.use_voice)
    await ai.ensure_ready_for(ctx["workspace_id"])  # host key OR workspace BYO key
    return StreamingResponse(ai.stream(ctx, f"write.{body.action}", system, prompt), media_type="text/event-stream", headers=SSE_HEADERS)


@router.post("/variants")
async def variants(body: VariantsIn, ctx: dict = Depends(editor_ctx), _q: dict = Depends(ai_quota)):
    src = body.text or body.brief
    if not src.strip():
        raise HTTPException(status_code=422, detail="Add a brief or text first")
    n = max(2, min(body.count, 4))
    _pname(body.platform)
    out = await ai.complete_json(ctx, "variants", await ai.system_prompt(ctx["workspace_id"]),
                                 f"Write {n} distinct alternative versions of a post for {PLATFORMS[body.platform]['name']} based on:\n{src}\n"
                                 f"{ai.platform_rules(body.platform)}\nReturn JSON: {{\"variants\": [{{\"angle\": \"short label\", \"text\": \"...\"}}]}}")
    return {"variants": out.get("variants", [])[:n]}


@router.post("/hashtags")
async def hashtags(body: TextIn, ctx: dict = Depends(editor_ctx), _q: dict = Depends(ai_quota)):
    _pname(body.platform)
    out = await ai.complete_json(ctx, "hashtags", "You are a social media strategist.",
                                 f"Suggest 8 relevant, non-spammy hashtags for this {PLATFORMS[body.platform]['name']} post. "
                                 f"Return JSON: {{\"hashtags\": [\"#tag\"]}}\n\n{body.text}")
    tags = [h if h.startswith("#") else f"#{h}" for h in out.get("hashtags", [])]
    return {"hashtags": list(dict.fromkeys(tags))[:10]}


@router.post("/repurpose")
async def repurpose(body: RepurposeIn, ctx: dict = Depends(editor_ctx), _q: dict = Depends(ai_quota)):
    targets = [t for t in body.targets if t in PLATFORMS]
    if not body.source.strip() or not targets:
        raise HTTPException(status_code=422, detail="Add source content and pick at least one platform")
    rules = "\n".join(f"- {t}: {PLATFORMS[t]['name']}, max {PLATFORMS[t]['limit']} characters" for t in targets)
    out = await ai.complete_json(ctx, "repurpose", await ai.system_prompt(ctx["workspace_id"], body.use_voice),
                                 f"Repurpose the source into a native post for each platform, preserving meaning and brand voice.\n{rules}\n"
                                 f"Return JSON object keyed by platform key with the post text as value.\n\nSource:\n{body.source[:12000]}")
    return {"results": {t: out.get(t, "") for t in targets}}


async def _thread_text(ctx: dict, body: ConvIn) -> tuple[str, str]:
    if body.conversation_id:
        conv = await get_owned("conversations", ctx, body.conversation_id)
        msgs = await db.messages.find({"conversation_id": conv["id"]}, P).sort("created_at", 1).to_list(50)
        return conv["platform"], "\n".join(f"{'Customer' if m['direction'] == 'in' else 'Brand'}: {m['text']}" for m in msgs)
    if body.comment_id:
        c = await get_owned("comments", ctx, body.comment_id)
        return c["platform"], f"Public {c['type']} from {c['author']['name']}: {c['text']}"
    raise HTTPException(status_code=422, detail="Provide a conversation or comment")


@router.post("/reply-suggestions")
async def reply_suggestions(body: ConvIn, ctx: dict = Depends(editor_ctx), _q: dict = Depends(ai_quota)):
    platform, thread = await _thread_text(ctx, body)
    out = await ai.complete_json(ctx, "reply_suggestions", await ai.system_prompt(ctx["workspace_id"]),
                                 f"Suggest 3 replies from the brand to the latest customer message on {PLATFORMS[platform]['name']}. "
                                 f"Tones: warm, professional, concise. Never promise things not stated.\n"
                                 f"Return JSON: {{\"suggestions\": [{{\"tone\": \"warm\", \"text\": \"...\"}}]}}\n\n{thread}")
    return {"suggestions": out.get("suggestions", [])[:3]}


@router.post("/summary")
async def summary(body: ConvIn, ctx: dict = Depends(get_ctx), _q: dict = Depends(ai_quota)):
    _, thread = await _thread_text(ctx, body)
    out = await ai.complete_json(ctx, "summary", "You summarise customer conversations for social media managers.",
                                 "Summarise this conversation in 1-2 sentences, give sentiment (positive/neutral/negative), "
                                 "intent (question/complaint/praise/opportunity/spam) and one next step.\n"
                                 f"Return JSON: {{\"summary\": \"\", \"sentiment\": \"\", \"intent\": \"\", \"next_step\": \"\"}}\n\n{thread}")
    return out


@router.post("/voice/analyze")
async def analyze_voice(ctx: dict = Depends(editor_ctx), _q: dict = Depends(ai_quota)):
    v = await db.brand_voices.find_one({"workspace_id": ctx["workspace_id"]}, P) or {}
    if not v.get("examples"):
        raise HTTPException(status_code=422, detail="Add at least one writing example first")
    out = await ai.complete_json(ctx, "voice.analyze", "You are a brand voice analyst.",
                                 "Analyse these writing examples. Return JSON: {\"personality\": [3-5 adjectives], \"tone\": \"one sentence\", "
                                 "\"vocabulary\": [5-8 characteristic words/phrases], \"avoid\": [3-5 things this writer never does], "
                                 "\"traits\": {\"line_length\": \"\", \"opens_with\": \"\", \"signature\": \"\"}}\n\n" + "\n---\n".join(v["examples"][:8]))
    return out


class WeeklyIn(BaseModel):
    platform: str = "linkedin"
    count: int = 5
    focus: str = ""


@router.post("/weekly")
async def weekly(body: WeeklyIn, ctx: dict = Depends(editor_ctx), _q: dict = Depends(ai_quota)):
    from datetime import datetime, timedelta, timezone
    pname = _pname(body.platform)
    n = max(3, min(body.count, 7))
    recent = await db.posts.find({"workspace_id": ctx["workspace_id"], "status": {"$in": ["published", "scheduled"]}}, {"_id": 0, "caption": 1}).sort("updated_at", -1).to_list(8)
    out = await ai.complete_json(ctx, "weekly", await ai.system_prompt(ctx["workspace_id"]),
                                 f"Plan next week's {pname} posts: write {n} complete, distinct posts (mix of story, opinion, practical tip, question). "
                                 f"{ai.platform_rules(body.platform)} Focus: {body.focus or 'whatever fits the brand'}.\n"
                                 "Avoid repeating these recent posts:\n" + "\n---\n".join(p["caption"][:300] for p in recent) +
                                 '\nReturn JSON: {"posts": [{"angle": "short label", "text": "..."}]}')
    channels = await db.channels.find({"workspace_id": ctx["workspace_id"], "platform": body.platform, "status": {"$nin": ["disconnected", "paused"]}}, {"_id": 0, "id": 1}).to_list(5)
    today = datetime.now(timezone.utc).replace(hour=9, minute=0, second=0, microsecond=0)
    start = today + timedelta(days=(7 - today.weekday()) % 7 or 7)
    batch, created = new_id(), []
    for i, p in enumerate(out.get("posts", [])[:n]):
        doc = {"id": new_id(), "workspace_id": ctx["workspace_id"], "caption": p.get("text", ""), "platform_captions": {},
               "channel_ids": [c["id"] for c in channels], "media_ids": [], "status": "draft", "scheduled_at": None, "timezone": "UTC",
               "suggested_at": (start + timedelta(days=i % 5)).isoformat(), "angle": p.get("angle", ""), "review": "pending", "batch_id": batch,
               "deliveries": [], "engagement": None, "source": "weekly", "is_sample": False, "created_by": ctx["user_id"],
               "created_at": now_iso(), "updated_at": now_iso()}
        await db.posts.insert_one(dict(doc))
        created.append(doc["id"])
    return {"batch_id": batch, "created": len(created)}


@router.post("/weekly/{post_id}/skip")
async def weekly_skip(post_id: str, ctx: dict = Depends(editor_ctx)):
    post = await get_owned("posts", ctx, post_id)
    if post.get("source") != "weekly":
        raise HTTPException(status_code=409, detail="Only Writer weekly drafts can be skipped here.")
    await db.posts.update_one({"id": post_id, "workspace_id": ctx["workspace_id"]}, {"$set": {"review": "skipped", "status": "archived", "updated_at": now_iso()}})
    return {"ok": True}


@router.get("/assistant/history")
async def assistant_history(ctx: dict = Depends(get_ctx)):
    items = await db.ai_messages.find({"workspace_id": ctx["workspace_id"], "user_id": ctx["user_id"]}, P).sort("created_at", -1).to_list(30)
    return list(reversed(items))


async def _save_generated_image(ctx: dict, mime_type: str, b64: str, title: str = "AI image") -> dict | None:
    try:
        raw = base64.b64decode(b64)
    except Exception:
        return None
    if not raw or len(raw) > content_routes.MAX_UPLOAD:
        return None
    ext = "png"
    if "jpeg" in mime_type or "jpg" in mime_type:
        ext = "jpg"
    elif "webp" in mime_type:
        ext = "webp"
    elif "gif" in mime_type:
        ext = "gif"
    mid = new_id()
    path = f"postry/{ctx['workspace_id']}/ai/{mid}.{ext}"
    await content_routes.put_object(path, raw, mime_type or f"image/{ext}")
    filename = f"{(title or 'ai-image').strip()[:40] or 'ai-image'}.{ext}"
    m = {
        "id": mid,
        "workspace_id": ctx["workspace_id"],
        "kind": "image",
        "storage_path": path,
        "external_url": "",
        "filename": filename,
        "content_type": mime_type or f"image/{ext}",
        "size": len(raw),
        "folder_id": None,
        "tags": ["ai-generated"],
        "is_sample": False,
        "is_deleted": False,
        "source": "ai",
        "uploaded_by": ctx["user_id"],
        "created_at": now_iso(),
    }
    await db.media.insert_one(dict(m))
    return {"type": "image", "title": title or "Generated image", "media_id": mid, "mime_type": m["content_type"], "filename": filename}


@router.post("/assistant/stream")
async def assistant(body: AssistantIn, ctx: dict = Depends(editor_ctx), _q: dict = Depends(ai_quota)):
    if not body.message.strip() and not body.attachments:
        raise HTTPException(status_code=422, detail="Ask something first")
    if len(body.attachments) > 4:
        raise HTTPException(status_code=422, detail="Attach up to 4 images")
    attachments = [a.model_dump() for a in body.attachments]
    history = await db.ai_messages.find({"workspace_id": ctx["workspace_id"], "user_id": ctx["user_id"]}, P).sort("created_at", -1).to_list(8)
    convo = "\n".join(f"{m['role']}: {m['text']}" for m in reversed(history))
    image_mode = ai.wants_image(body.message, attachments, body.mode)
    system = await (ai.image_system_prompt(ctx["workspace_id"]) if image_mode else ai.assistant_system_prompt(ctx["workspace_id"]))
    context_block = ""
    if body.page or body.context:
        context_block = f"Current page: {body.page or 'unknown'}\nPage context:\n{(body.context or '')[:4000]}\n\n"
    prompt = f"{context_block}Recent conversation:\n{convo or '(none)'}\n\nuser: {body.message or '(see attached image)'}"
    await ai.ensure_ready_for(ctx["workspace_id"])
    user_msg = {
        "id": new_id(),
        "workspace_id": ctx["workspace_id"],
        "user_id": ctx["user_id"],
        "role": "user",
        "text": body.message or "(attached image)",
        "attachment_count": len(attachments),
        "created_at": now_iso(),
    }
    await db.ai_messages.insert_one(dict(user_msg))

    async def gen():
        import json
        parts = []
        async for chunk in ai.stream_assistant(ctx, system, prompt, attachments=attachments, mode=body.mode):
            parts.append(chunk)
            yield chunk
        deltas = []
        artifacts = []
        sources = []
        for raw in parts:
            line = raw.strip()
            if not line.startswith("data:"):
                continue
            try:
                msg = json.loads(line[5:].strip())
            except json.JSONDecodeError:
                continue
            if msg.get("delta"):
                deltas.append(msg["delta"])
            if msg.get("artifact"):
                artifacts.append(msg["artifact"])
            if msg.get("sources"):
                sources = msg["sources"]
            if msg.get("image") and msg["image"].get("data"):
                saved = await _save_generated_image(
                    ctx,
                    msg["image"].get("mime_type") or "image/png",
                    msg["image"]["data"],
                    title="Generated with Postry AI",
                )
                if saved:
                    artifacts.append(saved)
                    # Tell the client the persisted media id (without re-sending base64)
                    yield f"data: {json.dumps({'artifact': saved})}\n\n"
        text = "".join(deltas).strip()
        if text or artifacts:
            await db.ai_messages.insert_one({
                "id": new_id(),
                "workspace_id": ctx["workspace_id"],
                "user_id": ctx["user_id"],
                "role": "assistant",
                "text": text,
                "artifacts": artifacts,
                "sources": sources,
                "created_at": now_iso(),
            })
    return StreamingResponse(gen(), media_type="text/event-stream", headers=SSE_HEADERS)


@router.delete("/assistant/history")
async def clear_history(ctx: dict = Depends(get_ctx)):
    await db.ai_messages.delete_many({"workspace_id": ctx["workspace_id"], "user_id": ctx["user_id"]})
    return {"ok": True}
