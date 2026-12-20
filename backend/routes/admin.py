"""Protected admin API. Every route requires an allowlisted admin email."""
from fastapi import APIRouter, Depends, HTTPException, Query

from admin import admin_emails, is_admin_email
from clerk_auth import require_user
from core import NO_ID, db, ensure_user
from plans import normalize, plan

router = APIRouter(prefix="/api/admin")


async def require_admin(auth: dict = Depends(require_user)) -> dict:
    """401 if unsigned, 403 if the signed-in email is not on the allowlist."""
    user = await ensure_user(auth["user_id"])
    if not is_admin_email(user.get("email")):
        raise HTTPException(status_code=403, detail="Admin access required")
    return {**user, "is_admin": True}

SECRET_WORKSPACE_FIELDS = ("google_ai_api_key",)
SECRET_CHANNEL_FIELDS = ("credentials", "refresh_token")


def _plan_bucket(ws: dict) -> str:
    if ws.get("on_trial"):
        return "trial"
    key = normalize(ws.get("plan"))
    if key == "starter" and not ws.get("stripe_subscription_id"):
        return "free"
    return key


def _safe_workspace(ws: dict) -> dict:
    out = {k: v for k, v in ws.items() if k not in SECRET_WORKSPACE_FIELDS and k != "_id"}
    out["plan"] = normalize(ws.get("plan"))
    out["plan_name"] = plan(out["plan"])["name"]
    out["has_subscription"] = bool(ws.get("stripe_subscription_id"))
    out["has_customer"] = bool(ws.get("stripe_customer_id"))
    return out


@router.get("/access")
async def admin_access(admin: dict = Depends(require_admin)):
    return {
        "emails": admin_emails(),
        "full_feature_access": True,
        "signed_in_as": admin.get("email"),
        "note": "Admins bypass plan, trial, quota, and feature gates. Stripe webhooks still own paid plan sync.",
    }


@router.get("/overview")
async def admin_overview(admin: dict = Depends(require_admin)):
    users = await db.users.count_documents({})
    workspaces = await db.workspaces.find({}, {"_id": 0, "plan": 1, "on_trial": 1, "stripe_subscription_id": 1, "cancel_at": 1}).to_list(5000)
    buckets = {"free": 0, "trial": 0, "starter": 0, "pro": 0, "team": 0}
    cancelling = 0
    for ws in workspaces:
        buckets[_plan_bucket(ws)] = buckets.get(_plan_bucket(ws), 0) + 1
        if ws.get("cancel_at"):
            cancelling += 1
    channels = await db.channels.count_documents({})
    connected = await db.channels.count_documents({"status": "connected"})
    sample_channels = await db.channels.count_documents({"is_sample": True})
    posts = await db.posts.count_documents({})
    scheduled = await db.posts.count_documents({"status": "scheduled"})
    published = await db.posts.count_documents({"status": "published"})
    failed = await db.posts.count_documents({"status": "failed"})
    drafts = await db.posts.count_documents({"status": "draft"})
    pending = await db.posts.count_documents({"status": "pending"})
    ai_usage = await db.ai_usage.count_documents({})
    payments = await db.payment_transactions.count_documents({})
    paid_payments = await db.payment_transactions.count_documents({"payment_status": "paid"})
    by_platform: dict[str, int] = {}
    async for ch in db.channels.find({}, {"_id": 0, "platform": 1}):
        key = ch.get("platform") or "unknown"
        by_platform[key] = by_platform.get(key, 0) + 1
    recent_posts = await db.posts.find({}, {"_id": 0, "id": 1, "caption": 1, "status": 1, "workspace_id": 1, "updated_at": 1, "scheduled_at": 1}).sort("updated_at", -1).to_list(12)
    recent_audit = await db.audit_events.find({}, {"_id": 0, "id": 1, "actor": 1, "action": 1, "workspace_id": 1, "created_at": 1}).sort("created_at", -1).to_list(12)
    recent_payments = await db.payment_transactions.find(
        {},
        {"_id": 0, "session_id": 1, "workspace_id": 1, "lookup_key": 1, "amount": 1, "status": 1, "payment_status": 1, "created_at": 1},
    ).sort("created_at", -1).to_list(12)
    trial_workspaces = [
        {"id": ws.get("id"), "name": ws.get("name"), "plan": normalize(ws.get("plan")), "trial_ends_at": ws.get("trial_ends_at")}
        async for ws in db.workspaces.find({"on_trial": True}, {"_id": 0, "id": 1, "name": 1, "plan": 1, "trial_ends_at": 1})
    ]
    return {
        "users": users,
        "workspaces": len(workspaces),
        "plans": buckets,
        "cancelling": cancelling,
        "channels": channels,
        "channels_connected": connected,
        "sample_channels": sample_channels,
        "channels_by_platform": by_platform,
        "posts": posts,
        "posts_scheduled": scheduled,
        "posts_published": published,
        "posts_failed": failed,
        "posts_drafts": drafts,
        "posts_pending": pending,
        "ai_usage": ai_usage,
        "payments": payments,
        "payments_paid": paid_payments,
        "trial_workspaces": trial_workspaces,
        "recent_posts": recent_posts,
        "recent_audit": recent_audit,
        "recent_payments": recent_payments,
        "signed_in_as": admin.get("email"),
    }


