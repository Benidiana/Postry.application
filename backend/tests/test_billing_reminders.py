"""Unit tests for billing_reminders: fake collections, fake email sender.

No DB, no Stripe, no real email. Runnable with pytest or:
    python -m unittest tests.test_billing_reminders  (from backend/)
"""
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import billing_reminders as br  # noqa: E402

NOW = datetime(2026, 12, 30, 12, 0, tzinfo=timezone.utc)


def iso(dt):
    return dt.isoformat()


class DuplicateKeyError(Exception):
    pass


def _match(doc, query):
    for key, cond in (query or {}).items():
        if key == "$or":
            if not any(_match(doc, sub) for sub in cond):
                return False
        elif isinstance(cond, dict) and "$ne" in cond:
            if doc.get(key) == cond["$ne"]:
                return False
        elif doc.get(key) != cond:
            return False
    return True


class FakeCursor:
    def __init__(self, docs):
        self._docs = docs

    def __aiter__(self):
        async def gen():
            for doc in self._docs:
                yield doc
        return gen()


class FakeCollection:
    def __init__(self, docs=(), unique=()):
        self.docs = [dict(d) for d in docs]
        self.unique = unique

    def find(self, query=None, projection=None):
        return FakeCursor([dict(d) for d in self.docs if _match(d, query)])

    async def find_one(self, query=None, projection=None):
        for doc in self.docs:
            if _match(doc, query):
                return dict(doc)
        return None

    async def insert_one(self, doc):
        for fields in self.unique:
            if any(all(d.get(f) == doc.get(f) for f in fields) for d in self.docs):
                raise DuplicateKeyError("duplicate key")
        self.docs.append(dict(doc))

    async def update_one(self, query, update):
        for doc in self.docs:
            if _match(doc, query):
                doc.update(update.get("$set", {}))
                return

    async def delete_one(self, query):
        self.docs = [d for d in self.docs if not _match(d, query)]


class FakeDB:
    def __init__(self, workspaces=(), users=(), memberships=()):
        self.workspaces = FakeCollection(workspaces)
        self.users = FakeCollection(users)
        self.memberships = FakeCollection(memberships)
        self.notifications = FakeCollection()
        self.billing_reminders = FakeCollection(unique=[("workspace_id", "reminder_key")])

    def __getitem__(self, name):
        return getattr(self, name)


def trial_ws(**over):
    ws = {"id": "ws1", "owner_id": "u1", "plan": "pro", "on_trial": True,
          "trial_ends_at": iso(NOW + timedelta(hours=60)), "cancel_at": None,
          "stripe_subscription_id": "sub_1"}
    ws.update(over)
    return ws


