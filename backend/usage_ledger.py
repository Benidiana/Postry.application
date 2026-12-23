"""One entitlement/usage ledger for Gemini, Grok and Muse.

Every AI action reserves credits atomically BEFORE the provider call and
settles (or releases on failure) afterwards. Counters live in
``usage_counters`` (one doc per workspace/period/pool, incremented with a
conditional find_one_and_update so concurrent requests cannot all pass a
check-then-record quota); every reservation is also a row in
``usage_ledger`` with provider, model, action, credits, cost and an
idempotency key.

Pools: ``ai_credits`` (weighted), ``assist_turns`` (Grok account assistant
+ Muse agent share ONE pool), ``images``. BYO-key usage is recorded in
``*_byo`` pools: visible for support, never debited against hosted limits,
and only honoured when the plan allows BYO (enforced by callers via
``byo_allowed``).
"""
import uuid
from datetime import datetime, timezone

from fastapi import HTTPException
from pymongo import ReturnDocument

from core import db, now_iso
from plans import normalize, plan

# Weighted credits: a hashtag is not a research run is not an image.
WEIGHTS = {
    "hashtags": 1, "summary": 1, "reply_suggestions": 2, "variants": 3,
    "write": 3, "repurpose": 3, "voice.analyze": 5, "weekly": 10,
    "assistant": 5, "assistant.image": 25, "image": 25,
    "automation.weekly_drafts": 3, "automation.fresh_version": 3,
    "automation.mention_replies": 2, "assist.turn": 5, "agent.task": 5,
}
DEFAULT_WEIGHT = 3


def weight(action: str) -> int:
    a = (action or "").lower()
    if a in WEIGHTS:
        return WEIGHTS[a]
    for prefix, w in WEIGHTS.items():
        if a.startswith(prefix):
            return w
    return DEFAULT_WEIGHT


def period(on_trial: bool = False) -> str:
    """Monthly period; trial usage is its own pool so it never eats the
    paid month, and conversion starts clean."""
    base = datetime.now(timezone.utc).strftime("%Y-%m")
    return f"{base}:trial" if on_trial else base


def effective_limits(plan_key: str | None, on_trial: bool = False) -> dict:
    """Customer limits for a plan, with trial sub-limits applied."""
    p = plan(normalize(plan_key))
    if on_trial and p.get("trial_limits"):
        t = p["trial_limits"]
        return {"ai_credits": t["ai_credits"], "images": t["images"],
                "assist_turns": t["assist_turns"], "on_trial": True}
    return {"ai_credits": p.get("ai_limit"), "images": p.get("image_limit"),
            "assist_turns": p.get("assist_turns"), "on_trial": False}


async def workspace_state(workspace_id: str) -> dict:
    ws = await db.workspaces.find_one(
        {"id": workspace_id},
        {"_id": 0, "plan": 1, "on_trial": 1, "google_ai_api_key": 1}) or {}
    key = normalize(ws.get("plan"))
    p = plan(key)
    byo_connected = bool(ws.get("google_ai_api_key"))
    return {"plan_key": key, "plan": p, "on_trial": bool(ws.get("on_trial")),
            "byo_connected": byo_connected,
            # BYO bypass only when the CURRENT plan includes it (downgrade-safe).
            "byo_allowed": byo_connected and bool(p.get("byo_ai")),
            "limits": effective_limits(key, bool(ws.get("on_trial")))}


def _counter_id(workspace_id: str, pool: str, per: str) -> str:
    return f"{workspace_id}:{per}:{pool}"


async def used(workspace_id: str, pool: str, on_trial: bool = False) -> int:
    doc = await db.usage_counters.find_one(
        {"_id": _counter_id(workspace_id, pool, period(on_trial))}, {"used": 1})
    return int((doc or {}).get("used") or 0)


