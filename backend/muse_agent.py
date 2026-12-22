"""Muse agent test: Spark+Ember, €30 global cap, approval gates. No external publish."""
import json
from fastapi import HTTPException
import muse_client
from core import audit, db, new_id, now_iso
from muse_budget import cap_eur, needs_approval, per_user_task_cap, route

TOOLS = [{
    "type": "function",
    "function": {"name": "draft_post", "description": "Propose an internal Postry draft. Never publishes; user must approve first.",
                 "parameters": {"type": "object", "properties": {"text": {"type": "string"}}, "required": ["text"]}},
}]
SYSTEM = ("You are Postry's agent. Help plan and draft social content. You may propose a draft_post, "
          "but nothing is published or sent without the user's explicit approval. Never claim you published.")

async def budget_status(ctx: dict) -> dict:
    spent = 0.0; tasks = 0
    async for row in db.muse_agent_usage.find({}, {"_id": 0, "cost_eur": 1, "workspace_id": 1, "user_id": 1}):
        spent += row.get("cost_eur", 0)
        if row.get("workspace_id") == ctx["workspace_id"] and row.get("user_id") == ctx["user_id"]:
            tasks += 1
    return {"cap_eur": cap_eur(), "spent_eur": round(spent, 4), "remaining_eur": round(max(0, cap_eur() - spent), 4),
            "your_tasks": tasks, "your_task_cap": per_user_task_cap(), "configured": muse_client.configured()}

async def run_task(ctx: dict, message: str) -> dict:
    status = await budget_status(ctx)
    if status["remaining_eur"] <= 0:
        raise HTTPException(402, "Muse agent test budget cap reached. No further spend.")
    if status["your_tasks"] >= status["your_task_cap"]:
        raise HTTPException(429, "Your Muse agent test task cap is reached.")
    model = route(message)
    result = await muse_client.chat(model, [{"role": "system", "content": SYSTEM},
                                            {"role": "user", "content": message[:8000]}], tools=TOOLS)
    await db.muse_agent_usage.insert_one({"id": new_id(), "workspace_id": ctx["workspace_id"], "user_id": ctx["user_id"],
                                          "model": model, "cost_eur": result["cost_eur"], "usage": result["usage"],
                                          "created_at": now_iso()})
    msg = result["message"]; pending = []
    for call in msg.get("tool_calls") or []:
        fn = (call.get("function") or {}); name = fn.get("name", "")
        try: args = json.loads(fn.get("arguments") or "{}")
        except ValueError: args = {}
        if needs_approval(name):
            action = {"id": new_id(), "workspace_id": ctx["workspace_id"], "user_id": ctx["user_id"], "tool": name,
                      "args": args, "status": "pending_approval", "created_at": now_iso()}
            await db.muse_agent_actions.insert_one(dict(action)); pending.append(action)
    await audit(ctx, "muse_agent.task", "muse_agent", "", {"model": model, "cost_eur": result["cost_eur"]})
    return {"reply": msg.get("content") or "", "model": model, "cost_eur": result["cost_eur"],
            "pending_approvals": pending, "budget": await budget_status(ctx)}

async def decide(ctx: dict, action_id: str, approve: bool) -> dict:
    action = await db.muse_agent_actions.find_one(
        {"id": action_id, "workspace_id": ctx["workspace_id"], "user_id": ctx["user_id"]}, {"_id": 0})
    if not action:
        raise HTTPException(404, "Approval not found")
    if action["status"] != "pending_approval":
        raise HTTPException(409, f"Already {action['status']}; declined/approved actions are never retried.")
    status = "approved" if approve else "declined"
    await db.muse_agent_actions.update_one({"id": action_id}, {"$set": {"status": status, "decided_at": now_iso()}})
    draft = None
    if approve and action["tool"] == "draft_post":
        draft = {"id": new_id(), "workspace_id": ctx["workspace_id"], "user_id": ctx["user_id"],
                 "text": (action["args"].get("text") or "")[:4000], "status": "draft", "created_at": now_iso()}
        await db.muse_agent_drafts.insert_one(dict(draft))  # internal only; publishing stays in existing Postry flow
    await audit(ctx, f"muse_agent.{status}", "muse_agent_action", action_id, {"tool": action["tool"]})
    return {"status": status, "draft": draft, "published": False}
