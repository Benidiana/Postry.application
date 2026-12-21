"""Admin allowlist and plan-gate bypass.

The three built-in emails work on Render with no extra environment setup.
ADMIN_EMAILS may add more comma-separated addresses. Matching is trimmed
and case-insensitive.
"""
import os

DEFAULT_ADMIN_EMAILS = (
    "beni.diana@ymail.com",
    "benidiana4@gmail.com",
    "info.tualainfinity@yahoo.com",
)


def normalize_email(email: str | None) -> str:
    return (email or "").strip().lower()


def admin_emails() -> list[str]:
    emails = {normalize_email(item) for item in DEFAULT_ADMIN_EMAILS if normalize_email(item)}
    extra = os.environ.get("ADMIN_EMAILS", "")
    for part in extra.split(","):
        value = normalize_email(part)
        if value:
            emails.add(value)
    return sorted(emails)


def is_admin_email(email: str | None) -> bool:
    value = normalize_email(email)
    return bool(value) and value in set(admin_emails())


def bypasses_plan_gates(ctx: dict | None) -> bool:
    """True only for a signed-in admin. Non-admins stay on normal plan gates."""
    if not ctx:
        return False
    if ctx.get("is_admin") is True:
        return True
    return is_admin_email(ctx.get("email"))
