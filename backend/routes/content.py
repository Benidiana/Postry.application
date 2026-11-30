import os
import re
from datetime import datetime, timezone

import requests
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

from core import audit, db, editor_ctx, get_ctx, get_owned, new_id, notify, now_iso, owner_ctx
from platforms import validate_post

router = APIRouter(prefix="/api")
P = {"_id": 0}

STORAGE_BASE = (os.environ.get("INTEGRATION_PROXY_URL") or "").strip() or "https://integrations.emergentagent.com"
STORAGE_URL = STORAGE_BASE.rstrip("/") + "/objstore/api/v1/storage"
_storage_key = None
MAX_UPLOAD = 50 * 1024 * 1024


def init_storage(force: bool = False):
    global _storage_key
    if _storage_key and not force:
        return _storage_key
    r = requests.post(f"{STORAGE_URL}/init", json={"emergent_key": os.environ["EMERGENT_LLM_KEY"]}, timeout=30)
    r.raise_for_status()
    _storage_key = r.json()["storage_key"]
    return _storage_key


def put_object(path: str, data: bytes, content_type: str) -> dict:
    r = requests.put(f"{STORAGE_URL}/objects/{path}", headers={"X-Storage-Key": init_storage(), "Content-Type": content_type},
                     data=data, timeout=120)
    if r.status_code == 404:
        r = requests.put(f"{STORAGE_URL}/objects/{path}", headers={"X-Storage-Key": init_storage(True), "Content-Type": content_type},
                         data=data, timeout=120)
    r.raise_for_status()
    return r.json()


def get_object(path: str) -> tuple[bytes, str]:
    r = requests.get(f"{STORAGE_URL}/objects/{path}", headers={"X-Storage-Key": init_storage()}, timeout=60)
    r.raise_for_status()
    return r.content, r.headers.get("Content-Type", "application/octet-stream")


class PostIn(BaseModel):
    caption: str = ""
    platform_captions: dict[str, str] = {}
    channel_ids: list[str] = []
    media_ids: list[str] = []
    scheduled_at: str | None = None
    timezone: str = "UTC"
    source: str = "studio"


class PostPatch(BaseModel):
    caption: str | None = None
    platform_captions: dict[str, str] | None = None
    channel_ids: list[str] | None = None
    media_ids: list[str] | None = None
    scheduled_at: str | None = None
    timezone: str | None = None


class ScheduleIn(BaseModel):
    scheduled_at: str
    timezone: str = "UTC"


class ReviewIn(BaseModel):
    comment: str = ""


class ReorderIn(BaseModel):
    ids: list[str]


class VoiceIn(BaseModel):
    name: str = ""
    description: str = ""
    personality: list[str] = []
    tone: str = ""
    audience: str = ""
    vocabulary: list[str] = []
    avoid: list[str] = []
    examples: list[str] = []


class FolderIn(BaseModel):
    name: str


class MediaPatch(BaseModel):
    filename: str | None = None
    folder_id: str | None = None
    tags: list[str] | None = None


def parse_time(value: str) -> str:
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        raise HTTPException(status_code=422, detail="Invalid date")
    if dt.tzinfo is None:
        raise HTTPException(status_code=422, detail="Date must include a timezone offset")
    return dt.astimezone(timezone.utc).isoformat()


async def _channels(ctx: dict, ids: list[str]) -> list[dict]:
    return await db.channels.find({"id": {"$in": ids}, "workspace_id": ctx["workspace_id"], "status": {"$ne": "disconnected"}}, P).to_list(50)


async def _media(ctx: dict, ids: list[str]) -> list[dict]:
    return await db.media.find({"id": {"$in": ids}, "workspace_id": ctx["workspace_id"], "is_deleted": False}, P).to_list(20)


async def _validate(ctx: dict, post: dict, future: bool = True) -> list[str]:
    errs = validate_post(post, await _channels(ctx, post["channel_ids"]), await _media(ctx, post["media_ids"]))
    if future and post.get("scheduled_at") and post["scheduled_at"] < now_iso():
        errs.append("Scheduled time is in the past.")
    return errs


