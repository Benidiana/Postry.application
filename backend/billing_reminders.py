"""Trial / subscription reminders: in-app notifications + optional email.

Pure logic + an hourly loop. No imports from core/routes at module level, so
this module is unit-testable with fake collections and never opens a DB
connection on import. Callers pass the Motor ``db`` handle in.

Reminders (each at most once per workspace per anchor date, enforced by a
unique ``(workspace_id, reminder_key)`` ledger in ``billing_reminders``):

- trial_3d      trial ends in (48h, 72h]
- trial_1d      trial ends in (12h, 48h]
- trial_end_day trial ends in (0h, 12h], or up to 24h overdue while the
                workspace is still flagged on_trial (missed webhook)
- cancel_3d     cancel_at in (24h, 72h]
- cancel_1d     cancel_at in (0h, 24h]
- payment_failed  per Stripe invoice id (webhook, legacy + current shape)

Tiered windows mean downtime does not lose a reminder: if the 3-day window
is missed, the workspace still gets the 1-day / end-day tier. A scheduled
cancel suppresses trial reminders (no charge is coming). The legacy
``trial_reminder_sent`` flag (billing-page visit) suppresses only trial_3d.

``billing_reminders_opt_out`` on the workspace suppresses trial/cancel
reminders entirely (in-app and email) and suppresses payment-failed email;
the in-app payment-failed alert is kept, as it is a failure notice rather
than a reminder.

Email is optional and off unless configured: set RESEND_API_KEY or
BREVO_API_KEY plus EMAIL_FROM. Without them, reminders are in-app only.
"""
import asyncio
import inspect
import json
import logging
import os
import urllib.request
import uuid
from datetime import datetime, timedelta, timezone

log = logging.getLogger(__name__)

LEDGER = "billing_reminders"
LINK = "/billing"


# ---------------------------------------------------------------- pure logic

def parse_dt(value):
    """ISO string / epoch seconds / datetime -> aware UTC datetime, or None."""
    if value is None:
        return None
    if isinstance(value, datetime):
        dt = value
    elif isinstance(value, (int, float)):
        dt = datetime.fromtimestamp(value, timezone.utc)
    elif isinstance(value, str) and value.strip():
        try:
            dt = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
        except ValueError:
            return None
    else:
        return None
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


def _reminder(kind, anchor_dt, title, body):
    return {
        "kind": kind,
        "reminder_key": f"{kind}:{anchor_dt.date().isoformat()}",
        "title": title,
        "body": body,
        "link": LINK,
        "anchor_at": anchor_dt.isoformat(),
    }


def due_reminders(ws, now=None):
    """Scheduled reminders due for one workspace dict at ``now`` (pure)."""
    ws = ws or {}
    if ws.get("billing_reminders_opt_out"):
        return []
    now = parse_dt(now) or datetime.now(timezone.utc)

    cancel_at = parse_dt(ws.get("cancel_at"))
    if cancel_at:
        hours = (cancel_at - now).total_seconds() / 3600
        date = cancel_at.date().isoformat()
        if 24 < hours <= 72:
            return [_reminder("cancel_3d", cancel_at, "Your plan ends soon",
                              f"Your Postry plan is set to end on {date}. Resume anytime in Billing to keep it.")]
        if 0 < hours <= 24:
            return [_reminder("cancel_1d", cancel_at, "Your plan ends tomorrow",
                              f"Your Postry plan ends on {date}. Resume in Billing if you'd like to stay.")]
        return []  # cancel scheduled further out / already past: no trial nudges

    if not ws.get("on_trial"):
        return []
    ends = parse_dt(ws.get("trial_ends_at"))
    if not ends:
        return []
    hours = (ends - now).total_seconds() / 3600
    date = ends.date().isoformat()
    if 48 < hours <= 72:
        if ws.get("trial_reminder_sent"):  # legacy billing-page reminder already shown
            return []
        return [_reminder("trial_3d", ends, "Your trial ends soon",
                          f"Your trial ends on {date}. Cancel anytime in Billing, or stay on and we'll charge the regular plan price automatically.")]
    if 12 < hours <= 48:
        return [_reminder("trial_1d", ends, "Your trial ends tomorrow",
                          f"Your trial ends on {date}. Cancel anytime in Billing, or stay on and we'll charge the regular plan price automatically.")]
    if -24 < hours <= 12:
        return [_reminder("trial_end_day", ends, "Your trial ends today",
                          f"Your trial ends on {date}. Cancel in Billing now if you don't want the regular plan price charged automatically.")]
    return []


def _id_of(value):
    if isinstance(value, str):
        return value or None
    if isinstance(value, dict):
        return value.get("id") or None
    return getattr(value, "id", None) or None


