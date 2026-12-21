import os
from datetime import datetime, timezone

import stripe
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

from admin import bypasses_plan_gates
from core import audit, db, get_ctx, notify, now_iso, owner_ctx
from plans import DEFAULT_PLAN, LOOKUPS, PLANS, catalog, is_paid, normalize, plan, public_card, trial_of

router = APIRouter(prefix="/api")
if os.environ.get("STRIPE_SECRET_KEY"):
    stripe.api_key = os.environ["STRIPE_SECRET_KEY"]
TAX_MODE = "full"
# SaaS, business use. Managed Payments checkout requires an eligible tax code on every product.
PRODUCT_TAX_CODE = "txcd_10103001"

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
    if bypasses_plan_gates(ctx):
        return ctx
    if await workspace_has_byo_ai(ctx["workspace_id"]):
        return ctx
    limit = plan(await plan_of(ctx["workspace_id"]))["ai_limit"]
    if limit is not None:
        used = await ai_usage_count(ctx["workspace_id"])
        if used >= limit:
            raise HTTPException(
                status_code=402,
                detail=f"You've used all {limit:,} hosted AI requests in your plan this month. Upgrade, or connect your own Google AI key on Pro or higher.",
            )
    return ctx


async def image_quota(ctx: dict = Depends(get_ctx)) -> dict:
    """Blocks hosted image generation by plan. BYO key skips this."""
    if bypasses_plan_gates(ctx):
        return ctx
    if await workspace_has_byo_ai(ctx["workspace_id"]):
        return ctx
    p = plan(await plan_of(ctx["workspace_id"]))
    limit = p.get("image_limit")
    if limit == 0:
        raise HTTPException(
            status_code=402,
            detail="Hosted image generation isn’t on Starter. Upgrade to Pro, or connect your own Google AI key on a paid plan.",
        )
    if limit is not None:
        used = await image_usage_count(ctx["workspace_id"])
        if used >= limit:
            raise HTTPException(
                status_code=402,
                detail=f"You've used all {limit:,} hosted image generations this month. Upgrade, or connect your own Google AI key.",
            )
    return ctx


TRIAL_FEE_LOOKUP = "postry_trial_fee_1"
PLAN_LOOKUPS = ("starter_monthly", "starter_yearly", "pro_monthly", "pro_yearly", "team_monthly", "team_yearly")


def price_spec(lookup_key: str) -> dict:
    """Stripe amount for a plan lookup. Yearly charges 12 times the yearly monthly rate."""
    plan_key, interval = lookup_key.rsplit("_", 1)
    card = plan(plan_key)
    yearly = interval == "yearly"
    unit = card["yearly"] * 12 if yearly else card["monthly"]
    return {
        "lookup_key": lookup_key,
        "name": f"Postry {card['name']}",
        "unit_amount": int(unit) * 100,
        "interval": "year" if yearly else "month",
    }


async def ensure_plan_price(lookup_key: str):
    """Create the plan price in Stripe when this lookup key is missing."""
    if lookup_key not in PLAN_LOOKUPS:
        return None
    found = (await run_in_threadpool(stripe.Price.list, lookup_keys=[lookup_key], active=True, limit=1)).data
    if found:
        await _ensure_product_tax_code(_product_id(found[0].product))
        return found[0]
    spec = price_spec(lookup_key)
    product = await run_in_threadpool(
        stripe.Product.create,
        name=spec["name"],
        tax_code=PRODUCT_TAX_CODE,
        metadata={"postry": "plan", "plan": LOOKUPS[lookup_key]},
    )
    return await run_in_threadpool(
        stripe.Price.create,
        product=product.id,
        unit_amount=spec["unit_amount"],
        currency="usd",
        recurring={"interval": spec["interval"]},
        lookup_key=lookup_key,
        metadata={"postry": "plan", "lookup_key": lookup_key},
    )


async def ensure_catalog_prices():
    if not os.environ.get("STRIPE_SECRET_KEY"):
        return
    stripe.api_key = os.environ["STRIPE_SECRET_KEY"]
    try:
        for lookup_key in PLAN_LOOKUPS:
            await ensure_plan_price(lookup_key)
        await ensure_trial_fee_price()
    except stripe.error.StripeError:
        return


def _stripe_dict(obj) -> dict:
    """Stripe SDK objects raise on .get(); webhook and checkout code expect plain dicts."""
    if obj is None:
        return {}
    if isinstance(obj, dict):
        return obj
    if hasattr(obj, "to_dict"):
        return obj.to_dict()
    return dict(obj)


