from fastapi import APIRouter, Depends

from core import db, get_ctx, now_iso

router = APIRouter(prefix="/api")
P = {"_id": 0}


@router.get("/overview")
async def overview(ctx: dict = Depends(get_ctx)):
    ws = ctx["workspace_id"]
    channels = await db.channels.find({"workspace_id": ws, "status": {"$ne": "disconnected"}}, {"_id": 0, "credentials": 0, "refresh_token": 0}).to_list(100)
    upcoming = await db.posts.find({"workspace_id": ws, "status": "scheduled", "scheduled_at": {"$gte": now_iso()}}, P).sort("scheduled_at", 1).to_list(6)
    recent = await db.posts.find({"workspace_id": ws, "status": "published"}, P).sort("scheduled_at", -1).to_list(4)
    failed = await db.posts.find({"workspace_id": ws, "status": "failed"}, P).sort("updated_at", -1).to_list(5)
    unread = await db.conversations.find({"workspace_id": ws, "unread": True}, P).sort("last_at", -1).to_list(5)
    new_comments = await db.comments.count_documents({"workspace_id": ws, "status": "new"})
    drafts = await db.posts.count_documents({"workspace_id": ws, "status": "draft"})
    notes = await db.notifications.find({"workspace_id": ws}, P).sort("created_at", -1).to_list(5)
    engaged = await db.posts.find({"workspace_id": ws, "status": "published", "engagement": {"$ne": None}}, {"_id": 0, "engagement": 1}).to_list(500)
    totals = {k: sum((p["engagement"] or {}).get(k, 0) for p in engaged) for k in ("likes", "comments", "shares")}
    issues = [{"type": "post", "id": p["id"], "title": "Post failed to publish",
               "detail": next((d.get("error") for d in p.get("deliveries", []) if d.get("error")), "")} for p in failed]
    issues += [{"type": "channel", "id": c["id"], "title": f"{c['display_name']} needs attention", "detail": c["status"].replace("_", " ")}
               for c in channels if c["status"] in ("needs_reconnect", "paused")]
    return {"channels": channels, "upcoming": upcoming, "recent": recent, "issues": issues, "unread": unread,
            "counts": {"unread": await db.conversations.count_documents({"workspace_id": ws, "unread": True}),
                       "new_comments": new_comments, "drafts": drafts,
                       "scheduled": await db.posts.count_documents({"workspace_id": ws, "status": "scheduled"}),
                       "pending": await db.posts.count_documents({"workspace_id": ws, "status": "pending_approval"})},
            "engagement": totals if engaged else None, "notifications": notes}


@router.get("/notifications")
async def notifications(ctx: dict = Depends(get_ctx)):
    items = await db.notifications.find({"workspace_id": ctx["workspace_id"]}, P).sort("created_at", -1).to_list(50)
    return {"items": items, "unread": sum(1 for n in items if not n["read"])}


@router.post("/notifications/read-all")
async def read_all(ctx: dict = Depends(get_ctx)):
    await db.notifications.update_many({"workspace_id": ctx["workspace_id"]}, {"$set": {"read": True}})
    return {"ok": True}


@router.post("/notifications/{note_id}/read")
async def read_one(note_id: str, ctx: dict = Depends(get_ctx)):
    await db.notifications.update_one({"id": note_id, "workspace_id": ctx["workspace_id"]}, {"$set": {"read": True}})
    return {"ok": True}