class TestDueWindows(unittest.TestCase):
    def kinds(self, ws, now=NOW):
        return [r["kind"] for r in br.due_reminders(ws, now)]

    def test_trial_tiers(self):
        self.assertEqual(self.kinds(trial_ws(trial_ends_at=iso(NOW + timedelta(hours=72)))), ["trial_3d"])
        self.assertEqual(self.kinds(trial_ws(trial_ends_at=iso(NOW + timedelta(hours=49)))), ["trial_3d"])
        self.assertEqual(self.kinds(trial_ws(trial_ends_at=iso(NOW + timedelta(hours=48)))), ["trial_1d"])
        self.assertEqual(self.kinds(trial_ws(trial_ends_at=iso(NOW + timedelta(hours=13)))), ["trial_1d"])
        self.assertEqual(self.kinds(trial_ws(trial_ends_at=iso(NOW + timedelta(hours=12)))), ["trial_end_day"])
        self.assertEqual(self.kinds(trial_ws(trial_ends_at=iso(NOW - timedelta(hours=2)))), ["trial_end_day"])

    def test_trial_outside_windows(self):
        self.assertEqual(self.kinds(trial_ws(trial_ends_at=iso(NOW + timedelta(hours=73)))), [])
        self.assertEqual(self.kinds(trial_ws(trial_ends_at=iso(NOW - timedelta(hours=25)))), [])
        self.assertEqual(self.kinds(trial_ws(on_trial=False)), [])
        self.assertEqual(self.kinds(trial_ws(trial_ends_at=None)), [])
        self.assertEqual(self.kinds(trial_ws(trial_ends_at="not-a-date")), [])

    def test_legacy_flag_suppresses_only_3d(self):
        self.assertEqual(self.kinds(trial_ws(trial_reminder_sent=True)), [])
        self.assertEqual(
            self.kinds(trial_ws(trial_reminder_sent=True,
                                trial_ends_at=iso(NOW + timedelta(hours=24)))), ["trial_1d"])

    def test_cancel_tiers_and_suppresses_trial(self):
        ws = trial_ws(cancel_at=iso(NOW + timedelta(hours=60)))
        self.assertEqual(self.kinds(ws), ["cancel_3d"])
        ws = trial_ws(cancel_at=iso(NOW + timedelta(hours=20)))
        self.assertEqual(self.kinds(ws), ["cancel_1d"])
        ws = trial_ws(cancel_at=iso(NOW + timedelta(days=20)))
        self.assertEqual(self.kinds(ws), [])  # far-out cancel: no trial nudge either

    def test_opt_out(self):
        self.assertEqual(self.kinds(trial_ws(billing_reminders_opt_out=True)), [])
        self.assertEqual(self.kinds(trial_ws(billing_reminders_opt_out=True,
                                             cancel_at=iso(NOW + timedelta(hours=20)))), [])


class TestExtractors(unittest.TestCase):
    def test_invoice_shapes(self):
        self.assertEqual(br.extract_invoice_subscription_id(
            {"id": "in_1", "subscription": "sub_legacy"}), "sub_legacy")
        self.assertEqual(br.extract_invoice_subscription_id(
            {"id": "in_1", "parent": {"type": "subscription_details",
                                      "subscription_details": {"subscription": "sub_current"}}}),
            "sub_current")
        self.assertIsNone(br.extract_invoice_subscription_id({"id": "in_1"}))
        self.assertIsNone(br.extract_invoice_subscription_id(None))


class TestDelivery(unittest.IsolatedAsyncioTestCase):
    def make_db(self, ws=None):
        return FakeDB(workspaces=[ws or trial_ws()],
                      users=[{"user_id": "u1", "email": "owner@example.com"}])

    async def test_run_once_idempotent_and_email_once(self):
        db = self.make_db()
        sent = []

        async def fake_sender(to, subject, body):
            sent.append((to, subject))
            return "sent"

        first = await br.run_once(db, now=NOW, email_sender=fake_sender)
        second = await br.run_once(db, now=NOW, email_sender=fake_sender)
        self.assertEqual(first["sent"], 1)
        self.assertEqual(second["sent"], 0)  # legacy flag + ledger both block a resend
        self.assertEqual(len(db.notifications.docs), 1)
        self.assertEqual(db.notifications.docs[0]["reminder_key"], "trial_3d:2027-01-02")
        self.assertEqual(sent, [("owner@example.com", "Your trial ends soon")])
        self.assertTrue(db.workspaces.docs[0]["trial_reminder_sent"])  # legacy flag synced

    async def test_ledger_blocks_duplicate_delivery(self):
        db = self.make_db(trial_ws(trial_ends_at=iso(NOW + timedelta(hours=24))))
        reminder = br.due_reminders(db.workspaces.docs[0], NOW)[0]
        self.assertEqual(await br.deliver(db, db.workspaces.docs[0], reminder, env={}), "sent")
        self.assertEqual(await br.deliver(db, db.workspaces.docs[0], reminder, env={}), "duplicate")
        self.assertEqual(len(db.notifications.docs), 1)

    async def test_unconfigured_email_is_in_app_only(self):
        db = self.make_db()
        stats = await br.run_once(db, now=NOW, env={})  # no provider keys: no real send attempted
        self.assertEqual(stats["sent"], 1)
        self.assertEqual(len(db.notifications.docs), 1)
        self.assertEqual(db.billing_reminders.docs[0]["email_status"], "skipped_unconfigured")
        self.assertEqual(br.send_email("a@b.c", "s", "b", env={}), "skipped_unconfigured")
        self.assertFalse(br.email_configured({"RESEND_API_KEY": "x"}))  # EMAIL_FROM required
        self.assertTrue(br.email_configured({"RESEND_API_KEY": "x", "EMAIL_FROM": "a@b.c"}))
        self.assertTrue(br.email_configured({"BREVO_API_KEY": "x", "EMAIL_FROM": "a@b.c"}))

    async def test_opt_out_no_notification(self):
        db = self.make_db(trial_ws(billing_reminders_opt_out=True))
        stats = await br.run_once(db, now=NOW, env={})
        self.assertEqual(stats["sent"], 0)
        self.assertEqual(db.notifications.docs, [])

    async def test_email_failure_keeps_in_app_once(self):
        db = self.make_db()

        async def broken_sender(to, subject, body):
            return "failed"

        await br.run_once(db, now=NOW, email_sender=broken_sender)
        await br.run_once(db, now=NOW, email_sender=broken_sender)
        self.assertEqual(len(db.notifications.docs), 1)
        self.assertEqual(db.billing_reminders.docs[0]["email_status"], "failed")


