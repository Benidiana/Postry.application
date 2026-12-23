"""Pure routing/cost rules for Postry Agent. No I/O, unit-testable."""
import os

# USD per 1M tokens (Meta Model API standard mode, checked 2026-12-22).
PRICES = {
    "muse-ember-1.1": {"input": 0.07, "cached": 0.002, "output": 0.35},
    "muse-ember-1.0": {"input": 0.10, "cached": 0.002, "output": 0.50},
    "muse-spark-1.3": {"input": 1.25, "cached": 0.15, "output": 4.25},
}
EMBER, SPARK = "muse-ember-1.1", "muse-spark-1.3"
WRITE_TOOLS = {"draft_post", "schedule_post", "publish_post", "send_message", "spend"}

def cap_eur() -> float:
    """OPS emergency ceiling across all workspaces (env, default off=0).
    NOT a customer entitlement: customers are governed by plan Assist
    turns in usage_ledger. Never shown as a customer budget."""
    try: return max(0.0, float(os.environ.get("AGENT_OPS_CAP_EUR", "0")))
    except ValueError: return 0.0

def route(message: str) -> str:
    """Ember for short/simple, Spark default for real agent work. Wonder off in test."""
    text = (message or "").strip()
    simple = len(text) <= 80 and not any(k in text.lower() for k in
        ("draft", "schedule", "publish", "plan", "create", "write", "post", "campaign"))
    return EMBER if simple else SPARK

def cost_eur(model: str, input_tokens: int, output_tokens: int, cached_tokens: int = 0) -> float:
    p = PRICES.get(model, PRICES[SPARK])
    fresh = max(0, input_tokens - cached_tokens)
    usd = (fresh * p["input"] + cached_tokens * p["cached"] + output_tokens * p["output"]) / 1_000_000
    # Conservative: count $1 as €1 so cost is never understated by FX.
    return round(usd, 6)

def needs_approval(tool: str) -> bool:
    return tool in WRITE_TOOLS