def _product_id(product) -> str:
    if isinstance(product, str):
        return product
    return getattr(product, "id", "") or ""


async def _ensure_product_tax_code(product_id: str) -> None:
    """Managed Payments rejects checkout when a product has no eligible tax code."""
    if not product_id:
        return
    product = _stripe_dict(await run_in_threadpool(stripe.Product.retrieve, product_id))
    if product.get("tax_code") != PRODUCT_TAX_CODE:
        await run_in_threadpool(stripe.Product.modify, product_id, tax_code=PRODUCT_TAX_CODE)


async def ensure_trial_fee_price():
    """One-time $1 price charged at checkout for Starter/Pro trials."""
    found = (await run_in_threadpool(stripe.Price.list, lookup_keys=[TRIAL_FEE_LOOKUP], active=True, limit=1)).data
    if found:
        await _ensure_product_tax_code(_product_id(found[0].product))
        return found[0]
    product = await run_in_threadpool(
        stripe.Product.create,
        name="Postry 8-day trial",
        tax_code=PRODUCT_TAX_CODE,
        metadata={"postry": "trial_fee"},
    )
    return await run_in_threadpool(
        stripe.Price.create,
        product=product.id,
        unit_amount=100,
        currency="usd",
        lookup_key=TRIAL_FEE_LOOKUP,
        metadata={"postry": "trial_fee"},
    )


def workspace_eligible_for_trial(ws: dict | None, plan_key: str) -> bool:
    """First-time Starter/Pro checkouts only — once per workspace."""
    if not trial_of(plan_key):
        return False
    ws = ws or {}
    if ws.get("trial_used") or ws.get("stripe_subscription_id"):
        return False
    return True


def workspace_has_subscription(ws: dict | None) -> bool:
    return bool((ws or {}).get("stripe_subscription_id"))


def workspace_needs_checkout(ws: dict | None, admin: bool = False) -> bool:
    """Non-admin workspaces without a Stripe subscription must pay before using the app."""
    if admin:
        return False
    return not workspace_has_subscription(ws)


async def seat_usage(workspace_id: str) -> int:
    return (
        await db.memberships.count_documents({"workspace_id": workspace_id})
        + await db.invites.count_documents({"workspace_id": workspace_id, "status": "pending"})
    )


async def owned_workspace_count(user_id: str) -> int:
    owned = [m["workspace_id"] async for m in db.memberships.find({"user_id": user_id, "role": "owner"}, {"_id": 0, "workspace_id": 1})]
    return len(owned)


