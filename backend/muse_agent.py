"""Postry Agent (Muse): plan-gated, approval-gated, real Postry drafts/calendar.

Harmonised stack: Muse plans/drafts here, Gemini writes/images (ai.py),
Grok runs account automation (grok_client.py). One user-facing agent.
Approved draft_post/schedule_post write into db.posts (the real
drafts/calendar collection), never publish. Declined = never retried.
"""
import json
from fastapi import HTTPException
import muse_client
from core import audit, db, new_id, now_iso
from muse_budget import cap_eur, needs_approval, route

TOOLS = [
 {"type":"function","function":{"name":"draft_post",
   "description":"Propose a Postry draft (saved to Drafts after user approval). Never publishes.",
   "parameters":{"type":"object","properties":{"text":{"type":"string"},
     "platform":{"type":"string","description":"e.g. linkedin, instagram, x (optional)"}},
     "required":["text"]}}},
 {"type":"function","function":{"name":"schedule_post",
   "description":"Propose scheduling a post in the Postry calendar after user approval. Never publishes now.",
   "parameters":{"type":"object","properties":{"text":{"type":"string"},
     "platform":{"type":"string"},"scheduled_at":{"type":"string","description":"ISO datetime"}},
     "required":["text","scheduled_at"]}}},
]
SYSTEM = ("You are Postry Agent. Help plan and draft social content using the workspace "
  "brand voice and recent posts when given. You may propose draft_post or schedule_post, "
  "but nothing is created, scheduled, sent or published without explicit user approval. "
  "Never claim you published.")

async def _plan(ctx):
    try:
        from admin import bypasses_plan_gates
        if bypasses_plan_gates(ctx): return None  # admin: no plan gate
    except Exception: pass
    try:
        from plans import plan as plan_of_key
        from routes.billing import plan_of
        return plan_of_key(await plan_of(ctx["workspace_id"]))
    except Exception:
        return None

async def budget_status(ctx: dict) -> dict:
    """Plan entitlement from the shared ledger (no customer test caps).
    cap_eur is an ops-only emergency ceiling, never a customer budget."""
    import usage_ledger
    state = await usage_ledger.workspace_state(ctx["workspace_id"])
    p = state["plan"]
    used_turns = await usage_ledger.used(ctx["workspace_id"], "assist_turns", state["on_trial"])
    used_credits = await usage_ledger.used(ctx["workspace_id"], "ai_credits", state["on_trial"])
    return {"plan": p.get("key"), "plan_name": p.get("name"),
      "on_trial": state["on_trial"],
      "assist_turns_used": used_turns,
      "assist_turns_limit": state["limits"]["assist_turns"],
      "ai_credits_used": used_credits,
      "ai_credits_limit": state["limits"]["ai_credits"],
      "configured": muse_client.configured()}


async def history(ctx: dict) -> list:
    items = await db.muse_agent_messages.find(
        {"workspace_id":ctx["workspace_id"],"user_id":ctx["user_id"]},
        {"_id":0}).sort("created_at",-1).to_list(30)
    return list(reversed(items))

async def _context(ctx) -> str:
    parts=[]
    try:
        import ai
        v = await ai.voice_text(ctx["workspace_id"])
        if v.strip(" ."): parts.append("Brand voice: "+v[:1200])
    except Exception: pass
    try:
        recent = await db.posts.find({"workspace_id":ctx["workspace_id"],
          "status":{"$in":["published","scheduled","draft"]}},
          {"_id":0,"caption":1,"status":1}).sort("updated_at",-1).to_list(5)
        if recent: parts.append("Recent posts:\n"+"\n".join(
            f"- [{p.get('status')}] {(p.get('caption') or '')[:200]}" for p in recent))
        chans = await db.channels.find({"workspace_id":ctx["workspace_id"],
          "status":{"$nin":["disconnected","paused"]}},
          {"_id":0,"platform":1}).to_list(10)
        if chans: parts.append("Connected platforms: "+", ".join(
            sorted({c.get("platform","") for c in chans if c.get("platform")})))
    except Exception: pass
    return "\n\n".join(parts)

