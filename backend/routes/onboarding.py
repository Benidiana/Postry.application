from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from admin import bypasses_plan_gates
from core import audit, db, get_ctx, now_iso
from onboarding import (
    catalog,
    normalize_preferences,
    onboarding_flags,
    require_complete,
    user_onboarding_record,
)

router = APIRouter(prefix="/api")


class OnboardingIn(BaseModel):
    role: str | None = None
    interests: list[str] | None = None
    platforms: list[str] | None = None
    goals: list[str] | None = None
    cadence: str | None = None
    tone: str | None = None
    complete: bool = Field(default=False)


async def _payload(ctx: dict) -> dict:
    record = await user_onboarding_record(ctx["user_id"])
    ws = await db.workspaces.find_one({"id": ctx["workspace_id"]}, {"_id": 0, "stripe_subscription_id": 1})
    admin = bypasses_plan_gates(ctx)
    needs_checkout = (not admin) and not bool((ws or {}).get("stripe_subscription_id"))
    flags = await onboarding_flags(
        ctx["user_id"],
        admin=admin,
        needs_checkout=needs_checkout,
    )
    return {
        **record,
        **flags,
        "is_admin": admin,
        "catalog": catalog(),
    }


@router.get("/onboarding")
async def get_onboarding(ctx: dict = Depends(get_ctx)):
    return await _payload(ctx)


@router.put("/onboarding")
async def save_onboarding(body: OnboardingIn, ctx: dict = Depends(get_ctx)):
    current = await user_onboarding_record(ctx["user_id"])
    prefs = normalize_preferences(body.model_dump(exclude_unset=True), current["preferences"])
    updates = {"onboarding": prefs}
    if body.complete:
        require_complete(prefs)
        updates["onboarding_completed"] = True
        updates["onboarding_completed_at"] = current["onboarding_completed_at"] or now_iso()
    elif current["onboarding_completed"]:
        # Later edits keep the completed flag so returning users stay in the workspace.
        require_complete(prefs)
    await db.users.update_one({"user_id": ctx["user_id"]}, {"$set": updates})
    await audit(ctx, "onboarding.saved", "user", ctx["user_id"], {"complete": bool(body.complete or current["onboarding_completed"])})
    return await _payload(ctx)