async def _activate(session_id: str, s) -> None:
    s = _stripe_dict(s)
    tx = await db.payment_transactions.find_one_and_update(
        {"session_id": session_id, "payment_status": {"$ne": "paid"}},
        {"$set": {"status": "completed", "payment_status": "paid", "stripe_subscription_id": s.get("subscription"),
                  "stripe_customer_id": s.get("customer"), "updated_at": datetime.now(timezone.utc)}})
    if not tx:
        return
    plan_key = LOOKUPS[tx["lookup_key"]]
    updates = {
        "plan": plan_key,
        "billing_interval": "year" if tx["lookup_key"].endswith("yearly") else "month",
        "stripe_subscription_id": s.get("subscription"),
        "stripe_customer_id": s.get("customer"),
        "plan_since": now_iso(),
        "cancel_at": None,
    }
    trial_end_iso = None
    sub_id = s.get("subscription")
    if sub_id:
        try:
            sub = _stripe_dict(await run_in_threadpool(stripe.Subscription.retrieve, sub_id))
            if sub.get("status") == "trialing" and sub.get("trial_end"):
                trial_end_iso = datetime.fromtimestamp(sub["trial_end"], timezone.utc).isoformat()
                updates["trial_used"] = True
                updates["trial_ends_at"] = trial_end_iso
                updates["on_trial"] = True
            elif tx.get("with_trial"):
                updates["trial_used"] = True
                updates["on_trial"] = False
        except stripe.error.StripeError:
            if tx.get("with_trial"):
                updates["trial_used"] = True
    await db.workspaces.update_one({"id": tx["workspace_id"]}, {"$set": updates})
    name = plan(plan_key)["name"]
    if trial_end_iso:
        await notify(
            tx["workspace_id"], "system", f"Your {name} trial is on",
            f"$1 covers 8 days. On {trial_end_iso[:10]} your card is charged the regular plan price automatically. Cancel anytime — we’ll remind you before it ends.",
            "/billing",
        )
    else:
        await notify(tx["workspace_id"], "system", f"Welcome to Postry {name}", "Your new limits are active now.", "/billing")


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
    ws = await db.workspaces.find_one(
        {"id": ctx["workspace_id"]},
        {"_id": 0, "billing_interval": 1, "plan_since": 1, "cancel_at": 1, "trial_ends_at": 1, "trial_used": 1, "on_trial": 1, "trial_reminder_sent": 1, "stripe_subscription_id": 1},
    )
    used = await ai_usage_count(ctx["workspace_id"])
    images_used = await image_usage_count(ctx["workspace_id"])
    seats_used = await seat_usage(ctx["workspace_id"])
    workspaces_used = await owned_workspace_count(ctx["user_id"])
    byo = await workspace_has_byo_ai(ctx["workspace_id"])
    on_trial = bool((ws or {}).get("on_trial"))
    trial_ends_at = (ws or {}).get("trial_ends_at")
    admin = bypasses_plan_gates(ctx)
    # In-app reminder in the last 3 days of the trial (once). Admins are not nudged.
    if not admin and on_trial and trial_ends_at and not (ws or {}).get("trial_reminder_sent"):
        try:
            ends = datetime.fromisoformat(trial_ends_at.replace("Z", "+00:00"))
            if ends.tzinfo is None:
                ends = ends.replace(tzinfo=timezone.utc)
            hours_left = (ends - datetime.now(timezone.utc)).total_seconds() / 3600
            if 0 < hours_left <= 72:
                await notify(
                    ctx["workspace_id"], "system", "Your trial ends soon",
                    f"Your {p['name']} trial ends on {ends.date().isoformat()}. Cancel anytime in Billing, or stay on and we’ll charge the regular plan price automatically.",
                    "/billing",
                )
                await db.workspaces.update_one(
                    {"id": ctx["workspace_id"]},
                    {"$set": {"trial_reminder_sent": True}},
                )
                ws = {**(ws or {}), "trial_reminder_sent": True}
        except ValueError:
            pass
    return {
        "plan": key,
        "name": "Admin" if admin else p["name"],
        "tagline": "Full-feature access" if admin else p["tagline"],
        "is_admin": admin,
        "ai_limit": None if admin or byo else p["ai_limit"],
        "image_limit": None if admin or byo else p["image_limit"],
        "hosted_ai_limit": None if admin else p["ai_limit"],
        "hosted_image_limit": None if admin else p["image_limit"],
        "seats": None if admin else p["seats"],
        "workspaces": None if admin else p["workspaces"],
        "byo_ai": True if admin else bool(p.get("byo_ai")),
        "freemium": False if admin else bool(p.get("freemium")),
        "trial": None if admin else card.get("trial"),
        "trial_eligible": False if admin else not bool((ws or {}).get("trial_used") or (ws or {}).get("stripe_subscription_id")),
        "on_trial": False if admin else on_trial,
        "trial_ends_at": None if admin else (ws or {}).get("trial_ends_at"),
        "byo_ai_connected": byo,
        "ai": "Unlimited AI (admin)" if admin else ("Using your Google AI key (uncapped on Postry)" if byo else card["ai"]),
        "images": "Unlimited images (admin)" if admin else ("Images bill to your Google AI key" if byo else card["images"]),
        "seats_label": "Unlimited seats" if admin else card["seats_label"],
        "workspaces_label": "Unlimited workspaces" if admin else card["workspaces_label"],
        "features": ["Every Postry feature, with no plan, trial, or quota gate"] if admin else card["features"],
        "ai_used": used,
        "images_used": images_used,
        "seats_used": seats_used,
        "workspaces_used": workspaces_used,
        "interval": (ws or {}).get("billing_interval"),
        "since": (ws or {}).get("plan_since"),
        "cancel_at": (ws or {}).get("cancel_at"),
        "test_mode": os.environ.get("STRIPE_MODE") == "test",
        "payments_ready": bool(os.environ.get("STRIPE_SECRET_KEY")),
        "webhook_ready": bool(os.environ.get("STRIPE_WEBHOOK_SECRET")),
        "has_customer": bool((await db.workspaces.find_one({"id": ctx["workspace_id"]}, {"_id": 0, "stripe_customer_id": 1}) or {}).get("stripe_customer_id")),
        "has_subscription": workspace_has_subscription(ws),
        "needs_checkout": workspace_needs_checkout(ws, admin),
        "catalog": [public_card(c["key"]) for c in catalog()],
    }