async def reserve(workspace_id: str, pool: str, amount: int, limit,
                  *, provider: str, action: str, user_id: str | None = None,
                  account_id: str | None = None, model: str | None = None,
                  on_trial: bool = False, byo: bool = False,
                  idempotency_key: str | None = None) -> str:
    """Atomically reserve ``amount`` from ``pool``; 402 if it would exceed
    ``limit`` (None = record-only, e.g. BYO/admin). Returns ledger entry id."""
    amount = max(1, int(amount))
    per = period(on_trial)
    if idempotency_key:
        existing = await db.usage_ledger.find_one(
            {"idempotency_key": idempotency_key}, {"id": 1})
        if existing:
            return existing["id"]
    cid = _counter_id(workspace_id, pool, per)
    try:
        await db.usage_counters.insert_one(
            {"_id": cid, "workspace_id": workspace_id, "pool": pool,
             "period": per, "used": 0})
    except Exception:
        pass  # already exists (or raced) — conditional update decides
    query = {"_id": cid}
    if limit is not None:
        query["used"] = {"$lte": int(limit) - amount}
    doc = await db.usage_counters.find_one_and_update(
        query, {"$inc": {"used": amount}}, return_document=ReturnDocument.AFTER)
    if doc is None:
        raise HTTPException(status_code=402, detail=(
            f"You've used your {pool.replace('_', ' ')} allowance for this "
            f"{'trial' if on_trial else 'month'}. Upgrade for more."))
    entry_id = str(uuid.uuid4())
    doc = {
        "id": entry_id, "workspace_id": workspace_id, "user_id": user_id,
        "account_id": account_id, "pool": pool, "period": per,
        "provider": provider, "model": model, "action": action,
        "credits": amount, "byo": byo, "status": "reserved",
        "cost_eur": None, "created_at": now_iso()}
    # Omit idempotency_key entirely when absent: a unique sparse index
    # still indexes explicit nulls, so a second null row would raise
    # DuplicateKeyError (this caused HTTP 500 on every agent task).
    if idempotency_key:
        doc["idempotency_key"] = idempotency_key
    try:
        await db.usage_ledger.insert_one(doc)
    except Exception:
        # Roll the counter back so a failed reservation never leaks quota.
        await db.usage_counters.update_one(
            {"_id": cid}, {"$inc": {"used": -amount}})
        if idempotency_key:
            existing = await db.usage_ledger.find_one(
                {"idempotency_key": idempotency_key}, {"id": 1})
            if existing:
                return existing["id"]
        raise HTTPException(status_code=503, detail=(
            "AI usage could not be recorded. Please try again in a moment."))
    return entry_id


async def settle(entry_id: str, *, cost_eur: float | None = None,
                 model: str | None = None) -> None:
    fields = {"status": "settled", "settled_at": now_iso()}
    if cost_eur is not None:
        fields["cost_eur"] = cost_eur
    if model:
        fields["model"] = model
    await db.usage_ledger.update_one({"id": entry_id}, {"$set": fields})


async def release(entry_id: str) -> None:
    """Provider failed: give the reservation back (once)."""
    entry = await db.usage_ledger.find_one_and_update(
        {"id": entry_id, "status": "reserved"},
        {"$set": {"status": "released", "settled_at": now_iso()}},
        return_document=ReturnDocument.AFTER)
    if entry:
        await db.usage_counters.update_one(
            {"_id": _counter_id(entry["workspace_id"], entry["pool"], entry["period"])},
            {"$inc": {"used": -int(entry["credits"])}})


async def reserve_for(ctx_or_ws, pool: str, action: str, *, provider: str,
                      amount: int | None = None, account_id: str | None = None,
                      model: str | None = None, admin: bool = False) -> str:
    """Reserve using the workspace's plan/trial/BYO state. Admin = record-only."""
    ws_id = ctx_or_ws["workspace_id"] if isinstance(ctx_or_ws, dict) else ctx_or_ws
    user_id = ctx_or_ws.get("user_id") if isinstance(ctx_or_ws, dict) else None
    state = await workspace_state(ws_id)
    byo = provider == "gemini" and state["byo_allowed"]
    real_pool = f"{pool}_byo" if byo else pool
    limit = None if (admin or byo) else state["limits"].get(pool)
    return await reserve(
        ws_id, real_pool, amount if amount is not None else weight(action),
        limit, provider=provider, action=action, user_id=user_id,
        account_id=account_id, model=model,
        on_trial=state["on_trial"] and not byo, byo=byo)