def extract_invoice_subscription_id(obj):
    """Subscription id from an invoice in legacy and current Stripe shapes.

    Legacy: ``invoice.subscription``. Current (API 2025-03-31+):
    ``invoice.parent.subscription_details.subscription``.
    """
    obj = obj or {}
    sub = _id_of(obj.get("subscription"))
    if sub:
        return sub
    parent = obj.get("parent") or {}
    details = parent.get("subscription_details") or {}
    return _id_of(details.get("subscription"))


def payment_failed_reminder(invoice):
    invoice = invoice or {}
    anchor = invoice.get("id") or extract_invoice_subscription_id(invoice) or "unknown"
    return {
        "kind": "payment_failed",
        "reminder_key": f"payment_failed:{anchor}",
        "title": "Payment failed",
        "body": "Update your card from Billing to keep your plan.",
        "link": LINK,
        "anchor_at": None,
    }


def trial_will_end_reminder(subscription, fallback_ends=None):
    """Stripe fires customer.subscription.trial_will_end ~3 days before the
    trial ends; key it as trial_3d so the hourly loop never duplicates it."""
    ends = parse_dt((subscription or {}).get("trial_end")) or parse_dt(fallback_ends)
    if not ends:
        return None
    return _reminder("trial_3d", ends, "Your trial ends soon",
                     f"Your trial ends on {ends.date().isoformat()}. Cancel anytime in Billing, or stay on and we'll charge the regular plan price automatically.")


# ------------------------------------------------------------------- email

def email_configured(env=None):
    env = os.environ if env is None else env
    return bool(env.get("EMAIL_FROM") and (env.get("RESEND_API_KEY") or env.get("BREVO_API_KEY")))


def _post_json(url, payload, headers):
    req = urllib.request.Request(url, data=json.dumps(payload).encode(),
                                 headers={"Content-Type": "application/json", **headers}, method="POST")
    with urllib.request.urlopen(req, timeout=15) as resp:  # noqa: S310 - fixed provider URLs
        return resp.status


def send_email(to, subject, body, env=None):
    """Send via Resend or Brevo if configured. Returns a status string;
    never raises. Unconfigured -> 'skipped_unconfigured' (in-app only)."""
    env = os.environ if env is None else env
    sender = env.get("EMAIL_FROM")
    if not to or not sender or not (env.get("RESEND_API_KEY") or env.get("BREVO_API_KEY")):
        return "skipped_unconfigured"
    app_url = (env.get("PUBLIC_APP_URL") or "").rstrip("/")
    text = body + (f"\n\nOpen Billing: {app_url}{LINK}" if app_url else "")
    try:
        if env.get("RESEND_API_KEY"):
            _post_json("https://api.resend.com/emails",
                       {"from": sender, "to": [to], "subject": subject, "text": text},
                       {"Authorization": f"Bearer {env['RESEND_API_KEY']}"})
        else:
            _post_json("https://api.brevo.com/v3/smtp/email",
                       {"sender": {"email": sender}, "to": [{"email": to}],
                        "subject": subject, "textContent": text},
                       {"api-key": env["BREVO_API_KEY"]})
        return "sent"
    except Exception as exc:  # email must never break the in-app reminder
        log.warning("billing reminder email failed: %s", exc)
        return "failed"


# ------------------------------------------------------------------ storage

async def _await(value):
    return await value if inspect.isawaitable(value) else value


def _is_duplicate(exc):
    return type(exc).__name__ == "DuplicateKeyError" or "duplicate key" in str(exc).lower()


async def _owner_email(db, ws):
    for field in ("billing_email", "owner_email"):
        if ws.get(field):
            return ws[field]
    owner_id = ws.get("owner_id")
    if not owner_id:
        membership = await _await(db.memberships.find_one(
            {"workspace_id": ws.get("id"), "role": "owner"}, {"_id": 0, "user_id": 1}))
        owner_id = (membership or {}).get("user_id")
    if owner_id:
        user = await _await(db.users.find_one({"user_id": owner_id}, {"_id": 0, "email": 1}))
        return (user or {}).get("email") or None
    return None


