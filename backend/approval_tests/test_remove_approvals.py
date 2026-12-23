"""Approvals standalone removed; tick toggle + review inside Studio."""
import pathlib
ROOT = pathlib.Path(__file__).resolve().parents[2]
def read(p): return (ROOT / p).read_text()
def test_no_standalone_approvals_nav_or_route():
    side = read("frontend/src/components/shell/Sidebar.jsx")
    assert 'label: "Approvals"' not in side and '"/approvals"' not in side
    app = read("frontend/src/App.js")
    assert 'import Approvals' not in app
    assert '<Navigate to="/studio?approvals=1" replace />' in app
    stub = read("frontend/src/pages/Approvals.jsx")
    assert "studio?approvals=1" in stub and "pending_approval" not in stub
def test_tick_toggle_and_review_inside_studio():
    s = read("frontend/src/pages/Studio.jsx")
    assert 'data-testid="studio-approvals-button"' in s
    assert 'data-testid="studio-approvals-panel"' in s
    assert 'data-testid="studio-approvals-toggle"' in s and 'type="checkbox"' in s
    assert 'api.patch("/workspace", { approvals_required: on })' in s
    assert 'usePosts("status=pending_approval")' in s
    assert "/approve`" in s and "/request-changes" in s
    assert 'params.get("approvals") === "1"' in s
    assert 'nav("/approvals")' not in s
def test_settings_duplicate_toggle_removed():
    s = read("frontend/src/pages/Settings.jsx")
    assert "approvals_required" not in s and "settings-approvals" not in s
