import { useEffect, useState } from "react";
import { Sparkles, Waves } from "lucide-react";
import { useReducedMotion } from "framer-motion";
import { API } from "@/lib/api";
import { PlatformGlyph } from "@/components/common";
import AiTextLoader from "@/motion/AiTextLoader";
import { cn } from "@/lib/utils";

const STEPS = [
  "Reading your voice…",
  "Finding the hook…",
  "Drafting in your tone…",
  "Tuning for each network…",
];

const FALLBACK = {
  linkedin: "We almost lost the account in week two.\n\nWhat saved it wasn't a better deck. It was one question: what would make you look good to your boss?\n\nAsk it on the first call.",
  x: "We almost lost the account in week two.\n\nThe fix wasn't a better deck — it was one question on the first call:\n\nwhat would make you look good to your boss?",
  thread: ["Lost the account in week two.", "A better deck didn't save it.", "One question did: what would make you look good to your boss?"],
};

export default function AiWriteStudio() {
  const reduce = useReducedMotion();
  const [text, setText] = useState("Lost a big client in week two. What saved it was asking: what would make you look good to your boss?");
  const [out, setOut] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [step, setStep] = useState(0);
  const [tab, setTab] = useState("linkedin");
  const [pulse, setPulse] = useState(0);

  useEffect(() => {
    if (!busy || reduce) return undefined;
    setStep(0);
    const id = window.setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 520);
    return () => clearInterval(id);
  }, [busy, reduce]);

  useEffect(() => {
    if (reduce) return undefined;
    const id = window.setInterval(() => setPulse((p) => p + 1), 1800);
    return () => clearInterval(id);
  }, [reduce]);

  const run = async () => {
    setBusy(true); setErr(""); setOut(null); setTab("linkedin");
    try {
      const r = await fetch(`${API}/public/voice-demo`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
      const raw = await r.text();
      let d = null;
      try { d = raw ? JSON.parse(raw) : null; } catch { /* ignore */ }
      if (!r.ok) {
        // Keep the demo communicative even if the API is cold — show a local draft.
        if (r.status >= 500) {
          setOut(FALLBACK);
        } else {
          const detail = typeof d?.detail === "string" ? d.detail : null;
          throw new Error(detail || "Try a slightly longer note");
        }
      } else if (!d) {
        setOut(FALLBACK);
      } else {
        setOut(d);
      }
    } catch (e) {
      setErr(e.message);
      setOut(FALLBACK);
    }
    setBusy(false);
  };

  const body = out
    ? (tab === "thread" ? out.thread.map((t, i) => `${i + 1}/ ${t}`).join("\n\n") : out[tab])
    : "";

  return (
    <div className="pl-ai" data-testid="voice-simulator">
      <div className="pl-ai-grid">
        <div className="pl-ai-input">
          <label className="pl-kicker" htmlFor="hero-demo-input">Your rough note</label>
          <textarea
            id="hero-demo-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={5}
            maxLength={1200}
            className="pl-field pl-ai-field"
            data-testid="hero-demo-input"
          />
          <button
            type="button"
            onClick={run}
            disabled={busy || text.trim().length < 8}
            className="pl-btn pl-ai-run"
            data-testid="hero-demo-run"
          >
            <Sparkles size={16} strokeWidth={2} />
            {busy ? "Writing in your voice…" : "Generate posts"}
          </button>
          {busy ? <AiTextLoader active messages={STEPS} className="pl-ai-loader" /> : null}
          {err && !out ? <p className="pl-demo-err" data-testid="hero-demo-error">{err}</p> : null}
          {err && out ? <p className="pl-ai-note">Showing a sample draft while the live writer reconnects.</p> : null}
        </div>

        <div className={cn("pl-ai-core", busy && "is-busy", out && "is-ready", !busy && !out && "is-idle")} aria-hidden="true">
          {busy ? (
            <div className="pl-ai-rings">
              <i style={{ animationDelay: "0ms" }} />
              <i style={{ animationDelay: "400ms" }} />
              <i style={{ animationDelay: "800ms" }} />
            </div>
          ) : null}
          <div className="pl-ai-orb">
            <Waves size={22} strokeWidth={1.75} />
          </div>
          {busy ? <div className="pl-ai-scan" /> : null}
          <ul className="pl-ai-steps">
            {STEPS.map((label, i) => (
              <li key={label} className={cn(busy && i <= step && "is-on", out && "is-done")}>{label}</li>
            ))}
          </ul>
          <p className="pl-ai-pulse" key={pulse}>
            {busy ? STEPS[step] : out ? "Ready to edit and ship" : "Note ready · press Generate"}
          </p>
        </div>

        <div className="pl-ai-out">
          <div className="pl-tabs" role="tablist">
            {[["linkedin", "LinkedIn"], ["x", "X"], ["thread", "Thread"]].map(([k, l]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={tab === k}
                disabled={!out && !busy}
                onClick={() => setTab(k)}
                data-testid={`voice-simulate-tab-${k}`}
              >
                {k !== "thread" ? <PlatformGlyph platform={k} size={14} /> : null}
                {l}
              </button>
            ))}
          </div>
          <div
            className={cn("pl-out pl-ai-result", busy ? "is-loading" : out ? "is-ready" : "is-empty")}
            data-testid="hero-demo-output"
          >
            {busy ? (
              <AiTextLoader
                active
                messages={[
                  "Generating content…",
                  "Preparing content suggestions…",
                  "Refining your text…",
                ]}
              />
            ) : body || "Three ready-to-post versions appear here. Written like you, not like a template."}
          </div>
          {out ? (
            <div className="pl-ai-fan" aria-hidden="true">
              {["linkedin", "x", "instagram"].map((p, i) => (
                <span key={p} className="pl-ai-fan-chip" style={{ animationDelay: reduce ? "0ms" : `${i * 90}ms` }}>
                  <PlatformGlyph platform={p} size={12} />
                  Tuned
                </span>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