async def deliver(db, ws, reminder, email_sender=None, env=None):
    """Claim the ledger slot, then notify in-app + email. Idempotent:
    returns 'duplicate' without notifying if the key was already claimed."""
    workspace_id = ws.get("id")
    claim = {"id": str(uuid.uuid4()), "workspace_id": workspace_id,
             "reminder_key": reminder["reminder_key"], "kind": reminder["kind"],
             "created_at": datetime.now(timezone.utc).isoformat(), "email_status": "pending"}
    try:
        await _await(db[LEDGER].insert_one(dict(claim)))
    except Exception as exc:
        if _is_duplicate(exc):
            return "duplicate"
        raise
    try:
        await _await(db.notifications.insert_one({
            "id": str(uuid.uuid4()), "workspace_id": workspace_id, "kind": "system",
            "title": reminder["title"], "body": reminder["body"], "link": reminder["link"],
            "read": False, "created_at": datetime.now(timezone.utc).isoformat(),
            "reminder_key": reminder["reminder_key"],
        }))
    except Exception:
        # Release the claim so the next hourly run can retry.
        try:
            await _await(db[LEDGER].delete_one(
                {"workspace_id": workspace_id, "reminder_key": reminder["reminder_key"]}))
        except Exception:
            pass
        raise
    if reminder["kind"] == "trial_3d":
        try:  # keep the legacy billing-page flag in sync
            await _await(db.workspaces.update_one(
                {"id": workspace_id}, {"$set": {"trial_reminder_sent": True}}))
        except Exception:
            pass
    if ws.get("billing_reminders_opt_out"):
        status = "skipped_opt_out"
    else:
        to = await _owner_email(db, ws)
        if email_sender is not None:
            status = await _await(email_sender(to, reminder["title"], reminder["body"]))
        elif email_configured(env):
            status = await asyncio.to_thread(send_email, to, reminder["title"], reminder["body"], env)
        else:
            status = "skipped_unconfigured"
    try:
        await _await(db[LEDGER].update_one(
            {"workspace_id": workspace_id, "reminder_key": reminder["reminder_key"]},
            {"$set": {"email_status": status}}))
    except Exception:
        pass
    return "sent"


async def _find_workspaces(db):
    query = {"$or": [{"on_trial": True}, {"cancel_at": {"$ne": None}}]}
    cursor = db.workspaces.find(query)
    if hasattr(cursor, "__aiter__"):
        return [ws async for ws in cursor]
    return list(await _await(cursor))


async def run_once(db, now=None, email_sender=None, env=None):
    """One sweep. Returns {'checked': n, 'sent': n, 'duplicate': n}."""
    now = parse_dt(now) or datetime.now(timezone.utc)
    stats = {"checked": 0, "sent": 0, "duplicate": 0}
    for ws in await _find_workspaces(db):
        stats["checked"] += 1
        for reminder in due_reminders(ws, now):
            try:
                result = await deliver(db, ws, reminder, email_sender=email_sender, env=env)
                stats[result] = stats.get(result, 0) + 1
            except Exception:
                log.exception("billing reminder failed for workspace %s", ws.get("id"))
    return stats


async def loop(db=None, interval_seconds=3600, initial_delay_seconds=60):
    if db is None:
        from core import db as core_db  # lazy: avoids DB connect on import
        db = core_db
    await asyncio.sleep(initial_delay_seconds)
    while True:
        try:
            stats = await run_once(db)
            if stats["sent"]:
                log.info("billing reminders: %s", stats)
        except Exception:
            log.exception("billing reminders loop error")
        await asyncio.sleep(interval_seconds)


# ----------------------------------------------------------------- webhooks

async def _workspace_by_subscription(db, subscription_id):
    if not subscription_id:
        return None
    return await _await(db.workspaces.find_one(
        {"stripe_subscription_id": subscription_id}, {"_id": 0}))


async def handle_trial_will_end(db, obj, email_sender=None, env=None):
    """customer.subscription.trial_will_end: sync trial end + remind once."""
    ws = await _workspace_by_subscription(db, _id_of((obj or {}).get("id")))
    if not ws:
        return {"status": "ignored", "reason": "unknown_subscription"}
    ends = parse_dt((obj or {}).get("trial_end"))
    if ends and ws.get("trial_ends_at") != ends.isoformat():
        await _await(db.workspaces.update_one(
            {"id": ws["id"]}, {"$set": {"trial_ends_at": ends.isoformat(), "on_trial": True}}))
        ws = {**ws, "trial_ends_at": ends.isoformat(), "on_trial": True}
    if ws.get("billing_reminders_opt_out") or ws.get("cancel_at"):
        return {"status": "skipped"}
    reminder = trial_will_end_reminder(obj, fallback_ends=ws.get("trial_ends_at"))
    if not reminder:
        return {"status": "ignored", "reason": "no_trial_end"}
    return {"status": await deliver(db, ws, reminder, email_sender=email_sender, env=env)}


async def handle_invoice_payment_failed(db, obj, email_sender=None, env=None):
    """invoice.payment_failed in legacy and current Stripe payload shapes,
    deduped by invoice id."""
    ws = await _workspace_by_subscription(db, extract_invoice_subscription_id(obj))
    if not ws:
        return {"status": "ignored", "reason": "unknown_subscription"}
    return {"status": await deliver(db, ws, payment_failed_reminder(obj),
                                    email_sender=email_sender, env=env)}
