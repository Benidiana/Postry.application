from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, EmailStr

from admin import bypasses_plan_gates, is_admin_email
from core import NO_ID, ROLES, audit, create_workspace, db, encrypt, ensure_user, get_ctx, new_id, now_iso, owner_ctx
from onboarding import onboarding_flags
from clerk_auth import require_user
from seed import remove_sample, seed_workspace

router = APIRouter(prefix="/api")


class WorkspaceIn(BaseModel):
    name: str
    with_sample: bool = False


class WorkspacePatch(BaseModel):
    name: str | None = None
    timezone: str | None = None
    approvals_required: bool | None = None


class GoogleAiKeyIn(BaseModel):
    api_key: str = ""


class InviteIn(BaseModel):
    email: EmailStr
    role: str = "editor"


class RoleIn(BaseModel):
    role: str


@router.get("/me")
async def me(ctx: dict = Depends(get_ctx)):
    ws = await db.workspaces.find_one({"id": ctx["workspace_id"]}, {"_id": 0, "approvals_required": 1, "stripe_subscription_id": 1})
    admin = bypasses_plan_gates(ctx)
    flags = await onboarding_flags(
        ctx["user_id"],
        admin=admin,
        needs_checkout=(not admin) and not bool((ws or {}).get("stripe_subscription_id")),
    )
    return {**ctx, "approvals_required": bool((ws or {}).get("approvals_required")), **flags}


@router.get("/workspaces")
async def my_workspaces(auth: dict = Depends(require_user)):
    await ensure_user(auth["user_id"])
    ms = await db.memberships.find({"user_id": auth["user_id"]}, {"_id": 0}).to_list(100)
    wss = {w["id"]: w async for w in db.workspaces.find({"id": {"$in": [m["workspace_id"] for m in ms]}}, {"_id": 0})}
    return [{**wss[m["workspace_id"]], "role": m["role"]} for m in ms if m["workspace_id"] in wss]


@router.post("/workspaces")
async def new_workspace(body: WorkspaceIn, auth: dict = Depends(require_user)):
    user = await ensure_user(auth["user_id"])
    if not body.name.strip():
        raise HTTPException(status_code=422, detail="Name is required")
    from routes.billing import owned_workspace_count, plan_of
    from plans import plan as plan_def
    if not is_admin_email(user.get("email")):
        owned = [m async for m in db.memberships.find({"user_id": user["user_id"], "role": "owner"}, {"_id": 0, "workspace_id": 1})]
        limits = [plan_def(await plan_of(m["workspace_id"]))["workspaces"] for m in owned]
        max_ws = None if any(l is None for l in limits) else max(limits or [1])
        if max_ws is not None:
            taken = await owned_workspace_count(user["user_id"])
            if taken >= max_ws:
                raise HTTPException(
                    status_code=402,
                    detail=f"Your plan includes {max_ws} workspace{'s' if max_ws > 1 else ''}. Upgrade to add another brand.",
                )
    ws = await create_workspace(user, body.name.strip()[:80], body.with_sample)
    return {**ws, "role": "owner"}


@router.get("/workspace")
async def workspace(ctx: dict = Depends(get_ctx)):
    ws = await db.workspaces.find_one({"id": ctx["workspace_id"]}, {"_id": 0}) or {}
    google_ai_connected = bool(ws.pop("google_ai_api_key", None))
    ms = await db.memberships.find({"workspace_id": ctx["workspace_id"]}, {"_id": 0}).to_list(200)
    users = {u["user_id"]: u async for u in db.users.find({"user_id": {"$in": [m["user_id"] for m in ms]}}, {"_id": 0})}
    members = [{"user_id": m["user_id"], "role": m["role"], "name": users.get(m["user_id"], {}).get("name", ""),
                "email": users.get(m["user_id"], {}).get("email", "")} for m in ms]
    invites = await db.invites.find({"workspace_id": ctx["workspace_id"], "status": "pending"}, {"_id": 0}).to_list(100)
    has_sample = await db.channels.count_documents({"workspace_id": ctx["workspace_id"], "is_sample": True}) > 0
    return {**ws, "role": ctx["role"], "members": members, "invites": invites, "has_sample": has_sample, "roles": ROLES,
            "google_ai_connected": google_ai_connected}


@router.patch("/workspace")
async def update_workspace(body: WorkspacePatch, ctx: dict = Depends(owner_ctx)):
    data = {k: v for k, v in body.model_dump().items() if v}
    if body.approvals_required is not None:
        data["approvals_required"] = body.approvals_required
    if data:
        await db.workspaces.update_one({"id": ctx["workspace_id"]}, {"$set": data})
        await audit(ctx, "workspace.updated", "workspace", ctx["workspace_id"], data)
    return await workspace(ctx)


