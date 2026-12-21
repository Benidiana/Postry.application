import os
import uuid
from datetime import datetime, timezone

import requests
from cryptography.fernet import Fernet
from fastapi import Depends, HTTPException, Request
from motor.motor_asyncio import AsyncIOMotorClient
from starlette.concurrency import run_in_threadpool

from admin import is_admin_email
from clerk_auth import dev_auth_enabled, require_user


def _connect():
    url = os.environ.get("MONGO_URL", "")
    name = os.environ.get("DB_NAME", "postry")
    if url:
        return AsyncIOMotorClient(url), name
    if dev_auth_enabled():
        from mongomock_motor import AsyncMongoMockClient
        return AsyncMongoMockClient(), name
    raise RuntimeError("MONGO_URL is required. On Render, set it to a MongoDB Atlas connection string.")


client, _db_name = _connect()
db = client[_db_name]
NO_ID = {"_id": 0}
ROLES = ["owner", "editor", "viewer"]


def new_id() -> str:
    return str(uuid.uuid4())


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _fernet() -> Fernet:
    key = os.environ.get("TOKEN_ENCRYPTION_KEY", "")
    if not key:
        if not dev_auth_enabled():
            raise RuntimeError("TOKEN_ENCRYPTION_KEY is required. Generate one with: python -c \"from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())\"")
        key = Fernet.generate_key().decode()
        os.environ["TOKEN_ENCRYPTION_KEY"] = key
    return Fernet(key.encode())


def encrypt(value: str) -> str:
    return _fernet().encrypt(value.encode()).decode()


def decrypt(value: str) -> str:
    return _fernet().decrypt(value.encode()).decode()


def _clerk_profile(user_id: str) -> dict:
    r = requests.get(f"https://api.clerk.com/v1/users/{user_id}", timeout=10,
                     headers={"Authorization": f"Bearer {os.environ['CLERK_SECRET_KEY']}", "User-Agent": "postry"})
    r.raise_for_status()
    u = r.json()
    emails = [e for e in u.get("email_addresses", []) if (e.get("verification") or {}).get("status") == "verified"]
    email = (emails[0]["email_address"] if emails else (u.get("email_addresses") or [{}])[0].get("email_address", "")).lower()
    name = " ".join(x for x in [u.get("first_name"), u.get("last_name")] if x) or email.split("@")[0]
    return {"email": email, "name": name, "image_url": u.get("image_url", "")}


LOCAL_PROFILE = {"email": "local@postry.dev", "name": "Alex Rivera", "image_url": ""}


async def ensure_user(user_id: str) -> dict:
    user = await db.users.find_one({"user_id": user_id}, NO_ID)
    if user:
        return user
    profile = dict(LOCAL_PROFILE) if user_id == "dev_local" else await run_in_threadpool(_clerk_profile, user_id)
    user = {"user_id": user_id, **profile, "created_at": now_iso(), "onboarding_completed": False}
    await db.users.update_one({"user_id": user_id}, {"$setOnInsert": user}, upsert=True)
    if profile["email"]:
        async for inv in db.invites.find({"email": profile["email"], "status": "pending"}, NO_ID):
            await db.memberships.update_one(
                {"workspace_id": inv["workspace_id"], "user_id": user_id},
                {"$setOnInsert": {"workspace_id": inv["workspace_id"], "user_id": user_id, "role": inv["role"], "created_at": now_iso()}},
                upsert=True)
            await db.invites.update_one({"id": inv["id"]}, {"$set": {"status": "accepted"}})
    return user


async def create_workspace(user: dict, name: str, with_sample: bool) -> dict:
    from seed import seed_workspace
    ws = {"id": new_id(), "name": name, "timezone": "UTC", "owner_id": user["user_id"], "created_at": now_iso()}
    await db.workspaces.insert_one(dict(ws))
    await db.memberships.insert_one({"workspace_id": ws["id"], "user_id": user["user_id"], "role": "owner", "created_at": now_iso()})
    await db.brand_voices.insert_one({"workspace_id": ws["id"], "name": name, "description": "", "personality": [], "tone": "",
                                      "audience": "", "vocabulary": [], "avoid": [], "examples": [], "updated_at": now_iso()})
    if with_sample:
        await seed_workspace(ws["id"])
    return ws


async def get_ctx(request: Request, auth: dict = Depends(require_user)) -> dict:
    user = await ensure_user(auth["user_id"])
    ws_id = request.headers.get("x-workspace-id", "")
    membership = None
    if ws_id:
        membership = await db.memberships.find_one({"workspace_id": ws_id, "user_id": user["user_id"]}, NO_ID)
    if membership is None:
        membership = await db.memberships.find_one({"user_id": user["user_id"]}, NO_ID, sort=[("created_at", 1)])
    if membership is None:
        ws = await create_workspace(user, f"{user['name'].split(' ')[0]}'s Studio", with_sample=True)
        membership = {"workspace_id": ws["id"], "role": "owner"}
    role = membership["role"]
    # Local preview can act as editor or viewer without a second account.
    # Ignored for any real Clerk user.
    if dev_auth_enabled() and user["user_id"] == "dev_local":
        override = (request.headers.get("x-dev-role") or "").lower()
        if override in ROLES:
            role = override
    return {"user_id": user["user_id"], "email": user["email"], "name": user["name"],
            "workspace_id": membership["workspace_id"], "role": role, "dev": dev_auth_enabled(),
            "is_admin": is_admin_email(user.get("email"))}


async def editor_ctx(ctx: dict = Depends(get_ctx)) -> dict:
    if ctx["role"] == "viewer":
        raise HTTPException(status_code=403, detail="Viewers have read-only access to this workspace")
    return ctx


async def owner_ctx(ctx: dict = Depends(get_ctx)) -> dict:
    if ctx["role"] != "owner":
        raise HTTPException(status_code=403, detail="Only the workspace owner can do this")
    return ctx


async def audit(ctx: dict, action: str, target_type: str, target_id: str = "", meta: dict | None = None):
    await db.audit_events.insert_one({"id": new_id(), "workspace_id": ctx["workspace_id"], "user_id": ctx["user_id"],
                                      "actor": ctx["name"], "action": action, "target_type": target_type,
                                      "target_id": target_id, "meta": meta or {}, "created_at": now_iso()})


async def notify(workspace_id: str, kind: str, title: str, body: str = "", link: str = ""):
    await db.notifications.insert_one({"id": new_id(), "workspace_id": workspace_id, "kind": kind, "title": title,
                                       "body": body, "link": link, "read": False, "created_at": now_iso()})


async def get_owned(collection: str, ctx: dict, item_id: str) -> dict:
    doc = await db[collection].find_one({"id": item_id, "workspace_id": ctx["workspace_id"]}, NO_ID)
    if not doc:
        raise HTTPException(status_code=404, detail="Not found")
    return doc
