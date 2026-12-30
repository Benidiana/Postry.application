"""Background worker entrypoint (publisher + automations + billing reminders).

Run as its own Render service:  python worker.py
Set POSTRY_WORKER=0 on the web service so loops run exactly once here,
never duplicated across web instances. Loops are idempotent at the
action level (approval-gated drafts, scheduled-post status transitions);
usage is debited through usage_ledger like every other AI action.
"""
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

import account_automations  # noqa: E402
import billing_reminders  # noqa: E402
from core import db  # noqa: E402
import publisher  # noqa: E402


async def main() -> None:
    await asyncio.gather(publisher.loop(), account_automations.loop(), billing_reminders.loop(db))


if __name__ == "__main__":
    asyncio.run(main())