@router.post("/payments/checkout")
async def checkout(body: CheckoutIn, ctx: dict = Depends(owner_ctx)):
    if not os.environ.get("STRIPE_SECRET_KEY"):
        raise HTTPException(status_code=503, detail="Billing is not configured")
    stripe.api_key = os.environ["STRIPE_SECRET_KEY"]
    if body.lookup_key not in LOOKUPS:
        raise HTTPException(status_code=422, detail="Unknown plan")
    try:
        price = await ensure_plan_price(body.lookup_key)
        if not price:
            prices = (await run_in_threadpool(stripe.Price.list, lookup_keys=[body.lookup_key], active=True, limit=1)).data
            price = prices[0] if prices else None
    except stripe.error.StripeError:
        raise HTTPException(status_code=502, detail="Stripe couldn't start checkout")
    if not price:
        raise HTTPException(status_code=500, detail="Plan price is not configured")
    plan_key = LOOKUPS[body.lookup_key]
    ws = await db.workspaces.find_one({"id": ctx["workspace_id"]}, {"_id": 0}) or {}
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
            await db.workspaces.update_one({"id": ctx["workspace_id"]}, {"$set": {
                "plan": plan_key, "cancel_at": None, "on_trial": False,
                "billing_interval": "year" if body.lookup_key.endswith("yearly") else "month",
            }})
            await audit(ctx, "billing.plan_changed", "workspace", ctx["workspace_id"], {"plan": body.lookup_key})
            return {"changed": True}
    origin = body.origin_url.rstrip("/")
    with_trial = workspace_eligible_for_trial(ws, plan_key)
    line_items = [{"price": price.id, "quantity": 1}]
    subscription_data = {"metadata": {"workspace_id": ctx["workspace_id"], "lookup_key": body.lookup_key}}
    if with_trial:
        trial = trial_of(plan_key)
        try:
            fee = await ensure_trial_fee_price()
        except stripe.error.StripeError:
            raise HTTPException(status_code=502, detail="Stripe couldn't start checkout")
        line_items.append({"price": fee.id, "quantity": 1})
        subscription_data.update({
            "trial_period_days": trial["days"],
            "trial_settings": {"end_behavior": {"missing_payment_method": "cancel"}},
        })
        subscription_data["metadata"]["postry_trial"] = "1"
    kwargs = dict(
        line_items=line_items,
        mode="subscription",
        success_url=f"{origin}/payment/success?session_id={{CHECKOUT_SESSION_ID}}",
        cancel_url=f"{origin}/payment/cancel",
        customer_email=ctx["email"] or None,
        client_reference_id=ctx["workspace_id"],
        subscription_data=subscription_data,
        metadata={
            "workspace_id": ctx["workspace_id"],
            "user_id": ctx["user_id"],
            "lookup_key": body.lookup_key,
            "trial": "1" if with_trial else "0",
        },
    )
    if with_trial:
        kwargs["payment_method_collection"] = "always"
    session = None
    try:
        session = await run_in_threadpool(stripe.checkout.Session.create, **kwargs, managed_payments={"enabled": True})
    except stripe.error.InvalidRequestError:
        # Managed Payments can be unavailable on a new account. Fall back to ordinary Checkout.
        try:
            session = await run_in_threadpool(stripe.checkout.Session.create, **kwargs, automatic_tax={"enabled": True}, billing_address_collection="required")
        except stripe.error.InvalidRequestError:
            try:
                session = await run_in_threadpool(stripe.checkout.Session.create, **kwargs)
            except stripe.error.StripeError:
                raise HTTPException(status_code=502, detail="Stripe couldn't start checkout")
        except stripe.error.StripeError:
            raise HTTPException(status_code=502, detail="Stripe couldn't start checkout")
    except stripe.error.StripeError:
        raise HTTPException(status_code=502, detail="Stripe couldn't start checkout")
    checkout_url = getattr(session, "url", None) if session is not None else None
    if not checkout_url:
        raise HTTPException(status_code=502, detail="Stripe couldn't start checkout")
    await db.payment_transactions.insert_one({
        "session_id": session.id, "workspace_id": ctx["workspace_id"], "user_id": ctx["user_id"],
        "lookup_key": body.lookup_key, "amount": float(price.unit_amount or 0) / 100, "currency": price.currency,
        "with_trial": with_trial, "status": "initiated", "payment_status": "pending",
        "created_at": datetime.now(timezone.utc), "updated_at": datetime.now(timezone.utc),
    })
    await audit(ctx, "billing.checkout_started", "workspace", ctx["workspace_id"], {"plan": body.lookup_key, "trial": with_trial})
    return {"checkout_url": checkout_url, "session_id": session.id, "trial": with_trial}


