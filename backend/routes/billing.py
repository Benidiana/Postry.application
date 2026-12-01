import os
from datetime import datetime, timezone

import stripe
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

from core import audit, db, get_ctx, notify, now_iso, owner_ctx
from plans import DEFAULT_PLAN, LOOKUPS, PLANS, catalog, is_paid, normalize, plan, public_card

router = APIRouter(prefix="/api")
if os.environ.get("STRIPE_SECRET_KEY"):
    stripe.api_key = os.environ["STRIPE_SECRET_KEY"]
TAX_MODE = "full"

# Re-export for older imports (workspace seat checks, tests).
__all__ = ["PLANS", "LOOKUPS", "ai_quota", "plan_of", "router"]


class CheckoutIn(BaseModel):
    lookup_key: str
    origin_url: str


async def plan_of(workspace_id: str) -> str:
    ws = await db.workspaces.find_one({"id": workspace_id}, {"_id": 0, "plan": 1})
    return normalize((ws or {}).get("plan") or DEFAULT_PLAN)


async def workspace_has_byo_ai(workspace_id: str) -> bool:
    ws = await db.workspaces.find_one({"id": workspace_id}, {"_id": 0, "google_ai_api_key": 1})
    return bool((ws or {}).get("google_ai_api_key"))


async def ai_usage_count(workspace_id: str) -> int:
    return await db.ai_usage.count_documents({"workspace_id": workspace_id, "created_at": {"$gte": now_iso()[:7]}})


async def image_usage_count(workspace_id: str) -> int:
    return await db.ai_usage.count_documents({
        "workspace_id": workspace_id,
        "created_at": {"$gte": now_iso()[:7]},
        "task": {"$regex": r"^assistant\.image|^image"},
    })


async def ai_quota(ctx: dict = Depends(get_ctx)) -> dict:
    """Blocks hosted AI once the workspace monthly allowance is used. BYO key skips this."""
    if await workspace_has_byo_ai(ctx["workspace_id"]):
        return ctx
    limit = plan(await plan_of(ctx["workspace_id"]))["ai_limit"]
    if limit is not None:
        used = await ai_usage_count(ctx["workspace_id"])
        if used >= limit:
            raise HTTPException(
                status_code=402,
                detail=f"You've used all {limit:,} hosted AI requests in your plan this month. Upgrade, or connect your own Google AI key on Creator/Studio.",
            )
    return ctx


async def image_quota(ctx: dict = Depends(get_ctx)) -> dict:
    """Blocks hosted image generation by plan. BYO key skips this."""
    if await workspace_has_byo_ai(ctx["workspace_id"]):
        return ctx
    p = plan(await plan_of(ctx["workspace_id"]))
    limit = p.get("image_limit")
    if limit == 0:
        raise HTTPException(
            status_code=402,
            detail="Hosted image generation isn’t on Free. Upgrade to Creator, or connect your own Google AI key on a paid plan.",
        )
    if limit is not None:
        used = await image_usage_count(ctx["workspace_id"])
        if used >= limit:
            raise HTTPException(
                status_code=402,
                detail=f"You've used all {limit:,} hosted image generations this month. Upgrade, or connect your own Google AI key.",
            )
    return ctx


async def seat_usage(workspace_id: str) -> int:
    return (
        await db.memberships.count_documents({"workspace_id": workspace_id})
        + await db.invites.count_documents({"workspace_id": workspace_id, "status": "pending"})
    )


async def owned_workspace_count(user_id: str) -> int:
    owned = [m["workspace_id"] async for m in db.memberships.find({"user_id": user_id, "role": "owner"}, {"_id": 0, "workspace_id": 1})]
    return len(owned)


async def _activate(session_id: str, s) -> None:
    tx = await db.payment_transactions.find_one_and_update(
        {"session_id": session_id, "payment_status": {"$ne": "paid"}},
        {"$set": {"status": "completed", "payment_status": "paid", "stripe_subscription_id": s.get("subscription"),
                  "stripe_customer_id": s.get("customer"), "updated_at": datetime.now(timezone.utc)}})
    if not tx:
        return
    await db.workspaces.update_one({"id": tx["workspace_id"]}, {"$set": {
        "plan": LOOKUPS[tx["lookup_key"]], "billing_interval": "year" if tx["lookup_key"].endswith("yearly") else "month",
        "stripe_subscription_id": s.get("subscription"), "stripe_customer_id": s.get("customer"), "plan_since": now_iso()}})
    await notify(tx["workspace_id"], "system", f"Welcome to Postry {plan(LOOKUPS[tx['lookup_key']])['name']}", "Your new limits are active now.", "/billing")


@router.get("/billing/plans")
async def billing_plans():
    """Public plan catalog — same limits/features the app enforces."""
    return {"plans": [public_card(p["key"]) for p in catalog()]}