@router.get("/directory")
async def admin_directory(q: str = Query(""), admin: dict = Depends(require_admin)):
    needle = (q or "").strip().lower()
    users = await db.users.find({}, NO_ID).sort("created_at", -1).to_list(2000)
    workspaces = await db.workspaces.find({}, NO_ID).to_list(2000)
    memberships = await db.memberships.find({}, NO_ID).to_list(8000)
    channels = await db.channels.find({}, {"_id": 0, "id": 1, "workspace_id": 1, "platform": 1, "status": 1, "is_sample": 1, "display_name": 1}).to_list(8000)
    posts = await db.posts.find({}, {"_id": 0, "workspace_id": 1, "status": 1, "updated_at": 1}).to_list(20000)

    ws_by_id = {w["id"]: w for w in workspaces if w.get("id")}
    members_by_user: dict[str, list] = {}
    members_by_ws: dict[str, list] = {}
    for m in memberships:
        members_by_user.setdefault(m.get("user_id"), []).append(m)
        members_by_ws.setdefault(m.get("workspace_id"), []).append(m)
    channels_by_ws: dict[str, list] = {}
    for ch in channels:
        channels_by_ws.setdefault(ch.get("workspace_id"), []).append(ch)
    posts_by_ws: dict[str, list] = {}
    for post in posts:
        posts_by_ws.setdefault(post.get("workspace_id"), []).append(post)

    user_rows = []
    for user in users:
        email = user.get("email") or ""
        name = user.get("name") or ""
        owned = []
        for membership in members_by_user.get(user.get("user_id"), []):
            ws = ws_by_id.get(membership.get("workspace_id"))
            if not ws:
                continue
            owned.append({
                "id": ws["id"],
                "name": ws.get("name"),
                "role": membership.get("role"),
                "plan": normalize(ws.get("plan")),
                "on_trial": bool(ws.get("on_trial")),
            })
        hay = " ".join([email, name, user.get("user_id") or "", " ".join(w.get("name") or "" for w in owned)]).lower()
        if needle and needle not in hay:
            continue
        user_rows.append({
            "user_id": user.get("user_id"),
            "email": email,
            "name": name,
            "is_admin": is_admin_email(email),
            "created_at": user.get("created_at"),
            "workspaces": owned,
            "workspace_count": len(owned),
        })

    users_by_id = {u.get("user_id"): u for u in users}
    workspace_rows = []
    for ws in workspaces:
        owner = users_by_id.get(ws.get("owner_id")) or {}
        member_list = members_by_ws.get(ws.get("id"), [])
        chans = channels_by_ws.get(ws.get("id"), [])
        live_chans = chans
        ws_posts = posts_by_ws.get(ws.get("id"), [])
        last_activity = max((p.get("updated_at") or "" for p in ws_posts), default="") or ws.get("created_at")
        hay = " ".join([
            ws.get("name") or "",
            ws.get("id") or "",
            owner.get("email") or "",
            owner.get("name") or "",
            normalize(ws.get("plan")),
        ]).lower()
        if needle and needle not in hay:
            continue
        workspace_rows.append({
            **_safe_workspace(ws),
            "owner_email": owner.get("email") or "",
            "owner_name": owner.get("name") or "",
            "owner_is_admin": is_admin_email(owner.get("email")),
            "member_count": len(member_list),
            "channel_count": len(live_chans),
            "channels": [{"platform": c.get("platform"), "status": c.get("status"), "display_name": c.get("display_name")} for c in live_chans],
            "post_count": len(ws_posts),
            "last_activity": last_activity,
            "subscription_status": (
                "trial" if ws.get("on_trial")
                else "cancelling" if ws.get("cancel_at")
                else "paid" if ws.get("stripe_subscription_id")
                else "none"
            ),
        })

    return {
        "query": q,
        "users": user_rows,
        "workspaces": workspace_rows,
        "signed_in_as": admin.get("email"),
    }


@router.get("/workspaces/{workspace_id}")
async def admin_workspace(workspace_id: str, admin: dict = Depends(require_admin)):
    ws = await db.workspaces.find_one({"id": workspace_id}, NO_ID)
    if not ws:
        raise HTTPException(status_code=404, detail="Workspace not found")
    members = await db.memberships.find({"workspace_id": workspace_id}, NO_ID).to_list(200)
    users = {u["user_id"]: u async for u in db.users.find({"user_id": {"$in": [m["user_id"] for m in members]}}, NO_ID)}
    channels = await db.channels.find({"workspace_id": workspace_id}, {"_id": 0, **{f: 0 for f in SECRET_CHANNEL_FIELDS}}).to_list(200)
    posts = await db.posts.find({"workspace_id": workspace_id}, {"_id": 0, "id": 1, "caption": 1, "status": 1, "updated_at": 1, "scheduled_at": 1}).sort("updated_at", -1).to_list(20)
    payments = await db.payment_transactions.find(
        {"workspace_id": workspace_id},
        {"_id": 0, "session_id": 1, "lookup_key": 1, "amount": 1, "status": 1, "payment_status": 1, "created_at": 1},
    ).sort("created_at", -1).to_list(20)
    return {
        "workspace": _safe_workspace(ws),
        "members": [{
            "user_id": m["user_id"],
            "role": m.get("role"),
            "email": (users.get(m["user_id"]) or {}).get("email", ""),
            "name": (users.get(m["user_id"]) or {}).get("name", ""),
            "is_admin": is_admin_email((users.get(m["user_id"]) or {}).get("email")),
        } for m in members],
        "channels": [{k: v for k, v in ch.items() if k not in SECRET_CHANNEL_FIELDS} for ch in channels],
        "recent_posts": posts,
        "payments": payments,
        "signed_in_as": admin.get("email"),
    }
