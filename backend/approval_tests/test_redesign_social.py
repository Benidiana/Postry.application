"""Social-mature grouped redesign: existing features, grouped nav, no slop colours."""
import pathlib
ROOT = pathlib.Path(__file__).resolve().parents[2]
def read(p): return (ROOT / p).read_text()

def test_grouped_nav_existing_labels_routes():
    s = read("frontend/src/components/shell/Sidebar.jsx")
    for g in ('"Create"', '"Plan"', '"Engage"', '"Automate"', '"Library"', '"Settings"'):
        assert g in s
    for label in ("Home","Publishing Studio","Writer weekly drafts","Repurpose",
                  "Calendar","Queue","Approvals","Reply threads","Comment moderation",
                  "Social Feed","Postry Agent","Account automation","Viral references",
                  "Brand Voice","Content Library","Social connections","Workspace settings",
                  "Plan & billing","Licenses"):
        assert label in s, label
    for route in ("/home","/studio","/weekly","/repurpose","/calendar","/queue",
                  "/approvals","/inbox","/community","/feed","/agent","/accounts","/viral",
                  "/voice","/library","/channels","/settings","/billing","/licenses"):
        assert f'"{route}"' in s, route

def test_mature_social_tokens_no_slop():
    t = read("frontend/src/design-tokens.css")
    assert "--platform-instagram:#e1306c" in t and "--postry-brand:#6e56cf" in t
    for banned in ("Instrument Serif", "#c9a35c", "#3f8f56", "linear-gradient"):
        assert banned not in t, banned
    assert "font-style: normal" in read("frontend/src/workspace.css")

def test_agent_markdown_and_marketing_copy():
    a = read("frontend/src/pages/Agent.jsx")
    assert "function Markdown" in a and "Turn into draft" in a
    w = read("frontend/public/welcome.html")
    assert "account assistant" not in w.lower()
    assert "500 Agent turns" in w and "across your accounts" in w

def test_agent_figure_animated_states():
    a = read("frontend/src/pages/Agent.jsx")
    assert "function AgentFigure" in a
    for state in ('"idle"', '"thinking"', '"discovery"', '"working"', '"typing"'):
        assert state in a, state
    for label in ("Thinking", "Found it", "Working on it", "Writing your reply"):
        assert label in a, label
    # Simple innocent original: one soft form, few colours, no fur/teddy/rubber
    assert "simple, innocent, original" in a and "pa-bob" in a
    # Richer UX: look-around thinking, discovery dance, scanning typing
    for anim in ("pa-look-around", "pa-dance", "pa-celebrate-l", "pa-shuffle-l",
                 "pa-sparkle", "pa-typing-scan", "pa-work-groove", "pa-eyes-happy"):
        assert anim in a, anim
    assert "#6e56cf" in a and "#ece5ff" in a
    for gone in ("teddy", "fur coat", "pa-fur", "pa-earwig", "pa-antenna", "#e1306c", "#2563eb"):
        assert gone not in a.split("const PHASES")[0], gone
    assert "prefers-reduced-motion" in a
    assert 'data-testid="agent-figure"' in a
    for banned in ("font-style: italic", "#c9a35c", "linear-gradient"):
        assert banned not in a, banned

def test_matches_approved_grouped_screenshot():
    s = read("frontend/src/components/shell/Sidebar.jsx")
    # Deep ink-violet sidebar panel, light text, coral badges (not light shell)
    assert "bg-[#1d1830]" in s and "text-[#c9c4dd]" in s and "bg-[#ff5c7a]" in s
    assert 'tone="dark"' in s
    t = read("frontend/src/design-tokens.css")
    assert "--postry-paper:#f3f2f7" in t and "--postry-sidebar:#1d1830" in t
    w = read("frontend/src/workspace.css")
    assert "border-radius: 18px" in w and "border-radius: 12px" in w
    assert "border-radius: 999px" not in w

def test_exact_grouped_design_all_pages_topbar():
    root = pathlib.Path(__file__).resolve().parents[2]
    shell = (root / "frontend/src/components/shell/AppShell.jsx").read_text()
    css = (root / "frontend/src/workspace.css").read_text()
    # Top bar exactly as pictured
    assert 'w-[260px]' in shell and 'bg-[#1d1830]' in shell
    assert 'h-[52px]' in shell and 'bg-[#f8f7fb]' in shell and 'w-[300px]' in shell
    assert 'font-serif' not in shell and 'italic' not in shell
    assert 'unlimited AI' not in shell
    # Every inner feature inherits the pictured design layer
    for needle in ["EXACT APPROVED GROUPED DESIGN", "body.ws main h1", "body.ws main table",
                   "body.ws main .chip[data-active", "body.ws main textarea",
                   'body.ws [role="dialog"]', "body.ws main [role=\"switch\"]",
                   "#f3f2f7", "border-radius:18px", "min-height:40px"]:
        assert needle in css, needle


def test_no_standalone_ai_writer_improve_in_studio():
    s = read("frontend/src/components/shell/Sidebar.jsx")
    assert "AI Writer" not in s and '"/writer"' not in s
    app = read("frontend/src/App.js")
    assert 'pages/Writer' not in app
    assert '<Route path="/writer" element={<Navigate to="/studio" replace />} />' in app
    studio = read("frontend/src/pages/Studio.jsx")
    assert 'nav("/writer")' not in studio and "AI Writer" not in studio.replace("no standalone\n// AI Writer page", "")
    for needle in ('data-testid="studio-improve-toggle"', 'data-testid="studio-improve-panel"',
                   '"/ai/write/stream"', '"/ai/variants"', "IMPROVE_ACTIONS",
                   '"polish"', '"rewrite"', '"shorten"', '"expand"', '"hook"',
                   'data-testid="studio-improve-undo"', 'data-testid="studio-improve-instruction"'):
        assert needle in studio, needle
    writer = read("frontend/src/pages/Writer.jsx")
    assert 'Navigate to="/studio"' in writer and "writer-page" not in writer
    assert "AI Writer" not in read("frontend/public/welcome.html")
    assert "AI Writer" not in read("frontend/src/pages/Weekly.jsx")
