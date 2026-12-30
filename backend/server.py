import asyncio
import logging
import os
import sys
from contextlib import suppress
from pathlib import Path

from dotenv import load_dotenv

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")
sys.path.insert(0, str(ROOT_DIR))

from fastapi import FastAPI, HTTPException  # noqa: E402
from fastapi.responses import FileResponse, PlainTextResponse  # noqa: E402
from pymongo import ASCENDING, DESCENDING, IndexModel  # noqa: E402
from starlette.middleware.cors import CORSMiddleware  # noqa: E402

import publisher  # noqa: E402
from clerk_auth import clerk_router  # noqa: E402
from core import client, db  # noqa: E402
from routes import accounts, admin, ai_routes, billing, content, muse_agent_routes, onboarding, overview, public, social, viral, workspace  # noqa: E402
from routes import feed  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
logger = logging.getLogger(__name__)


def ix(*fields, unique=False, name=None):
    return IndexModel([(f, ASCENDING) for f in fields], unique=unique, name=name or "_".join(fields))


INDEXES: dict[str, list[IndexModel]] = {
    "feed_reports": [ix("user_id", "kind", "day")],
    "users": [ix("user_id", unique=True), ix("email"), ix("onboarding_completed")],
    "workspaces": [ix("id", unique=True), ix("stripe_subscription_id"), ix("on_trial", "trial_ends_at"), ix("cancel_at")],
    "billing_reminders": [ix("workspace_id", "reminder_key", unique=True)],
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
    "mastodon_apps": [ix("instance", "redirect_uri", unique=True)],
    "viral_posts": [ix("id", unique=True), ix("workspace_id", "posted_at")],
    "payment_transactions": [ix("session_id", unique=True)],
    "demo_hits": [ix("ip", "created_at")],
    "viral_presets": [ix("workspace_id", "user_id", unique=True)],
    "account_groups": [ix("id", unique=True), ix("workspace_id")],
    "account_settings": [ix("workspace_id", "channel_id", unique=True)],
    "agent_actions": [ix("id", unique=True), ix("workspace_id", "user_id", "status")],
    "agent_messages": [ix("workspace_id", "user_id", "thread_key", "created_at")],
    "muse_agent_usage": [ix("workspace_id", "user_id", "created_at")],
    "muse_agent_actions": [ix("id", unique=True), ix("workspace_id", "user_id", "status")],
    "usage_ledger": [ix("id", unique=True), ix("workspace_id", "period", "pool"),
                     # Partial (string-only), NOT sparse: sparse unique indexes
                     # explicit nulls, which broke every second reservation.
                     IndexModel([("idempotency_key", ASCENDING)], unique=True,
                                partialFilterExpression={"idempotency_key": {"$type": "string"}},
                                name="idempotency_key_str")],
    "usage_counters": [ix("workspace_id", "period", "pool")],
}


async def ensure_indexes() -> None:
    # Drop the old sparse-unique idempotency index (indexes explicit nulls).
    with suppress(Exception):
        await db.usage_ledger.drop_index("idempotency_key")
    for collection, models in INDEXES.items():
        for model in models:
            try:
                await db[collection].create_indexes([model])
            except Exception as exc:
                logger.error("ensure_indexes(%s.%s): %s", collection, model.document["name"], exc)


app = FastAPI(title="Postry API")
app.include_router(clerk_router)
for r in (workspace.router, social.router, content.router, ai_routes.router, overview.router, viral.router, billing.router, public.router, accounts.router, admin.router, onboarding.router, muse_agent_routes.router, feed.router):
    app.include_router(r)


@app.get("/api/health")
async def health():
    return {"ok": True}


LEGAL_PAGES = {
    "legal", "privacy", "terms", "impressum",
    "legal.html", "privacy.html", "terms.html", "impressum.html",
}
TIKTOK_SITE_VERIFICATION_FILE = "tiktokusW5kGzypIOXkprNgUmm62CHGVKJCftO.txt"
TIKTOK_SITE_VERIFICATION_BODY = "tiktok-developers-site-verification=usW5kGzypIOXkprNgUmm62CHGVKJCftO"


@app.get(f"/{TIKTOK_SITE_VERIFICATION_FILE}", include_in_schema=False)
async def tiktok_site_verification():
    return PlainTextResponse(TIKTOK_SITE_VERIFICATION_BODY, media_type="text/plain")


def _cors_origins() -> list[str]:
    origins = [item.strip() for item in os.environ.get("CORS_ORIGINS", "*").split(",") if item.strip()]
    hosted = os.environ.get("RENDER_EXTERNAL_URL", "").strip().rstrip("/")
    if hosted and hosted not in origins and "*" not in origins:
        origins.append(hosted)
    return origins or ["*"]


FRONTEND_BUILD = ROOT_DIR.parent / "frontend" / "build"


def _frontend_file(full_path: str) -> Path | None:
    root = FRONTEND_BUILD.resolve()
    candidate = (root / full_path).resolve()
    try:
        candidate.relative_to(root)
    except ValueError:
        return None
    if candidate.is_file():
        return candidate
    return None


def _serve_frontend() -> None:
    """Serve the built marketing site and workspace from the same host as the API."""
    if not (FRONTEND_BUILD / "index.html").is_file():
        return

    @app.get("/", include_in_schema=False)
    async def spa_index():
        return FileResponse(FRONTEND_BUILD / "index.html",
                            headers={"Cache-Control": "no-cache"})

    @app.get("/{full_path:path}", include_in_schema=False)
    async def spa(full_path: str):
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")
        if full_path == TIKTOK_SITE_VERIFICATION_FILE:
            return PlainTextResponse(TIKTOK_SITE_VERIFICATION_BODY, media_type="text/plain")
        if full_path in LEGAL_PAGES:
            legal = FRONTEND_BUILD / "legal.html"
            if legal.is_file():
                return FileResponse(legal)
        found = _frontend_file(full_path)
        if found:
            headers = ({"Cache-Control": "public, max-age=31536000, immutable"}
                       if full_path.startswith("static/") else
                       {"Cache-Control": "no-cache"})
            return FileResponse(found, headers=headers)
        return FileResponse(FRONTEND_BUILD / "index.html",
                            headers={"Cache-Control": "no-cache"})


_serve_frontend()


app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=_cors_origins(),
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def startup():
    app.state.index_task = asyncio.create_task(ensure_indexes())
    from onboarding import ensure_onboarding_schema
    app.state.onboarding_task = asyncio.create_task(ensure_onboarding_schema())
    # Worker separation: set POSTRY_WORKER=0 on web instances and run
    # backend/worker.py as its own service so loops never duplicate.
    if os.environ.get("POSTRY_WORKER", "1") != "0":
        app.state.publisher_task = asyncio.create_task(publisher.loop())
    from routes.billing import ensure_catalog_prices
    app.state.billing_task = asyncio.create_task(ensure_catalog_prices())
    if os.environ.get("POSTRY_WORKER", "1") != "0":
        import account_automations
        app.state.automation_task = asyncio.create_task(account_automations.loop())
    if os.environ.get("POSTRY_WORKER", "1") != "0" and os.environ.get("POSTRY_BILLING_REMINDERS", "1") != "0":
        import billing_reminders
        app.state.billing_reminders_task = asyncio.create_task(billing_reminders.loop(db))


@app.on_event("shutdown")
async def shutdown():
    for t in [getattr(app.state, n, None) for n in ("index_task", "publisher_task", "automation_task", "billing_task", "onboarding_task", "billing_reminders_task")]:
        if t is None:
            continue
        t.cancel()
        with suppress(asyncio.CancelledError):
            await t
    client.close()