@router.get("/billing")
async def billing(ctx: dict = Depends(get_ctx)):
    key = await plan_of(ctx["workspace_id"])
    p = plan(key)
    card = public_card(key)
    # Persist normalized key if the workspace still stores a legacy alias.
    raw = (await db.workspaces.find_one({"id": ctx["workspace_id"]}, {"_id": 0, "plan": 1}) or {}).get("plan")
    if raw and normalize(raw) != raw:
        await db.workspaces.update_one({"id": ctx["workspace_id"]}, {"$set": {"plan": key}})
    ws = await db.workspaces.find_one({"id": ctx["workspace_id"]}, {"_id": 0, "billing_interval": 1, "plan_since": 1, "cancel_at": 1})
    used = await ai_usage_count(ctx["workspace_id"])
    images_used = await image_usage_count(ctx["workspace_id"])
    seats_used = await seat_usage(ctx["workspace_id"])
    workspaces_used = await owned_workspace_count(ctx["user_id"])
    byo = await workspace_has_byo_ai(ctx["workspace_id"])
    return {
        "plan": key,
        "name": p["name"],
        "tagline": p["tagline"],
        "ai_limit": None if byo else p["ai_limit"],
        "image_limit": None if byo else p["image_limit"],
        "hosted_ai_limit": p["ai_limit"],
        "hosted_image_limit": p["image_limit"],
        "seats": p["seats"],
        "workspaces": p["workspaces"],
        "byo_ai": bool(p.get("byo_ai")),
        "freemium": bool(p.get("freemium")),
        "byo_ai_connected": byo,
        "ai": "Using your Google AI key (uncapped on Postry)" if byo else card["ai"],
        "images": "Images bill to your Google AI key" if byo else card["images"],
        "seats_label": card["seats_label"],
        "workspaces_label": card["workspaces_label"],
        "features": card["features"],
        "ai_used": used,
        "images_used": images_used,
        "seats_used": seats_used,
        "workspaces_used": workspaces_used,
        "interval": (ws or {}).get("billing_interval"),
        "since": (ws or {}).get("plan_since"),
        "cancel_at": (ws or {}).get("cancel_at"),
        "test_mode": os.environ.get("STRIPE_MODE") == "test",
        "catalog": [public_card(c["key"]) for c in catalog()],
    }


@router.post("/payments/checkout")
async def checkout(body: CheckoutIn, ctx: dict = Depends(owner_ctx)):
    if not os.environ.get("STRIPE_SECRET_KEY"):
        raise HTTPException(status_code=503, detail="Billing is not configured")
    if body.lookup_key not in LOOKUPS:
        raise HTTPException(status_code=422, detail="Unknown plan")
    prices = (await run_in_threadpool(stripe.Price.list, lookup_keys=[body.lookup_key], active=True, limit=1)).data
    if not prices:
        raise HTTPException(status_code=500, detail="Plan price is not configured")
    price = prices[0]
    ws = await db.workspaces.find_one({"id": ctx["workspace_id"]}, {"_id": 0})
    if ws.get("stripe_subscription_id") and is_paid(ws.get("plan")):
        sub = await run_in_threadpool(stripe.Subscription.retrieve, ws["stripe_subscription_id"])
        if sub.status in ("active", "trialing"):
            try:
                await run_in_threadpool(stripe.Subscription.modify, sub.id, cancel_at_period_end=False, proration_behavior="always_invoice",
                                        payment_behavior="error_if_incomplete", items=[{"id": sub["items"]["data"][0]["id"], "price": price.id}])
            except stripe.error.CardError as e:
                raise HTTPException(status_code=402, detail=f"Your card was declined: {e.user_message or 'try another card'}")
            except stripe.error.StripeError:
                raise HTTPException(status_code=502, detail="Stripe couldn't change the plan, nothing was charged")
            await db.workspaces.update_one({"id": ctx["workspace_id"]}, {"$set": {"plan": LOOKUPS[body.lookup_key], "cancel_at": None,
                                           "billing_interval": "year" if body.lookup_key.endswith("yearly") else "month"}})
            await audit(ctx, "billing.plan_changed", "workspace", ctx["workspace_id"], {"plan": body.lookup_key})
            return {"changed": True}
    origin = body.origin_url.rstrip("/")
    kwargs = dict(line_items=[{"price": price.id, "quantity": 1}], mode="subscription",
                  success_url=f"{origin}/payment/success?session_id={{CHECKOUT_SESSION_ID}}", cancel_url=f"{origin}/payment/cancel",
                  customer_email=ctx["email"] or None, client_reference_id=ctx["workspace_id"],
                  metadata={"workspace_id": ctx["workspace_id"], "user_id": ctx["user_id"], "lookup_key": body.lookup_key})
    try:
        session = await run_in_threadpool(stripe.checkout.Session.create, **kwargs, managed_payments={"enabled": True})
    except stripe.error.InvalidRequestError as e:
        msg = (e.user_message or str(e)).lower()
        if "managed payments" not in msg and "ineligible" not in msg and "managed_payments" not in msg:
            raise HTTPException(status_code=502, detail="Stripe couldn't start checkout")
        session = await run_in_threadpool(stripe.checkout.Session.create, **kwargs, automatic_tax={"enabled": True}, billing_address_collection="required")
    await db.payment_transactions.insert_one({"session_id": session.id, "workspace_id": ctx["workspace_id"], "user_id": ctx["user_id"],
                                              "lookup_key": body.lookup_key, "amount": float(price.unit_amount or 0) / 100, "currency": price.currency,
                                              "status": "initiated", "payment_status": "pending",
                                              "created_at": datetime.now(timezone.utc), "updated_at": datetime.now(timezone.utc)})
    await audit(ctx, "billing.checkout_started", "workspace", ctx["workspace_id"], {"plan": body.lookup_key})
    return {"checkout_url": session.url, "session_id": session.id}


