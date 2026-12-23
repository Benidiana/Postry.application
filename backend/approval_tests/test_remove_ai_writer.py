"""AI Writer removed as standalone; Improve lives inside Publishing Studio."""
import pathlib
ROOT = pathlib.Path(__file__).resolve().parents[2]
def read(p): return (ROOT / p).read_text()

def test_no_standalone_ai_writer():
    s = read("frontend/src/components/shell/Sidebar.jsx")
    assert "AI Writer" not in s and '"/writer"' not in s
    app = read("frontend/src/App.js")
    assert "pages/Writer" not in app
    assert '<Route path="/writer" element={<Navigate to="/studio" replace />} />' in app
    assert 'Navigate to="/studio"' in read("frontend/src/pages/Writer.jsx")

def test_improve_inside_publishing_studio():
    studio = read("frontend/src/pages/Studio.jsx")
    assert 'nav("/writer")' not in studio
    for needle in ('data-testid="studio-improve-toggle"', 'data-testid="studio-improve-panel"',
                   '"/ai/write/stream"', '"/ai/variants"', "IMPROVE_ACTIONS",
                   '"polish"', '"rewrite"', '"shorten"', '"expand"', '"hook"',
                   'data-testid="studio-improve-undo"', 'data-testid="studio-improve-instruction"',
                   "use_voice: true"):
        assert needle in studio, needle

def test_marketing_and_weekly_copy_swept():
    assert "AI Writer" not in read("frontend/public/welcome.html")
    assert "Improve in Publishing Studio" in read("frontend/public/welcome.html")
    assert "AI Writer" not in read("frontend/src/pages/Weekly.jsx")