@router.put("/workspace/google-ai-key")
async def set_google_ai_key(body: GoogleAiKeyIn, ctx: dict = Depends(owner_ctx)):
    from admin import bypasses_plan_gates
    from routes.billing import plan_of
    from plans import plan as plan_def
    p = plan_def(await plan_of(ctx["workspace_id"]))
    if not bypasses_plan_gates(ctx) and not p.get("byo_ai"):
        raise HTTPException(status_code=402, detail="Connecting your own Google AI key needs Creator or Studio.")
    key = (body.api_key or "").strip()
    if not key:
        await db.workspaces.update_one({"id": ctx["workspace_id"]}, {"$unset": {"google_ai_api_key": ""}})
        await audit(ctx, "ai.byo_key_removed", "workspace", ctx["workspace_id"])
        return {"ok": True, "google_ai_connected": False}
    if len(key) < 20:
        raise HTTPException(status_code=422, detail="That doesn’t look like a Google AI API key")
    try:
        stored = encrypt(key)
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Server encryption key is misconfigured. Check TOKEN_ENCRYPTION_KEY on Render.") from exc
    await db.workspaces.update_one({"id": ctx["workspace_id"]}, {"$set": {"google_ai_api_key": stored}})
    await audit(ctx, "ai.byo_key_saved", "workspace", ctx["workspace_id"])
    return {"ok": True, "google_ai_connected": True}


@router.post("/workspace/invites")
async def invite(body: InviteIn, ctx: dict = Depends(owner_ctx)):
    if body.role not in ROLES[1:]:
        raise HTTPException(status_code=422, detail="Role must be editor or viewer")
    from admin import bypasses_plan_gates
    from routes.billing import plan_of, seat_usage
    from plans import plan as plan_def
    seats = plan_def(await plan_of(ctx["workspace_id"]))["seats"]
    taken = await seat_usage(ctx["workspace_id"])
    if not bypasses_plan_gates(ctx) and seats is not None and taken >= seats:
        raise HTTPException(status_code=402, detail=f"Your plan includes {seats} seat{'s' if seats > 1 else ''}. Upgrade to invite more people.")
    email = body.email.lower()
    user = await db.users.find_one({"email": email}, {"_id": 0})
    if user:
        await db.memberships.update_one({"workspace_id": ctx["workspace_id"], "user_id": user["user_id"]},
                                        {"$setOnInsert": {"workspace_id": ctx["workspace_id"], "user_id": user["user_id"],
                                                          "role": body.role, "created_at": now_iso()}}, upsert=True)
        await audit(ctx, "member.added", "member", user["user_id"], {"role": body.role})
        return {"status": "added"}
    inv = {"id": new_id(), "workspace_id": ctx["workspace_id"], "email": email, "role": body.role, "status": "pending", "created_at": now_iso()}
    await db.invites.update_one({"workspace_id": ctx["workspace_id"], "email": email, "status": "pending"}, {"$setOnInsert": inv}, upsert=True)
    await audit(ctx, "member.invited", "invite", inv["id"], {"email": email})
    return {"status": "invited"}


@router.delete("/workspace/invites/{invite_id}")
async def cancel_invite(invite_id: str, ctx: dict = Depends(owner_ctx)):
    await db.invites.update_one({"id": invite_id, "workspace_id": ctx["workspace_id"]}, {"$set": {"status": "cancelled"}})
    return {"ok": True}


@router.patch("/workspace/members/{user_id}")
async def set_role(user_id: str, body: RoleIn, ctx: dict = Depends(owner_ctx)):
    if body.role not in ROLES:
        raise HTTPException(status_code=422, detail="Unknown role")
    target = await db.memberships.find_one({"workspace_id": ctx["workspace_id"], "user_id": user_id})
    if not target:
        raise HTTPException(status_code=404, detail="Not found")
    if target["role"] == "owner" and body.role != "owner" and await db.memberships.count_documents({"workspace_id": ctx["workspace_id"], "role": "owner"}) <= 1:
        raise HTTPException(status_code=409, detail="A workspace needs at least one owner")
    await db.memberships.update_one({"workspace_id": ctx["workspace_id"], "user_id": user_id}, {"$set": {"role": body.role}})
    await audit(ctx, "member.role_changed", "member", user_id, {"role": body.role})
    return {"user_id": user_id, "role": body.role}


@router.delete("/workspace/members/{user_id}")
async def remove_member(user_id: str, ctx: dict = Depends(owner_ctx)):
    if user_id == ctx["user_id"]:
        raise HTTPException(status_code=409, detail="You can't remove yourself")
    await db.memberships.delete_one({"workspace_id": ctx["workspace_id"], "user_id": user_id})
    await audit(ctx, "member.removed", "member", user_id)
    return {"ok": True}


@router.post("/workspace/sample")
async def load_sample(ctx: dict = Depends(owner_ctx)):
    if await db.channels.count_documents({"workspace_id": ctx["workspace_id"], "is_sample": True}):
        raise HTTPException(status_code=409, detail="Sample data is already loaded")
    await seed_workspace(ctx["workspace_id"])
    await audit(ctx, "sample.loaded", "workspace", ctx["workspace_id"])
    return {"ok": True}


@router.delete("/workspace/sample")
async def clear_sample(ctx: dict = Depends(owner_ctx)):
    await remove_sample(ctx["workspace_id"])
    await audit(ctx, "sample.removed", "workspace", ctx["workspace_id"])
    return {"ok": True}


@router.get("/audit")
async def audit_log(ctx: dict = Depends(owner_ctx)):
    return await db.audit_events.find({"workspace_id": ctx["workspace_id"]}, {"_id": 0}).sort("created_at", -1).to_list(100)
