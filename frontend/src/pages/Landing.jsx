import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, Loader2, Minus } from "lucide-react";
import { API } from "@/lib/api";
import { useAuthMode } from "@/context/AuthMode";
import { PLANS, TRIAL_NOTICE, billingAside, planCompareRows, planCtaLabel } from "@/lib/plans";
import SiteHeader from "@/components/marketing/SiteChrome";
import { PlatformGlyph } from "@/components/common";
import { ToolsBand } from "@/pages/FreeTool";
import { cn } from "@/lib/utils";
import "@/landing.css";

const DRAFTS = [
  { day: "Tuesday", time: "9:12", platform: "LinkedIn", text: "We almost lost the account in week two.\n\nWhat saved it wasn't a better deck. It was one question: what would make you look good to your boss?\n\nAsk it on the first call." },
  { day: "Wednesday", time: "12:05", platform: "LinkedIn", text: "We raised the price. Two customers left.\n\nRevenue went up, and the ones who stayed give better feedback.\n\nYour price is a filter." },
  { day: "Friday", time: "10:30", platform: "LinkedIn", text: "I posted every day for a year. Most of it was filler.\n\nThe four posts that brought clients all had one thing in common: a real opinion." },
];

const STEPS = [
  ["Drop in what you already have.", "Call notes, a link, a voice memo, a podcast you were on. Rough is fine."],
  ["It learns how you write.", "Line length, how you open, the words you use and the ones you never would. Move the slider and compare."],
  ["Your weekly drafts, ready.", "A post for every day you publish, already sitting on the calendar when you open Monday."],
  ["Keep, edit or skip. Then it posts.", "Review one draft at a time. Kept posts go out on the channels you connected."],
];

const NETWORKS = [
  { name: "LinkedIn", platform: "linkedin", color: "#0A66C2", top: "2%", left: "0%" },
  { name: "X", platform: "x", color: "#111111", top: "30%", left: "1%" },
  { name: "Instagram", platform: "instagram", color: "#C13584", top: "58%", left: "0%" },
  { name: "Bluesky", platform: "bluesky", color: "#0285FF", top: "2%", right: "0%" },
  { name: "TikTok", platform: "tiktok", color: "#111111", top: "30%", right: "1%" },
  { name: "YouTube", platform: "youtube", color: "#E62117", top: "58%", right: "0%" },
];

const HERO_PLATFORMS = ["linkedin", "x", "instagram", "bluesky", "tiktok", "youtube"];

function Deck() {
  const reduce = useReducedMotion();
  const stage = useRef(null);
  const [index, setIndex] = useState(0);
  const [count, setCount] = useState(reduce ? 999 : 0);
  const [prompt, setPrompt] = useState("Your price is a filter.");
  const [filled, setFilled] = useState(reduce ? "Your price is a filter." : "");
  const [fillKey, setFillKey] = useState(reduce ? 1 : 0);
  const draft = DRAFTS[index];
  const words = draft.text.split(/(\s+)/);
  const fill = (text) => {
    const next = (text || prompt).trim();
    if (!next) return;
    setFilled("");
    setFillKey((k) => k + 1);
    window.setTimeout(() => setFilled(next), reduce ? 0 : 40);
  };

  useEffect(() => {
    if (reduce) return undefined;
    setCount(0);
    const total = words.filter((w) => w.trim()).length;
    const tick = setInterval(() => {
      setCount((n) => {
        if (n >= total) return n;
        return n + 1;
      });
    }, 55);
    const next = setTimeout(() => setIndex((i) => (i + 1) % DRAFTS.length), 5200);
    return () => { clearInterval(tick); clearTimeout(next); };
  }, [index, reduce]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (reduce) return undefined;
    const timer = window.setTimeout(() => fill(prompt), 700);
    return () => window.clearTimeout(timer);
  }, [reduce]); // eslint-disable-line react-hooks/exhaustive-deps

  let seen = 0;
  const shown = words.map((part) => {
    if (!part.trim()) return part;
    seen += 1;
    return seen <= count || reduce ? part : "";
  }).join("");

  const tilt = (e) => {
    if (reduce || !stage.current) return;
    const r = stage.current.getBoundingClientRect();
    stage.current.style.setProperty("--tilt-x", `${((e.clientX - r.left) / r.width - 0.5) * 16}px`);
    stage.current.style.setProperty("--tilt-y", `${((e.clientY - r.top) / r.height - 0.5) * 12}px`);
  };
  return (
    <div className="pl-stage" data-testid="landing-week-stage" ref={stage} onMouseMove={tilt} onMouseLeave={() => { stage.current?.style.setProperty("--tilt-x", "0px"); stage.current?.style.setProperty("--tilt-y", "0px"); }}>
      {NETWORKS.map((net, i) => (
        <article key={net.name} className="pl-float" style={{ top: net.top, left: net.left, right: net.right, animationDelay: `${i * 0.4}s`, animationDuration: `${6.5 + i * 0.45}s` }} aria-hidden="true">
          <div className="pl-bubble">
            <PlatformGlyph platform={net.platform} size={16} />
            <b>{net.name}</b>
            <p key={`${net.name}-${fillKey}`}>{filled || "Waiting for a prompt"}</p>
          </div>
        </article>
      ))}
      <form className="pl-prompt" onSubmit={(e) => { e.preventDefault(); fill(); }}>
        <label htmlFor="landing-bubble-prompt">Prompt</label>
        <input id="landing-bubble-prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} data-testid="landing-bubble-prompt" />
        <button type="submit" data-testid="landing-bubble-fill">Fill</button>
      </form>
      <div className="pl-deck">
        <article className="pl-card pl-main" aria-label="Example draft written in your voice">
          <div className="pl-chip"><span className="pl-orb" /> Writing in your voice</div>
          <div className="pl-who">
            <span className="pl-avatar">A</span>
            <div style={{ flex: 1 }}>
              <p className="pl-name">Alex Rivera</p>
              <p className="pl-sub">Founder · studio</p>
              <p className="pl-sub">{draft.day} · {draft.time}</p>
            </div>
            <PlatformGlyph platform="linkedin" size={22} />
          </div>
          <p className="pl-post">{shown}</p>
          <p className="pl-foot">Draft for {draft.day}</p>
          <div className="pl-bar" aria-hidden="true"><span>Like</span><span>Comment</span><span>Repost</span><span>Send</span></div>
        </article>
      </div>
    </div>
  );
}