async def approvals_required(ctx: dict) -> bool:
    ws = await db.workspaces.find_one({"id": ctx["workspace_id"]}, {"_id": 0, "approvals_required": 1})
    return bool((ws or {}).get("approvals_required"))


def _pending(ctx: dict, intent: str) -> dict:
    return {
        "status": "pending", "intent": intent, "requested_by": ctx["user_id"], "requested_by_name": ctx["name"],
        "requested_at": now_iso(), "decided_by": "", "decided_by_name": "", "decided_at": None, "comment": "",
    }


def _decided(post: dict, ctx: dict, status: str, comment: str = "") -> dict:
    approval = dict(post.get("approval") or {})
    approval.update({
        "status": status, "decided_by": ctx["user_id"], "decided_by_name": ctx["name"],
        "decided_at": now_iso(), "comment": comment[:500],
    })
    return approval


async def _submit(ctx: dict, post: dict, intent: str, when: str, timezone: str | None = None) -> dict:
    data = {"status": "pending_approval", "scheduled_at": when, "retry_at": None,
            "approval": _pending(ctx, intent), "updated_at": now_iso()}
    if timezone:
        data["timezone"] = timezone
    await db.posts.update_one({"id": post["id"]}, {"$set": data})
    await audit(ctx, "post.submitted", "post", post["id"], {"at": when, "intent": intent})
    await notify(ctx["workspace_id"], "approval", f"{ctx['name']} submitted a post for approval",
                 (post.get("caption") or "")[:160], "/approvals")
    return await get_owned("posts", ctx, post["id"])


@router.get("/posts")
async def list_posts(status: str = "", start: str = "", end: str = "", channel_id: str = "", q: str = "", ctx: dict = Depends(get_ctx)):
    query = {"workspace_id": ctx["workspace_id"]}
    if status:
        query["status"] = {"$in": status.split(",")}
    if start or end:
        query["scheduled_at"] = {**({"$gte": parse_time(start)} if start else {}), **({"$lte": parse_time(end)} if end else {})}
    if channel_id:
        query["channel_ids"] = channel_id
    if q:
        query["caption"] = {"$regex": re.escape(q), "$options": "i"}
    return await db.posts.find(query, P).sort([("scheduled_at", 1), ("updated_at", -1)]).to_list(500)


@router.get("/posts/{post_id}")
async def get_post(post_id: str, ctx: dict = Depends(get_ctx)):
    return await get_owned("posts", ctx, post_id)


@router.post("/posts")
async def create_post(body: PostIn, ctx: dict = Depends(editor_ctx)):
    post = {"id": new_id(), "workspace_id": ctx["workspace_id"], **body.model_dump(), "status": "draft",
            "deliveries": [], "engagement": None, "is_sample": False, "created_by": ctx["user_id"],
            "created_at": now_iso(), "updated_at": now_iso()}
    if post["scheduled_at"]:
        post["scheduled_at"] = parse_time(post["scheduled_at"])
    await db.posts.insert_one(dict(post))
    await audit(ctx, "post.created", "post", post["id"])
    return await get_owned("posts", ctx, post["id"])


@router.patch("/posts/{post_id}")
async def update_post(post_id: str, body: PostPatch, ctx: dict = Depends(editor_ctx)):
    post = await get_owned("posts", ctx, post_id)
    if post["status"] in ("published", "publishing"):
        raise HTTPException(status_code=409, detail="Published posts can't be edited")
    data = {k: v for k, v in body.model_dump().items() if v is not None}
    if "scheduled_at" in data:
        data["scheduled_at"] = parse_time(data["scheduled_at"])
    if post["status"] in ("scheduled", "pending_approval"):
        errs = await _validate(ctx, {**post, **data})
        if errs:
            raise HTTPException(status_code=422, detail={"message": "Post can't stay scheduled", "errors": errs})
    await db.posts.update_one({"id": post_id}, {"$set": {**data, "updated_at": now_iso()}})
    await audit(ctx, "post.updated", "post", post_id)
    return await get_owned("posts", ctx, post_id)


@router.post("/posts/{post_id}/validate")
async def validate(post_id: str, ctx: dict = Depends(get_ctx)):
    return {"errors": await _validate(ctx, await get_owned("posts", ctx, post_id))}


