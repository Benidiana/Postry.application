import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from muse_budget import EMBER, SPARK, cap_eur, cost_eur, needs_approval, route

def test_router_ember_simple_spark_agent():
    assert route("hi") == EMBER
    assert route("Draft a post and plan my week") == SPARK

def test_cost_and_cap():
    assert cap_eur() == 30.0
    assert cost_eur(SPARK, 50_000, 10_000) == 0.105
    assert cost_eur(EMBER, 50_000, 10_000) < 0.01

def test_approval_gates():
    assert needs_approval("draft_post") and needs_approval("publish_post")
    assert not needs_approval("read_workspace")
