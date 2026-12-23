"""Reply threads + Comment moderation merged: one Engage page, comments only, no DMs."""
import pathlib, re
ROOT = pathlib.Path(__file__).resolve().parents[2]
def read(p): return (ROOT / p).read_text()

def test_one_engage_nav_and_routes():
    s = read("frontend/src/components/shell/Sidebar.jsx")
    assert '"Comments & replies"' in s and '"/engage"' in s
    for gone in ("Reply threads", "Comment moderation", '"/inbox"', '"/community"'):
        assert gone not in s, gone
    app = read("frontend/src/App.js")
    assert 'import Engage from "@/pages/Engage"' in app
    assert '<Route path="/engage" element={<Engage />} />' in app
    assert '<Route path="/inbox" element={<Navigate to="/engage" replace />} />' in app
    assert '<Route path="/community" element={<Navigate to="/engage" replace />} />' in app
    assert "pages/Inbox" not in app and "pages/Community" not in app
    for stub in ("frontend/src/pages/Inbox.jsx", "frontend/src/pages/Community.jsx"):
        assert 'Navigate to="/engage"' in read(stub)

def test_approve_hide_flag_reply_same_page():
    e = read("frontend/src/pages/Engage.jsx")
    for needle in ('data-testid="engage-page"', 'data-testid="engage-comments"',
                   'data-testid="engage-threads"', "community-approve-", "Approve",
                   "community-hide-", "Hide", "community-flag-", "Flag",
                   "community-reply-", "community-ai-reply-", "community-bulk-approve",
                   'api.patch(`/comments/${c.id}`', 'api.post(`/comments/${c.id}/reply`',
                   'api.post("/comments/bulk"', 'api.get(`/conversations/${selected}`',
                   'api.post(`/conversations/${conv.id}/messages`', "Comment threads"):
        assert needle in e, needle

def test_comments_only_no_dm_replying():
    e = read("frontend/src/pages/Engage.jsx")
    # The only DM mention is the explicit statement that there is none.
    assert "never DMs" in e and "no DM replying" in e
    body = e.replace("never DMs", "").replace("no DM replying", "")
    assert not re.search(r"\bDMs?\b", body)
    assert "direct message" not in body.lower().replace(
        "nothing here sends a direct message", "")
    for gone in ("Reply threads", "Comment moderation",
                 "live in Comment moderation", "live in Reply threads"):
        assert gone not in e, gone
    assert "Public replies & Community" not in read("frontend/public/welcome.html")
    assert "Comments & replies in one place" in read("frontend/public/welcome.html")
