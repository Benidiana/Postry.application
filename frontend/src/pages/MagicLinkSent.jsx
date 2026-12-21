import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { cn } from "@/lib/utils";
import PostryLogo from "@/components/brand/PostryLogo";
import "@/magic-link.css";

const TOTAL = 30;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function formatClock(s) {
  const n = Math.max(0, s);
  return `0:${String(n).padStart(2, "0")}`;
}

export default function MagicLinkSent() {
  const [params] = useSearchParams();
  const initial = params.get("email") || "you@studio.com";
  const [email, setEmail] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const [editing, setEditing] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [left, setLeft] = useState(TOTAL);
  const [toast, setToast] = useState("");
  const [playKey, setPlayKey] = useState(0);
  const editRef = useRef(null);
  const inputRef = useRef(null);
  const toastTimer = useRef(null);
  const tickRef = useRef(null);

  const ready = left <= 0;
  const ringOffset = ((TOTAL - Math.max(0, left)) / TOTAL) * 100.53;

  function replay() {
    setPlayKey((k) => k + 1);
  }

  function showToast(msg) {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 2600);
  }

  function startClock() {
    clearInterval(tickRef.current);
    setLeft(TOTAL);
    tickRef.current = setInterval(() => {
      setLeft((s) => {
        if (s <= 1) {
          clearInterval(tickRef.current);
          return 0;
        }
        return s - 1;
      });
    }, 1000);
  }

  function resend(to = email) {
    replay();
    startClock();
    showToast(`New link sent to ${to}`);
  }

  function beginEdit() {
    setDraft(email);
    setInvalid(false);
    setEditing(true);
  }

  const cancelEdit = useCallback(() => {
    setEditing(false);
    setInvalid(false);
    setDraft(email);
    requestAnimationFrame(() => editRef.current?.focus());
  }, [email]);

  function saveEdit(e) {
    e?.preventDefault();
    const next = draft.trim();
    if (!EMAIL_RE.test(next)) {
      setInvalid(true);
      return;
    }
    setEmail(next);
    setEditing(false);
    setInvalid(false);
    resend(next);
    requestAnimationFrame(() => editRef.current?.focus());
  }

  useEffect(() => {
    startClock();
    replay();
    return () => {
      clearInterval(tickRef.current);
      clearTimeout(toastTimer.current);
    };
  }, []);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  useEffect(() => {
    if (!editing) return undefined;
    const onKey = (ev) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        cancelEdit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editing, email, draft, cancelEdit]);

  return (
    <div className="mls">
      <header className="mls-header">
        <a className="mls-brand" href="/welcome.html" aria-label="Postry home">
          <PostryLogo variant="lockup" tone="light" size={32} decorative />
        </a>
        <nav className="mls-nav" aria-label="Primary">
          <a href="/welcome.html#pricing">Pricing</a>
          <a href="/welcome.html#radar">Radar</a>
          <Link to="/legal#privacy">Privacy</Link>
        </nav>
      </header>

      <main className="mls-main">
        <button
          key={playKey}
          type="button"
          className="mls-stage play"
          aria-label="Replay the envelope animation"
          data-testid="magic-link-stage"
          onClick={replay}
        >
          <span className="mls-note" aria-hidden="true">sealed &amp; sent! ↘</span>
          <svg className="mls-trail" viewBox="0 0 220 120" aria-hidden="true">
            <path d="M8 96 C 48 40, 90 28, 130 48 S 190 20, 212 12" />
          </svg>
          <span className="mls-sun" aria-hidden="true" />
          <div className="mls-env-wrap" aria-hidden="true">
            <div className="mls-back" />
            <div className="mls-flap" />
            <div className="mls-letter">
              <div className="mls-skel" />
              <div className="mls-skel" />
              <div className="mls-skel" />
              <span className="mls-cta-pill">Open Postry</span>
            </div>
            <div className="mls-pocket" />
            <div className="mls-stamp">
              SENT
              <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" style={{ display: "block", margin: "4px auto 0" }}>
                <path fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" d="M5 12.5l4.2 4.2L19 7" />
              </svg>
            </div>
          </div>
          <span className="mls-replay-hint" aria-hidden="true">tap to send again</span>
        </button>

        <section className="mls-copy" aria-labelledby="mls-title">
          <p className="mls-eyebrow">
            <span className="mls-dot" aria-hidden="true" />
            Link sent · expires in 15 min
          </p>
          <h1 id="mls-title">
            Check your
            <br />
            inbox<span className="stop">.</span>
          </h1>
          <p className="mls-lede">
            We emailed a one-tap sign-in link. Open it on this device and you’ll land in your Postry workspace — no password to remember.
          </p>

          <div className={cn("mls-who", editing && "editing")}>
            {!editing ? (
              <div className="mls-chip">
                <b data-testid="magic-link-email">{email}</b>
                <button
                  type="button"
                  ref={editRef}
                  aria-label="Edit email address"
                  data-testid="magic-link-edit"
                  onClick={beginEdit}
                >
                  Edit
                </button>
              </div>
            ) : (
              <form
                className={cn("mls-form", invalid && "bad")}
                onSubmit={saveEdit}
                noValidate
              >
                <input
                  ref={inputRef}
                  type="email"
                  name="email"
                  autoComplete="email"
                  aria-label="Email address"
                  aria-invalid={invalid || undefined}
                  value={draft}
                  data-testid="magic-link-email-input"
                  onChange={(e) => {
                    setDraft(e.target.value);
                    setInvalid(false);
                  }}
                />
                <button type="submit" data-testid="magic-link-send">Send link</button>
              </form>
            )}
          </div>

          <div className="mls-apps" role="group" aria-label="Open your mail app">
            <a className="mls-app" href="https://mail.google.com" target="_blank" rel="noreferrer">
              <strong>Gmail</strong>
              <span>Open in browser</span>
            </a>
            <a className="mls-app" href="https://outlook.live.com/mail/" target="_blank" rel="noreferrer">
              <strong>Outlook</strong>
              <span>Open in browser</span>
            </a>
            <a className="mls-app" href="mailto:">
              <strong>Default app</strong>
              <span>On this device</span>
            </a>
          </div>

          <div className={cn("mls-resend", ready && "ready")} data-testid="magic-link-resend">
            <div className="mls-wait">
              <svg className="mls-ring" viewBox="0 0 36 36" aria-hidden="true">
                <circle className="bg" cx="18" cy="18" r="16" />
                <circle className="fg" cx="18" cy="18" r="16" style={{ strokeDashoffset: ringOffset }} />
              </svg>
              <p>
                <em>Didn’t arrive?</em> You can resend in {formatClock(left)}
              </p>
            </div>
            <button
              type="button"
              className="mls-resend-btn"
              data-testid="magic-link-resend-btn"
              onClick={() => resend()}
            >
              Resend link
            </button>
          </div>

          <div className="mls-fine">
            <span>Check spam if nothing shows in a minute.</span>
            <Link to="/sign-in">Use a password instead</Link>
            <span>Designed using <a href="https://www.designlounge.live">Design Lounge</a></span>
          </div>
        </section>
      </main>

      <div className={cn("mls-toast", toast && "on")} role="status" aria-live="polite">
        <i aria-hidden="true">
          <svg viewBox="0 0 24 24" width="12" height="12">
            <path fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" d="M5 12.5l4.2 4.2L19 7" />
          </svg>
        </i>
        {toast}
      </div>
    </div>
  );
}