@router.post("/posts/{post_id}/schedule")
async def schedule(post_id: str, body: ScheduleIn, ctx: dict = Depends(editor_ctx)):
    post = await get_owned("posts", ctx, post_id)
    if post["status"] in ("published", "publishing"):
        raise HTTPException(status_code=409, detail="Post is already published")
    when = parse_time(body.scheduled_at)
    errs = await _validate(ctx, {**post, "scheduled_at": when})
    if errs:
        raise HTTPException(status_code=422, detail={"message": "Fix these issues before scheduling", "errors": errs})
    if await approvals_required(ctx) and ctx["role"] != "owner":
        return await _submit(ctx, post, "schedule", when, body.timezone)
    await db.posts.update_one({"id": post_id}, {"$set": {"status": "scheduled", "scheduled_at": when, "timezone": body.timezone,
                                                          "retry_at": None, "updated_at": now_iso()}})
    await audit(ctx, "post.scheduled", "post", post_id, {"at": when})
    return await get_owned("posts", ctx, post_id)


@router.post("/posts/{post_id}/approve")
async def approve(post_id: str, ctx: dict = Depends(owner_ctx)):
    from publisher import process_post
    post = await get_owned("posts", ctx, post_id)
    if post["status"] != "pending_approval":
        raise HTTPException(status_code=409, detail="This post is not waiting for approval")
    approval = _decided(post, ctx, "approved")
    intent = (post.get("approval") or {}).get("intent") or "schedule"
    if intent == "publish":
        updated = await db.posts.update_one(
            {"id": post_id, "workspace_id": ctx["workspace_id"], "status": "pending_approval"},
            {"$set": {"status": "publishing", "scheduled_at": now_iso(), "retry_at": None, "approval": approval, "updated_at": now_iso()}})
        if updated.modified_count != 1:
            raise HTTPException(status_code=409, detail="Post is already being published")
        await process_post(await get_owned("posts", ctx, post_id))
    else:
        await db.posts.update_one({"id": post_id}, {"$set": {"status": "scheduled", "approval": approval, "retry_at": None, "updated_at": now_iso()}})
    await audit(ctx, "post.approved", "post", post_id, {"intent": intent})
    await notify(ctx["workspace_id"], "approval", "A post was approved", (post.get("caption") or "")[:160],
                 "/queue" if intent == "schedule" else "/feed")
    return await get_owned("posts", ctx, post_id)


@router.post("/posts/{post_id}/request-changes")
async def request_changes(post_id: str, body: ReviewIn, ctx: dict = Depends(owner_ctx)):
    comment = body.comment.strip()
    if not comment:
        raise HTTPException(status_code=422, detail="Tell them what to change")
    post = await get_owned("posts", ctx, post_id)
    if post["status"] != "pending_approval":
        raise HTTPException(status_code=409, detail="This post is not waiting for approval")
    await db.posts.update_one({"id": post_id}, {"$set": {
        "status": "draft", "approval": _decided(post, ctx, "changes_requested", comment), "updated_at": now_iso(),
    }})
    await audit(ctx, "post.changes_requested", "post", post_id, {"comment": comment})
    await notify(ctx["workspace_id"], "approval", "Changes requested on a post", comment[:160], f"/studio?post={post_id}")
    return await get_owned("posts", ctx, post_id)


@router.post("/posts/{post_id}/publish")
async def publish_now(post_id: str, ctx: dict = Depends(editor_ctx)):
    from publisher import process_post
    post = await get_owned("posts", ctx, post_id)
    if post["status"] in ("published", "publishing"):
        raise HTTPException(status_code=409, detail="Post is already published")
    errs = await _validate(ctx, post, future=False)
    if errs:
        raise HTTPException(status_code=422, detail={"message": "Fix these issues before publishing", "errors": errs})
    if await approvals_required(ctx) and ctx["role"] != "owner":
        return await _submit(ctx, post, "publish", now_iso())
    claimed = await db.posts.find_one_and_update({"id": post_id, "status": {"$nin": ["published", "publishing"]}},
                                                 {"$set": {"status": "publishing", "scheduled_at": now_iso(), "retry_at": None, "updated_at": now_iso()}},
                                                 projection=P, return_document=True)
    if not claimed:
        raise HTTPException(status_code=409, detail="Post is already being published")
    await process_post(claimed)
    await audit(ctx, "post.published", "post", post_id)
    return await get_owned("posts", ctx, post_id)