@router.post("/billing/cancel")
async def cancel(ctx: dict = Depends(owner_ctx)):
    ws = await db.workspaces.find_one({"id": ctx["workspace_id"]}, {"_id": 0})
    if not ws.get("stripe_subscription_id") or not is_paid(ws.get("plan")):
        raise HTTPException(status_code=409, detail="There's no paid plan to cancel")
    sub = await run_in_threadpool(stripe.Subscription.modify, ws["stripe_subscription_id"], cancel_at_period_end=True)
    end = sub.get("cancel_at") or sub.get("current_period_end") or sub["items"]["data"][0].get("current_period_end")
    cancel_at = datetime.fromtimestamp(end, timezone.utc).isoformat() if end else None
    await db.workspaces.update_one({"id": ctx["workspace_id"]}, {"$set": {"cancel_at": cancel_at}})
    await audit(ctx, "billing.cancelled", "workspace", ctx["workspace_id"])
    return {"cancel_at": cancel_at}


@router.post("/billing/resume")
async def resume(ctx: dict = Depends(owner_ctx)):
    ws = await db.workspaces.find_one({"id": ctx["workspace_id"]}, {"_id": 0})
    if not ws.get("cancel_at"):
        raise HTTPException(status_code=409, detail="Your plan isn't scheduled to cancel")
    await run_in_threadpool(stripe.Subscription.modify, ws["stripe_subscription_id"], cancel_at_period_end=False)
    await db.workspaces.update_one({"id": ctx["workspace_id"]}, {"$set": {"cancel_at": None}})
    return {"ok": True}


@router.get("/payments/status/{session_id}")
async def payment_status(session_id: str):
    rec = await db.payment_transactions.find_one({"session_id": session_id}, {"_id": 0})
    if not rec:
        raise HTTPException(status_code=404, detail="Transaction not found")
    if rec["payment_status"] != "paid":
        try:
            s = await run_in_threadpool(stripe.checkout.Session.retrieve, session_id)
            if s.payment_status == "paid" or s.status == "complete":
                await _activate(session_id, s)
                rec = await db.payment_transactions.find_one({"session_id": session_id}, {"_id": 0})
        except stripe.error.StripeError:
            pass
    return {"session_id": rec["session_id"], "status": rec["status"], "payment_status": rec["payment_status"]}


@router.post("/stripe/webhook")
async def stripe_webhook(request: Request):
    payload = await request.body()
    try:
        event = stripe.Webhook.construct_event(payload, request.headers.get("stripe-signature", ""), os.environ.get("STRIPE_WEBHOOK_SECRET", ""))
    except (stripe.error.SignatureVerificationError, ValueError):
        raise HTTPException(status_code=400, detail="Invalid signature")
    obj, t = event["data"]["object"], event["type"]
    if t in ("checkout.session.completed", "checkout.session.async_payment_succeeded") and obj.get("payment_status") in ("paid", "no_payment_required"):
        await _activate(obj["id"], obj)
    elif t in ("checkout.session.async_payment_failed", "checkout.session.expired"):
        await db.payment_transactions.update_one({"session_id": obj["id"], "payment_status": {"$ne": "paid"}},
                                                 {"$set": {"status": t.rsplit(".", 1)[-1], "payment_status": "failed" if "failed" in t else "expired"}})
    elif t == "customer.subscription.deleted" or (t == "customer.subscription.updated" and obj.get("status") in ("unpaid", "canceled", "incomplete_expired")):
        await db.workspaces.update_one({"stripe_subscription_id": obj["id"]}, {"$set": {"plan": DEFAULT_PLAN, "billing_interval": None, "cancel_at": None}})
    elif t == "invoice.payment_failed" and obj.get("subscription"):
        ws = await db.workspaces.find_one({"stripe_subscription_id": obj["subscription"]}, {"_id": 0, "id": 1})
        if ws:
            await notify(ws["id"], "system", "Payment failed", "Update your card in Stripe to keep your plan.", "/billing")
    return {"status": "ok"}