async def run_task(ctx: dict, message: str) -> dict:
    # Ops emergency ceiling only (env AGENT_OPS_CAP_EUR, default off).
    if cap_eur() > 0:
        agg = await db.usage_ledger.aggregate(
            [{"$match": {"provider": "muse", "status": "settled"}},
             {"$group": {"_id": None, "spent": {"$sum": "$cost_eur"}}}]).to_list(1)
        if (agg[0]["spent"] if agg else 0) >= cap_eur():
            raise HTTPException(503, "Postry Agent is temporarily unavailable. Try again later.")
    import usage_ledger
    from admin import bypasses_plan_gates
    admin = bypasses_plan_gates(ctx)
    # Shared pools: 1 Assist turn + weighted AI credits, reserved atomically.
    turn_entry = await usage_ledger.reserve_for(
        ctx, "assist_turns", "agent.task", provider="muse", amount=1, admin=admin)
    try:
        credit_entry = await usage_ledger.reserve_for(
            ctx, "ai_credits", "agent.task", provider="muse", admin=admin)
    except Exception:
        await usage_ledger.release(turn_entry)
        raise
    past = await history(ctx)
    msgs=[{"role":"system","content":SYSTEM+"\n\n"+await _context(ctx)}]
    for m in past[-8:]:
        msgs.append({"role":"user" if m["role"]=="user" else "assistant","content":m["text"][:2000]})
    msgs.append({"role":"user","content":message[:8000]})
    model = route(message)
    try:
        result = await muse_client.chat(model, msgs, tools=TOOLS)
    except Exception:
        await usage_ledger.release(turn_entry)
        await usage_ledger.release(credit_entry)
        raise
    await usage_ledger.settle(turn_entry, cost_eur=result["cost_eur"], model=result.get("model") or model)
    await usage_ledger.settle(credit_entry, cost_eur=result["cost_eur"], model=result.get("model") or model)
    used = result.get("model") or model
    await db.muse_agent_usage.insert_one({"id":new_id(),"workspace_id":ctx["workspace_id"],
      "user_id":ctx["user_id"],"model":used,"cost_eur":result["cost_eur"],
      "usage":result["usage"],"created_at":now_iso()})
    msg=result["message"]; pending=[]
    for call in msg.get("tool_calls") or []:
        fn=(call.get("function") or {}); name=fn.get("name","")
        try: args=json.loads(fn.get("arguments") or "{}")
        except ValueError: args={}
        if needs_approval(name):
            action={"id":new_id(),"workspace_id":ctx["workspace_id"],"user_id":ctx["user_id"],
              "tool":name,"args":args,"status":"pending_approval","created_at":now_iso()}
            await db.muse_agent_actions.insert_one(dict(action)); pending.append(action)
    reply = msg.get("content") or ""
    for role,text in (("user",message),("agent",reply)):
        await db.muse_agent_messages.insert_one({"id":new_id(),
          "workspace_id":ctx["workspace_id"],"user_id":ctx["user_id"],"role":role,
          "text":text,"model":used if role=="agent" else None,
          "cost_eur":result["cost_eur"] if role=="agent" else None,
          "created_at":now_iso()})
    await audit(ctx,"muse_agent.task","muse_agent","",{"model":used,"cost_eur":result["cost_eur"]})
    return {"reply":reply,"model":used,"cost_eur":result["cost_eur"],
            "pending_approvals":pending,"budget":await budget_status(ctx)}

async def decide(ctx: dict, action_id: str, approve: bool) -> dict:
    action = await db.muse_agent_actions.find_one(
        {"id":action_id,"workspace_id":ctx["workspace_id"],"user_id":ctx["user_id"]},{"_id":0})
    if not action: raise HTTPException(404,"Approval not found")
    if action["status"] != "pending_approval":
        raise HTTPException(409,"Already decided; declined/approved actions are never retried.")
    status = "approved" if approve else "declined"
    await db.muse_agent_actions.update_one({"id":action_id},
        {"$set":{"status":status,"decided_at":now_iso()}})
    post=None
    if approve and action["tool"] in ("draft_post","schedule_post"):
        args=action.get("args") or {}
        platform=(args.get("platform") or "").strip().lower()
        channels=[]
        if platform:
            channels=[c["id"] for c in await db.channels.find(
              {"workspace_id":ctx["workspace_id"],"platform":platform,
               "status":{"$nin":["disconnected","paused"]}},{"_id":0,"id":1}).to_list(5)]
        sched = args.get("scheduled_at") if action["tool"]=="schedule_post" else None
        # Real Postry post document: appears in Drafts / Calendar. Never published here.
        post={"id":new_id(),"workspace_id":ctx["workspace_id"],
          "caption":(args.get("text") or "")[:4000],"platform_captions":{},
          "channel_ids":channels,"media_ids":[],
          "status":"scheduled" if sched else "draft",
          "scheduled_at":sched,"timezone":"UTC","suggested_at":sched,
          "angle":"","review":"pending","batch_id":None,"deliveries":[],
          "engagement":None,"source":"muse_agent","is_sample":False,
          "created_by":ctx["user_id"],"created_at":now_iso(),"updated_at":now_iso()}
        await db.posts.insert_one(dict(post))
    await audit(ctx,f"muse_agent.{status}","muse_agent_action",action_id,{"tool":action["tool"]})
    return {"status":status,"draft":post,"post":post,"published":False}
