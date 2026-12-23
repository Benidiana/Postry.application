"""Queue standalone removed; queue lives inside Publishing Studio."""
import pathlib
ROOT = pathlib.Path(__file__).resolve().parents[2]
def read(p): return (ROOT / p).read_text()
def test_no_standalone_queue_nav_or_route():
    side = read("frontend/src/components/shell/Sidebar.jsx")
    assert 'label: "Queue"' not in side and '"/queue"' not in side
    app = read("frontend/src/App.js")
    assert 'import Queue' not in app
    assert '<Navigate to="/studio?queue=1" replace />' in app
    stub = read("frontend/src/pages/Queue.jsx")
    assert "studio?queue=1" in stub and "Reorder" not in stub
def test_queue_inside_studio():
    s = read("frontend/src/pages/Studio.jsx")
    assert 'data-testid="studio-queue-toggle"' in s
    assert 'data-testid="studio-queue-panel"' in s
    assert 'usePosts("status=scheduled,publishing")' in s
    assert "/queue/reorder" in s and "queue-reschedule-" in s
    assert 'params.get("queue") === "1"' in s
    assert 'nav("/queue")' not in s
def test_welcome_copy():
    assert "Calendar, Queue & Publishing Studio" not in read("frontend/public/welcome.html")