@router.post("/posts/{post_id}/unschedule")
async def unschedule(post_id: str, ctx: dict = Depends(editor_ctx)):
    post = await get_owned("posts", ctx, post_id)
    if post["status"] not in ("scheduled", "failed", "pending_approval"):
        raise HTTPException(status_code=409, detail="Only scheduled, pending, or failed posts can move back to drafts")
    extra = {"approval": _decided(post, ctx, "withdrawn")} if post["status"] == "pending_approval" else {}
    await db.posts.update_one({"id": post_id}, {"$set": {"status": "draft", "retry_at": None, "updated_at": now_iso(), **extra}})
    return await get_owned("posts", ctx, post_id)


@router.post("/posts/{post_id}/duplicate")
async def duplicate(post_id: str, ctx: dict = Depends(editor_ctx)):
    post = await get_owned("posts", ctx, post_id)
    copy = {**post, "id": new_id(), "status": "draft", "scheduled_at": None, "deliveries": [], "engagement": None,
            "is_sample": False, "created_by": ctx["user_id"], "created_at": now_iso(), "updated_at": now_iso()}
    copy.pop("approval", None)
    await db.posts.insert_one(dict(copy))
    return await get_owned("posts", ctx, copy["id"])


@router.delete("/posts/{post_id}")
async def delete_post(post_id: str, ctx: dict = Depends(editor_ctx)):
    post = await get_owned("posts", ctx, post_id)
    if post["status"] == "publishing":
        raise HTTPException(status_code=409, detail="Post is publishing right now")
    await db.posts.update_one({"id": post_id}, {"$set": {"status": "archived", "updated_at": now_iso()}})
    await audit(ctx, "post.archived", "post", post_id)
    return {"ok": True}


@router.post("/queue/reorder")
async def reorder(body: ReorderIn, ctx: dict = Depends(editor_ctx)):
    posts = await db.posts.find({"id": {"$in": body.ids}, "workspace_id": ctx["workspace_id"], "status": "scheduled"}, P).to_list(200)
    if len(posts) != len(body.ids):
        raise HTTPException(status_code=422, detail="Queue changed, refresh and try again")
    slots = sorted(p["scheduled_at"] for p in posts)
    for pid, slot in zip(body.ids, slots):
        await db.posts.update_one({"id": pid}, {"$set": {"scheduled_at": slot, "updated_at": now_iso()}})
    await audit(ctx, "queue.reordered", "queue", "", {"count": len(body.ids)})
    return {"ok": True}


@router.get("/voice")
async def get_voice(ctx: dict = Depends(get_ctx)):
    v = await db.brand_voices.find_one({"workspace_id": ctx["workspace_id"]}, P)
    return v or {}


@router.put("/voice")
async def put_voice(body: VoiceIn, ctx: dict = Depends(editor_ctx)):
    data = {**body.model_dump(), "workspace_id": ctx["workspace_id"], "updated_at": now_iso()}
    await db.brand_voices.update_one({"workspace_id": ctx["workspace_id"]}, {"$set": data}, upsert=True)
    await audit(ctx, "voice.updated", "brand_voice")
    return await db.brand_voices.find_one({"workspace_id": ctx["workspace_id"]}, P)


@router.get("/folders")
async def folders(ctx: dict = Depends(get_ctx)):
    items = await db.folders.find({"workspace_id": ctx["workspace_id"], "is_deleted": {"$ne": True}}, P).sort("name", 1).to_list(200)
    counts = {c["_id"]: c["n"] async for c in db.media.aggregate([{"$match": {"workspace_id": ctx["workspace_id"], "is_deleted": False}},
                                                                   {"$group": {"_id": "$folder_id", "n": {"$sum": 1}}}])}
    return [{**f, "count": counts.get(f["id"], 0)} for f in items]


