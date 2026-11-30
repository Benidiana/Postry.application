import asyncio
import logging
import sys
from contextlib import suppress
from pathlib import Path

from dotenv import load_dotenv

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")
sys.path.insert(0, str(ROOT_DIR))

from fastapi import FastAPI  # noqa: E402
from pymongo import ASCENDING, DESCENDING, IndexModel  # noqa: E402
from starlette.middleware.cors import CORSMiddleware  # noqa: E402

import publisher  # noqa: E402
from clerk_auth import clerk_router  # noqa: E402
from core import client, db  # noqa: E402
from routes import ai_routes, billing, content, overview, public, social, viral, workspace  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
logger = logging.getLogger(__name__)


def ix(*fields, unique=False, name=None):
    return IndexModel([(f, ASCENDING) for f in fields], unique=unique, name=name or "_".join(fields))


INDEXES: dict[str, list[IndexModel]] = {
    "users": [ix("user_id", unique=True), ix("email")],
    "workspaces": [ix("id", unique=True)],
    "memberships": [ix("workspace_id", "user_id", unique=True), ix("user_id")],
    "invites": [ix("email", "status"), ix("workspace_id")],
    "channels": [ix("id", unique=True), ix("workspace_id")],
    "conversations": [ix("id", unique=True), IndexModel([("workspace_id", ASCENDING), ("last_at", DESCENDING)], name="ws_last")],
    "messages": [ix("conversation_id", "created_at")],
    "comments": [ix("id", unique=True), ix("workspace_id", "status")],
    "posts": [ix("id", unique=True), ix("workspace_id", "status"), ix("status", "scheduled_at")],
    "media": [ix("id", unique=True), ix("workspace_id", "is_deleted")],
    "folders": [ix("id", unique=True), ix("workspace_id")],
    "brand_voices": [ix("workspace_id", unique=True)],
    "notifications": [IndexModel([("workspace_id", ASCENDING), ("created_at", DESCENDING)], name="ws_created")],
    "audit_events": [IndexModel([("workspace_id", ASCENDING), ("created_at", DESCENDING)], name="ws_created")],
    "ai_usage": [ix("workspace_id", "created_at")],
    "ai_messages": [ix("workspace_id", "user_id", "created_at")],
    "oauth_states": [ix("state", unique=True)],
    "viral_posts": [ix("id", unique=True), ix("workspace_id", "posted_at")],
    "payment_transactions": [ix("session_id", unique=True)],
    "demo_hits": [ix("ip", "created_at")],
    "viral_presets": [ix("workspace_id", "user_id", unique=True)],
}


async def ensure_indexes() -> None:
    for collection, models in INDEXES.items():
        for model in models:
            try:
                await db[collection].create_indexes([model])
            except Exception as exc:
                logger.error("ensure_indexes(%s.%s): %s", collection, model.document["name"], exc)


app = FastAPI(title="Postry API")
app.include_router(clerk_router)
for r in (workspace.router, social.router, content.router, ai_routes.router, overview.router, viral.router, billing.router, public.router):
    app.include_router(r)


@app.get("/api/health")
async def health():
    return {"ok": True}


app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=__import__("os").environ.get("CORS_ORIGINS", "*").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def startup():
    app.state.index_task = asyncio.create_task(ensure_indexes())
    app.state.publisher_task = asyncio.create_task(publisher.loop())


@app.on_event("shutdown")
async def shutdown():
    for t in (app.state.index_task, app.state.publisher_task):
        t.cancel()
        with suppress(asyncio.CancelledError):
            await t
    client.close()
