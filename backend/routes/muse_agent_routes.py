from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
import muse_agent
from core import editor_ctx, get_ctx

router = APIRouter(prefix="/api/muse-agent", tags=["muse-agent"])

class TaskIn(BaseModel):
    message: str = Field(min_length=1, max_length=8000)

class DecideIn(BaseModel):
    approve: bool

@router.get("/budget")
async def budget(ctx: dict = Depends(editor_ctx)):
    return await muse_agent.budget_status(ctx)

@router.get("/history")
async def history(ctx: dict = Depends(get_ctx)):
    return await muse_agent.history(ctx)

@router.post("/task")
async def task(body: TaskIn, ctx: dict = Depends(editor_ctx)):
    return await muse_agent.run_task(ctx, body.message)

@router.post("/approve/{action_id}")
async def approve(action_id: str, body: DecideIn, ctx: dict = Depends(editor_ctx)):
    return await muse_agent.decide(ctx, action_id, body.approve)