class TestWebhooks(unittest.IsolatedAsyncioTestCase):
    def make_db(self, ws=None):
        return FakeDB(workspaces=[ws or trial_ws()],
                      users=[{"user_id": "u1", "email": "owner@example.com"}])

    async def test_payment_failed_both_shapes_dedupe_by_invoice(self):
        db = self.make_db()
        legacy = {"id": "in_9", "object": "invoice", "subscription": "sub_1"}
        current = {"id": "in_9", "object": "invoice",
                   "parent": {"type": "subscription_details",
                              "subscription_details": {"subscription": "sub_1"}}}
        self.assertEqual((await br.handle_invoice_payment_failed(db, legacy, env={}))["status"], "sent")
        self.assertEqual((await br.handle_invoice_payment_failed(db, current, env={}))["status"], "duplicate")
        self.assertEqual(len(db.notifications.docs), 1)
        self.assertEqual(db.notifications.docs[0]["title"], "Payment failed")

    async def test_payment_failed_current_shape_alone_notifies(self):
        # Regression: current Stripe shape was missed by obj.get("subscription").
        db = self.make_db()
        current = {"id": "in_10", "object": "invoice",
                   "parent": {"type": "subscription_details",
                              "subscription_details": {"subscription": "sub_1"}}}
        self.assertEqual((await br.handle_invoice_payment_failed(db, current, env={}))["status"], "sent")

    async def test_payment_failed_unknown_subscription_ignored(self):
        db = self.make_db()
        result = await br.handle_invoice_payment_failed(
            db, {"id": "in_x", "subscription": "sub_other"}, env={})
        self.assertEqual(result["status"], "ignored")
        self.assertEqual(db.notifications.docs, [])

    async def test_trial_will_end_dedupes_with_loop(self):
        db = self.make_db()
        ends = NOW + timedelta(hours=60)
        obj = {"id": "sub_1", "object": "subscription", "status": "trialing",
               "trial_end": int(ends.timestamp())}
        self.assertEqual((await br.handle_trial_will_end(db, obj, env={}))["status"], "sent")
        stats = await br.run_once(db, now=NOW, env={})
        self.assertEqual(stats["sent"], 0)  # same trial_3d ledger key
        self.assertEqual(len(db.notifications.docs), 1)

    async def test_trial_will_end_opt_out_and_cancel_skip(self):
        ends = int((NOW + timedelta(hours=60)).timestamp())
        obj = {"id": "sub_1", "trial_end": ends}
        for ws in (trial_ws(billing_reminders_opt_out=True),
                   trial_ws(cancel_at=iso(NOW + timedelta(hours=60)))):
            db = self.make_db(ws)
            self.assertEqual((await br.handle_trial_will_end(db, obj, env={}))["status"], "skipped")
            self.assertEqual(db.notifications.docs, [])


if __name__ == "__main__":
    unittest.main()
