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

def test_model_fallback_and_base_normalisation():
    # Stub httpx/fastapi if absent so pure helpers import anywhere.
    import types
    for name in ("httpx", "fastapi"):
        if name not in sys.modules:
            try:
                __import__(name)
            except ImportError:
                mod = types.ModuleType(name)
                if name == "fastapi":
                    mod.HTTPException = type("HTTPException", (Exception,), {})
                else:
                    mod.AsyncClient = object
                    mod.HTTPError = type("HTTPError", (Exception,), {})
                    mod.Response = object
                sys.modules[name] = mod
    from muse_client import base_url, choose_model
    assert choose_model("muse-spark-1.3", ["muse-ember-1.1"]) == "muse-ember-1.1"
    assert choose_model("muse-spark-1.3", ["muse-spark-1.2", "muse-ember-1.1"]) == "muse-spark-1.2"
    assert choose_model("muse-spark-1.3", ["muse-spark-1.3"]) == "muse-spark-1.3"
    assert choose_model("muse-spark-1.3", []) is None
    os.environ["MODEL_API_BASE"] = "https://api.meta.ai/v1/chat/completions"
    assert base_url() == "https://api.meta.ai/v1"
    os.environ["MODEL_API_BASE"] = "https://api.meta.ai"
    assert base_url() == "https://api.meta.ai/v1"
    del os.environ["MODEL_API_BASE"]
    assert base_url() == "https://api.meta.ai/v1"

def test_model_ids_shapes_and_env_cleaning():
    from muse_client import _clean, model_ids
    assert model_ids({"data": [{"id": "muse-spark-1.3"}]}) == ["muse-spark-1.3"]
    assert model_ids({"models": [{"name": "muse-ember-1.1"}]}) == ["muse-ember-1.1"]
    assert model_ids([{"model": "sam-3.1"}, "muse-image-1.0", {}]) == ["sam-3.1", "muse-image-1.0"]
    assert model_ids({"data": []}) == [] and model_ids(None) == []
    assert _clean('  "LLM_1_secret" ') == "LLM_1_secret"
    assert _clean(" 'https://api.meta.ai/v1' ") == "https://api.meta.ai/v1"