class PortalIn(BaseModel):
    origin_url: str


@router.post("/billing/portal")
async def billing_portal(body: PortalIn, ctx: dict = Depends(owner_ctx)):
    if not os.environ.get("STRIPE_SECRET_KEY"):
        raise HTTPException(status_code=503, detail="Billing is not configured")
    ws = await db.workspaces.find_one({"id": ctx["workspace_id"]}, {"_id": 0, "stripe_customer_id": 1})
    customer = (ws or {}).get("stripe_customer_id")
    if not customer:
        raise HTTPException(status_code=409, detail="No payment account yet. Choose a plan first.")
    origin = body.origin_url.rstrip("/")
    try:
        session = await run_in_threadpool(
            stripe.billing_portal.Session.create,
            customer=customer,
            return_url=f"{origin}/billing",
        )
    except stripe.error.StripeError:
        raise HTTPException(status_code=502, detail="Stripe couldn't open the payment page")
    return {"url": session.url}


@router.post("/billing/cancel")
async def cancel(ctx: dict = Depends(owner_ctx)):
    ws = await db.workspaces.find_one({"id": ctx["workspace_id"]}, {"_id": 0})
    if not ws.get("stripe_subscription_id") or not is_paid(ws.get("plan")):
        raise HTTPException(status_code=409, detail="There's no paid plan to cancel")
    sub = _stripe_dict(await run_in_threadpool(stripe.Subscription.modify, ws["stripe_subscription_id"], cancel_at_period_end=True))
    item = ((sub.get("items") or {}).get("data") or [{}])[0]
    end = sub.get("cancel_at") or sub.get("current_period_end") or item.get("current_period_end")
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
            s = _stripe_dict(await run_in_threadpool(stripe.checkout.Session.retrieve, session_id))
            if s.get("payment_status") == "paid" or s.get("status") == "complete":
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
    event = _stripe_dict(event)
    obj, t = _stripe_dict(event["data"]["object"]), event["type"]
    if t in ("checkout.session.completed", "checkout.session.async_payment_succeeded") and obj.get("payment_status") in ("paid", "no_payment_required"):
        await _activate(obj["id"], obj)
    elif t in ("checkout.session.async_payment_failed", "checkout.session.expired"):
        await db.payment_transactions.update_one({"session_id": obj["id"], "payment_status": {"$ne": "paid"}},
                                                 {"$set": {"status": t.rsplit(".", 1)[-1], "payment_status": "failed" if "failed" in t else "expired"}})
    elif t == "customer.subscription.updated":
        status = obj.get("status")
        if status in ("unpaid", "canceled", "incomplete_expired"):
            await db.workspaces.update_one(
                {"stripe_subscription_id": obj["id"]},
                {"$set": {"plan": DEFAULT_PLAN, "billing_interval": None, "cancel_at": None, "on_trial": False, "trial_ends_at": None}},
            )
        elif status == "active":
            # Trial ended → Stripe charged the plan price (automatic upgrade).
            prev = await db.workspaces.find_one({"stripe_subscription_id": obj["id"], "on_trial": True}, {"_id": 0, "id": 1, "plan": 1})
            await db.workspaces.update_one(
                {"stripe_subscription_id": obj["id"]},
                {"$set": {"on_trial": False, "trial_ends_at": None}},
            )
            if prev:
                name = plan(prev.get("plan") or DEFAULT_PLAN)["name"]
                await notify(prev["id"], "system", f"{name} is now active", "Your 8-day trial ended and your plan continued automatically at the regular price.", "/billing")
    elif t == "customer.subscription.deleted":
        await db.workspaces.update_one(
            {"stripe_subscription_id": obj["id"]},
            {"$set": {"plan": DEFAULT_PLAN, "billing_interval": None, "cancel_at": None, "on_trial": False, "trial_ends_at": None}},
        )
    elif t == "invoice.payment_failed" and obj.get("subscription"):
        ws = await db.workspaces.find_one({"stripe_subscription_id": obj["subscription"]}, {"_id": 0, "id": 1})
        if ws:
            await notify(ws["id"], "system", "Payment failed", "Update your card from Billing to keep your plan.", "/billing")
    return {"status": "ok"}