function Story() {
  const [step, setStep] = useState(0);
  const [voice, setVoice] = useState(2);
  const generic = "Excited to share some thoughts on client relationships and communication strategies that drive results.";
  const yours = "I posted every day for a year. Most of it was filler. The four that brought clients all had a real opinion.";
  const sample = voice === 0 ? generic : voice === 1 ? "Most of what I posted was filler. The posts that worked had a real opinion." : yours;
  return (
    <div className="pl-story-grid">
      <div className="pl-panel" aria-live="polite">
        <AnimatePresence mode="wait">
          <motion.div key={step} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
            {step === 0 && (
              <>
                <div className="pl-panel-title"><span className="pl-orb" /> Ask Postry <span className="pl-kbd">⌘J</span></div>
                <div className="pl-chips"><span className="pl-att">Call notes · Tue</span><span className="pl-att">podcast-ep-112.mp3</span><span className="pl-att">blog link</span></div>
                <p className="pl-ask">Turn these into next week's posts. Lead with LinkedIn.</p>
              </>
            )}
            {step === 1 && (
              <>
                <div className="pl-panel-title">How you write <span className="pl-kbd">from your posts</span></div>
                <p className="pl-ask" style={{ fontSize: 16 }}>{sample}</p>
                <div className="pl-trait"><span>Line length</span><b>Short, punchy</b></div>
                <div className="pl-trait"><span>Opens with</span><b>A story or a number</b></div>
                <div className="pl-trait"><span>Never uses</span><b>Emojis, “Here’s the thing”</b></div>
                <label className="pl-trait" htmlFor="landing-voice" style={{ border: 0 }}>
                  <span>Generic</span><span>You</span>
                </label>
                <input id="landing-voice" type="range" min="0" max="2" step="1" value={voice} onChange={(e) => setVoice(Number(e.target.value))} aria-valuetext={["Generic", "Closer", "You"][voice]} style={{ width: "100%", accentColor: "#6e56cf" }} />
              </>
            )}
            {step === 2 && (
              <>
                <div className="pl-panel-title">Mon–Fri</div>
                {[["Mon", "8:40", "We almost lost the account in week two…"], ["Tue", "9:12", "Three things from a podcast this week…"], ["Wed", "12:05", "Your price is a filter."], ["Thu", "8:55", "The question I ask on every first call…"], ["Fri", "10:30", "Posting less made more room for the work."]].map(([d, t, p]) => (
                  <div key={d} className="pl-week-row"><b>{d}</b><span>{t}</span><p>{p}</p></div>
                ))}
              </>
            )}
            {step === 3 && (
              <>
                <div className="pl-panel-title">Review <span style={{ color: "#6b6570", fontWeight: 500 }}>2 of 4</span> <span className="pl-kbd">Tue 9:12</span></div>
                <p className="pl-ask">Three things from a podcast this week. The third one took two years to admit.</p>
                <div className="pl-keys"><span className="pl-key"><kbd>S</kbd>Skip</span><span className="pl-key"><kbd>E</kbd>Edit</span><span className="pl-key pl-key-on"><kbd>K</kbd>Keep</span></div>
              </>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
      <ol>
        {STEPS.map(([title, body], i) => (
          <li key={title}>
            <button type="button" className={cn("pl-step", i !== step && "pl-step-off")} onClick={() => setStep(i)} aria-expanded={i === step}>
              <span className="pl-step-n">0{i + 1}</span>
              <h3>{title}</h3>
              <p>{body}</p>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

function VoiceSimulator() {
  const [text, setText] = useState("Lost a big client in week two. What saved it was asking: what would make you look good to your boss?");
  const [out, setOut] = useState(null);
  const [tab, setTab] = useState("linkedin");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const run = async () => {
    setBusy(true); setErr("");
    try {
      const r = await fetch(`${API}/public/voice-demo`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
      const d = await r.json();
      if (!r.ok) throw new Error(typeof d.detail === "string" ? d.detail : "Try a slightly longer note");
      setOut(d);
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  const body = out ? (tab === "thread" ? out.thread.map((t, i) => `${i + 1}/ ${t}`).join("\n\n") : out[tab]) : "";
  return (
    <div className="pl-panel" data-testid="voice-simulator">
      <label className="pl-kicker" htmlFor="hero-demo-input">Your rough note</label>
      <textarea id="hero-demo-input" value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={1200} className="pl-field" data-testid="hero-demo-input" />
      <button onClick={run} disabled={busy || text.trim().length < 8} className="pl-btn" style={{ marginTop: 12 }} data-testid="hero-demo-run">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {busy ? "Writing three versions…" : "Turn it into posts"}
      </button>
      {err && <p style={{ marginTop: 8, color: "#9a3412", fontSize: 13 }} data-testid="hero-demo-error">{err}</p>}
      <div className="pl-tabs" role="tablist">
        {[["linkedin", "LinkedIn"], ["x", "X"], ["thread", "Thread"]].map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} data-testid={`voice-simulate-tab-${k}`}>{l}</button>
        ))}
      </div>
      <div className="pl-out" data-testid="hero-demo-output">{busy ? "Reading your note…" : body || "Three ready-to-post versions appear here."}</div>
    </div>
  );
}

function EnterLink({ plan, className, testId, children }) {
  const { dev } = useAuthMode();
  const to = dev ? "/home" : `/sign-up${plan ? `?plan=${plan}` : ""}`;
  return (
    <Link to={to} className={className} data-testid={testId} onClick={() => (plan ? localStorage.setItem("postry.plan-intent", plan) : localStorage.removeItem("postry.plan-intent"))}>
      {children}
    </Link>
  );
}

const COMPARE = [
  ["$1 trial on Starter and Pro", true, false],
  ["Try the writer before an account", true, false],
  ["One inbox for DMs and comments", true, false],
  ["Owner approval before a post goes live", true, false],
  ["Writes from your past posts", true, true],
  ["A week of drafts to keep, edit or skip", true, true],
];
function Pricing() {
  const [yearly, setYearly] = useState(false);
  return (
    <section id="pricing" className="pl-pricing pl-wrap pl-reveal" data-testid="landing-pricing">
      <div className="pl-pricing-head">
        <div className="pl-pricing-intro">
          <p className="pl-kicker">Pricing</p>
          <h2 className="pl-h2">Every plan writes in your voice and posts where you do.</h2>
          <p className="pl-pricing-sub">Starter and Pro start at $1 for 10 days, then continue automatically at the plan price. Unlimited hosted AI starts on Team.</p>
        </div>
        <div className="pl-pricing-toggle" role="group" aria-label="Billing period">
          <button
            type="button"
            onClick={() => setYearly(false)}
            data-testid="pricing-toggle-monthly"
            className={cn("pl-pricing-tog", !yearly && "is-on")}
            aria-pressed={!yearly}
          >
            Monthly
          </button>
          <button
            type="button"
            onClick={() => setYearly(true)}
            data-testid="pricing-toggle-annual"
            className={cn("pl-pricing-tog", yearly && "is-on")}
            aria-pressed={yearly}
          >
            Yearly
            <span className="pl-pricing-save">Save up to 40%</span>
          </button>
        </div>
      </div>

      <div className="pl-pricing-grid">
        {PLANS.map((p) => {
          const price = yearly ? p.yearly : p.monthly;
          return (
            <article
              key={p.key}
              className={cn("pl-plan-card", p.popular && "is-popular")}
              data-testid={`pricing-card-${p.key}`}
            >
              <div className="pl-plan-identity">
                <div className="pl-plan-name-row">
                  <h3 className="pl-plan-name">{p.name}</h3>
                  {p.popular && <span className="pl-plan-pill">Most popular</span>}
                </div>
                <p className="pl-plan-tagline">{p.tagline}</p>
              </div>

              <div className="pl-plan-price">
                <span className="pl-plan-amount">${price}</span>
                <span className="pl-plan-unit">/mo</span>
                {yearly && (
                  <span className="pl-plan-was" aria-label={`Was $${p.monthly} per month`}>
                    <s>${p.monthly}</s>
                  </span>
                )}
              </div>

              <p className="pl-plan-bill">{billingAside(p, yearly)}</p>

              <dl className="pl-plan-limits" aria-label={`${p.name} plan limits`}>
                {planCompareRows(p).map((row) => (
                  <div key={row.label} className={cn("pl-plan-limit", row.muted && "is-empty", row.unlimited && "is-unlimited")}>
                    <dt>{row.label}</dt>
                    <dd>
                      {row.check ? <Check size={16} strokeWidth={2.5} aria-label="Included" /> : row.value}
                    </dd>
                  </div>
                ))}
              </dl>

              <ul className="pl-plan-features">
                {p.features.slice(0, 4).map((f) => (
                  <li key={f}>
                    <Check size={16} strokeWidth={2.25} aria-hidden="true" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>

              <div className="pl-plan-cta">
                <EnterLink
                  plan={p.key}
                  className={cn("pl-plan-btn", p.popular ? "is-solid" : "is-outline")}
                  testId={`upgrade-plan-${p.key}-btn`}
                >
                  {planCtaLabel(p)}
                </EnterLink>
              </div>
            </article>
          );
        })}
      </div>

      <p className="pl-pricing-trial-note" data-testid="pricing-trial-notice">{TRIAL_NOTICE}</p>
      <p className="pl-pricing-footnote">
        Starter and Pro: $1 today for 10 days, then the plan continues at the regular price (card required). Team and Agency bill at full price. Hosted images stay capped; Pro and up can connect a Google AI Studio key in Settings.
      </p>
    </section>
  );
}

const LINES = [
  ...DRAFTS.map((d) => d.text),
  "We almost lost the account in week two…",
  "Three things from a podcast this week…",
  "Your price is a filter.",
  "The question I ask on every first call…",
  "Posting less made more room for the work.",
  "Three things from a podcast this week. The third one took two years to admit.",
];

function RollingExamples() {
  const reduce = useReducedMotion();
  const left = LINES.filter((_, i) => i % 2 === 0);
  const right = LINES.filter((_, i) => i % 2 === 1);
  const column = (items, down) => {
    const loop = reduce ? items : [...items, ...items];
    return (
      <div className={cn("pl-roll-col", down && "pl-roll-down")}>
        <div className="pl-roll-track">
          {loop.map((text, i) => (
            <article key={`${down ? "d" : "u"}-${i}`} className="pl-quote">
              <p>{text}</p>
              <span>Example draft</span>
            </article>
          ))}
        </div>
      </div>
    );
  };
  return (
    <section className="pl-roll-wrap pl-reveal" data-testid="landing-rolling-examples" aria-label="Example drafts">
      <div className="pl-wrap">
        <p className="pl-kicker">Example drafts</p>
        <h2 className="pl-h2">The same posts, moving like a feed.</h2>
        <div className={cn("pl-roll", reduce && "is-still")}>
          {column(left, false)}
          {column(right, true)}
        </div>
      </div>
    </section>
  );
}

export default function Landing() {
  const { dev } = useAuthMode();
  const reduce = useReducedMotion();
  useEffect(() => {
    const nodes = document.querySelectorAll(".pl-reveal");
    if (reduce || !("IntersectionObserver" in window)) {
      nodes.forEach((n) => n.classList.add("pl-in"));
      return undefined;
    }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) e.target.classList.add("pl-in"); });
    }, { threshold: 0.12, rootMargin: "0px 0px -8% 0px" });
    nodes.forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, [reduce]);
  return (
    <div className="pl">
      <SiteHeader />

      <section className="pl-hero">
        <div className="pl-sky" aria-hidden="true" />
        <div className="pl-scrim" aria-hidden="true" />
        <div className="pl-hero-grid">
          <div>
            <span className="pl-icons" role="img" aria-label="Posts to LinkedIn, X, Instagram, Bluesky, TikTok and YouTube">
              {HERO_PLATFORMS.map((p) => (
                <PlatformGlyph key={p} platform={p} size={14} color="#F6F1EA" className="pl-icon-mark" />
              ))}
            </span>
            <h1 className="pl-h1">The social media workspace <em>that writes like you.</em></h1>
            <p className="pl-lede">Open it on Monday and next week's posts are already written in your voice, for every platform you're on.</p>
            <div className="pl-ctas">
              <EnterLink plan="starter" className="pl-cta pl-cta-cream" testId="landing-hero-cta">Start for $1</EnterLink>
              <a href="#pricing" className="pl-cta pl-cta-glass" data-testid="landing-hero-pricing">See pricing</a>
            </div>
            <p className="pl-fine">$1 for 10 days · cancel anytime · we’ll remind you before it ends</p>
          </div>
          <Deck />
        </div>
      </section>

      <section className="pl-pain pl-reveal">
        <div className="pl-wrap">
          <p className="pl-kicker">Sound familiar?</p>
          <p className="pl-lit">You have something worth saying every week. A client win. A lesson from a call. An opinion you'd defend at dinner. Then you open the composer, and the box is <em>empty, and another week goes by.</em></p>
          <div className="pl-compose" aria-hidden="true">
            <div className="pl-who"><span className="pl-avatar">Y</span><div><p className="pl-name">You</p><p className="pl-sub">Post to anyone</p></div></div>
            <p className="pl-compose-prompt">What do you want to talk about?<span className="pl-caret" /></p>
            <p className="pl-sub" style={{ marginTop: 10 }}>Last draft saved 3 weeks ago</p>
          </div>
        </div>
      </section>

      <RollingExamples />

      <section id="how" className="pl-story pl-reveal">
        <div className="pl-wrap">
          <p className="pl-kicker">How Postry works</p>
          <h2 className="pl-h2">From a rough note to a <em>week of posts.</em></h2>
          <Story />
        </div>
      </section>

      <section id="demo" className="pl-demo pl-reveal">
        <div className="pl-wrap" style={{ display: "grid", gap: 24 }}>
          <div>
            <p className="pl-kicker">Try it</p>
            <h2 className="pl-h2">Drop a rough sentence. Read three posts.</h2>
          </div>
          <VoiceSimulator />
        </div>
      </section>

      <section id="compare" className="pl-wrap pl-reveal" style={{ paddingBottom: 24 }} data-testid="landing-compare">
        <h2 className="pl-h2">What stays free, and what a typical writer skips.</h2>
        <div style={{ overflowX: "auto", marginTop: 20 }}>
          <table className="pl-table">
            <thead><tr><th /><th>Postry</th><th>Typical AI writers</th></tr></thead>
            <tbody>
              {COMPARE.map(([label, ours, theirs]) => (
                <tr key={label}>
                  <td>{label}</td>
                  <td>{ours ? <Check size={16} color="#6e56cf" /> : <Minus size={16} color="#c4bbb0" />}</td>
                  <td>{theirs ? <Check size={16} /> : <Minus size={16} color="#c4bbb0" />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <Pricing />

      <ToolsBand />

      <footer className="pl-wrap" style={{ display: "flex", flexWrap: "wrap", gap: 16, paddingBottom: 40, fontSize: 13, color: "#6b6570" }}>
        <span style={{ fontFamily: '"Instrument Serif", Georgia, serif', fontSize: 20, color: "#1a1820" }}>Postry</span>
        <span>© {new Date().getFullYear()}</span>
        <a href="#pricing" style={{ marginLeft: "auto" }}>Pricing</a>
        <a href="#tools">Free tools</a>
        <Link to={dev ? "/home" : "/sign-in"}>{dev ? "Open workspace" : "Log in"}</Link>
        <EnterLink className="pl-btn" testId="landing-final-cta">Open your studio</EnterLink>
      </footer>
    </div>
  );
}
