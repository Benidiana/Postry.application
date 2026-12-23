"""Agent figure floating overlay top centre, name/status pill below it.

Beni, 23 Dec 2026 (screenshots): like Muse, the figure floats on top
centre over the chat, with a white pill under it carrying the name and
the status ("Checking…") — not beside the writing, not in-flow.
Original Postry character, not a copy of Muse's figure.
"""
import pathlib
ROOT = pathlib.Path(__file__).resolve().parents[2]
def read(p): return (ROOT / p).read_text()

def test_figure_floating_overlay_top_centre_pill():
    a = read("frontend/src/pages/Agent.jsx")
    # Exactly one figure on the page: the floating top-centre overlay
    assert a.count("<AgentFigure") == 1
    assert 'data-testid="agent-stage"' in a
    assert 'data-testid="agent-pill"' in a
    assert 'data-testid="agent-status"' in a
    # Overlay, not in-flow: chat column is the positioning context and
    # the stage floats centred over it without blocking clicks
    assert 'className="relative flex min-w-0 flex-1 flex-col"' in a
    stage_open = a.split('data-testid="agent-stage"')[0][-260:]
    for cls in ("absolute", "left-1/2", "-translate-x-1/2", "top-3",
                "z-20", "pointer-events-none", "flex-col items-center"):
        assert cls in stage_open, cls
    assert "shrink-0 flex-col items-center" not in a
    # Figure above the pill; pill carries name first, status below it
    stage = a.split('data-testid="agent-stage"')[1].split('data-testid="agent-thread"')[0]
    assert stage.index("<AgentFigure") < stage.index('data-testid="agent-pill"')
    pill = stage.split('data-testid="agent-pill"')[1]
    assert pill.index("Postry Agent") < pill.index('data-testid="agent-status"')
    # Pill look from the screenshots: white, big radius, shadow, tucked
    # up under the figure's feet
    pill_open = stage.split('data-testid="agent-pill"')[0][-320:]
    for cls in ("-mt-1", "rounded-[24px]", "bg-white", "shadow-"):
        assert cls in pill_open, cls
    # Status in the pill carries Ready plus every phase label
    for label in ("Ready", "Thinking", "Found it", "Working on it",
                  "Writing your reply"):
        assert label in a, label
    # Figure grows while working / on the empty state, rests smaller
    assert "send.isPending || !turns.length ? 150 : 96" in a
    # Thread clears the floating overlay
    assert "pt-[196px]" in a
    # No figure beside the writing: no inline working row, no message
    # avatar, no header/rail figure
    assert "agent-working" not in a
    assert "size={30}" not in a and "size={36}" not in a and "size={104}" not in a
    # Sitting with a laptop, typing effect: laptop in lap, paws tap the
    # keys in turn, screen lines fill, cursor blinks
    for part in ("pa-laptop", "pa-paw-l", "pa-paw-r", "pa-key-tap",
                 "pa-screen-line", "pa-line-type", "pa-cursor",
                 "pa-cursor-blink", "pa-key"):
        assert part in a, part
    # Animated states unchanged: look-around, discovery dance, scan typing
    for anim in ("pa-look-around", "pa-dance", "pa-typing-scan", "pa-work-groove",
                 "pa-float", "pa-jump", "pa-type-l", "pa-type-r", "pa-chin",
                 "pa-cup-l", "pa-progress", "cubic-bezier(.34,1.56,.64,1)"):
        assert anim in a, anim
    assert "prefers-reduced-motion" in a
    for banned in ("font-style: italic", "#c9a35c", "linear-gradient", "teddy", "pa-antenna"):
        assert banned not in a.split("const PHASES")[0], banned