@router.post("/folders")
async def create_folder(body: FolderIn, ctx: dict = Depends(editor_ctx)):
    if not body.name.strip():
        raise HTTPException(status_code=422, detail="Folder name is required")
    f = {"id": new_id(), "workspace_id": ctx["workspace_id"], "name": body.name.strip()[:60], "is_sample": False, "created_at": now_iso()}
    await db.folders.insert_one(dict(f))
    return await get_owned("folders", ctx, f["id"])


@router.delete("/folders/{folder_id}")
async def delete_folder(folder_id: str, ctx: dict = Depends(editor_ctx)):
    await get_owned("folders", ctx, folder_id)
    await db.folders.update_one({"id": folder_id}, {"$set": {"is_deleted": True}})
    await db.media.update_many({"folder_id": folder_id, "workspace_id": ctx["workspace_id"]}, {"$set": {"folder_id": None}})
    return {"ok": True}


@router.get("/media")
async def list_media(kind: str = "", folder_id: str = "", q: str = "", ctx: dict = Depends(get_ctx)):
    query = {"workspace_id": ctx["workspace_id"], "is_deleted": False}
    if kind:
        query["kind"] = kind
    if folder_id:
        query["folder_id"] = folder_id
    if q:
        query["$or"] = [{"filename": {"$regex": re.escape(q), "$options": "i"}}, {"tags": {"$regex": re.escape(q), "$options": "i"}}]
    return await db.media.find(query, P).sort("created_at", -1).to_list(500)


@router.post("/media/upload")
async def upload(file: UploadFile = File(...), folder_id: str = Form(""), ctx: dict = Depends(editor_ctx)):
    ctype = file.content_type or ""
    if not (ctype.startswith("image/") or ctype.startswith("video/")):
        raise HTTPException(status_code=415, detail="Only images and videos can be uploaded")
    data = await file.read()
    if len(data) > MAX_UPLOAD:
        raise HTTPException(status_code=413, detail="File is larger than 50 MB")
    ext = file.filename.rsplit(".", 1)[-1].lower() if "." in file.filename else "bin"
    path = f"{os.environ['APP_NAME']}/{ctx['workspace_id']}/{new_id()}.{ext}"
    try:
        result = await run_in_threadpool(put_object, path, data, ctype)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Storage error: {str(exc)[:160]}")
    m = {"id": new_id(), "workspace_id": ctx["workspace_id"], "kind": "video" if ctype.startswith("video/") else "image",
         "storage_path": result["path"], "external_url": "", "filename": file.filename, "content_type": ctype, "size": len(data),
         "folder_id": folder_id or None, "tags": [], "is_sample": False, "is_deleted": False,
         "uploaded_by": ctx["user_id"], "created_at": now_iso()}
    await db.media.insert_one(dict(m))
    await audit(ctx, "media.uploaded", "media", m["id"])
    return await get_owned("media", ctx, m["id"])


@router.get("/media/{media_id}/file")
async def media_file(media_id: str, ctx: dict = Depends(get_ctx)):
    m = await get_owned("media", ctx, media_id)
    if m.get("is_deleted") or not m.get("storage_path"):
        raise HTTPException(status_code=404, detail="File not found")
    data, ctype = await run_in_threadpool(get_object, m["storage_path"])
    return Response(content=data, media_type=m.get("content_type") or ctype, headers={"Cache-Control": "private, max-age=3600"})


@router.patch("/media/{media_id}")
async def update_media(media_id: str, body: MediaPatch, ctx: dict = Depends(editor_ctx)):
    await get_owned("media", ctx, media_id)
    data = body.model_dump(exclude_unset=True)
    await db.media.update_one({"id": media_id}, {"$set": data})
    return await get_owned("media", ctx, media_id)


@router.delete("/media/{media_id}")
async def delete_media(media_id: str, ctx: dict = Depends(editor_ctx)):
    await get_owned("media", ctx, media_id)
    await db.media.update_one({"id": media_id}, {"$set": {"is_deleted": True}})
    await audit(ctx, "media.deleted", "media", media_id)
    return {"ok": True}
