import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, Loader2, Minus } from "lucide-react";
import { API } from "@/lib/api";
import { useAuthMode } from "@/context/AuthMode";
import { PLANS, TRIAL_NOTICE, billingAside, planCompareRows, planCtaLabel } from "@/lib/plans";
import SiteHeader, { FREE_TOOLS } from "@/components/marketing/SiteChrome";
import { PlatformGlyph } from "@/components/common";
import { cn } from "@/lib/utils";
import "@/landing.css";

const DRAFTS = [
  { day: "Tuesday", time: "9:12", platform: "LinkedIn", text: "We almost lost the account in week two.\n\nWhat saved it wasn't a better deck. It was one question: what would make you look good to your boss?\n\nAsk it on the first call." },
  { day: "Wednesday", time: "12:05", platform: "LinkedIn", text: "We raised the price. Two customers left.\n\nRevenue went up, and the ones who stayed give better feedback.\n\nYour price is a filter." },
  { day: "Friday", time: "10:30", platform: "LinkedIn", text: "I posted every day for a year. Most of it was filler.\n\nThe four posts that brought clients all had one thing in common: a real opinion." },
];

const PRODUCT_LINES = [
  ["Write", "Your voice on the page — not a template."],
  ["Plan", "A clear week before you open the feed."],
  ["Ship", "Post when it’s ready. Stay in one place."],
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
      const raw = await r.text();
      let d = null;
      try { d = raw ? JSON.parse(raw) : null; } catch { /* non-JSON error body from a hard 500 */ }
      if (!r.ok) {
        const detail = typeof d?.detail === "string" ? d.detail : null;
        throw new Error(detail || (r.status >= 500 ? "The demo is temporarily unavailable. Try again in a moment." : "Try a slightly longer note"));
      }
      if (!d) throw new Error("The demo is temporarily unavailable. Try again in a moment.");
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
        <h2 className="pl-pricing-title">Every plan writes in your voice.</h2>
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
            <span className="pl-pricing-save">-20%</span>
          </button>
        </div>
      </div>

      <div className="pl-pricing-grid">
        {PLANS.map((p) => {
          const price = yearly ? p.yearly : p.monthly;
          const bill = billingAside(p, yearly);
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

              <div className="pl-plan-price-block">
                {yearly && (
                  <p className="pl-plan-was" aria-label={`Was $${p.monthly} per month`}>
                    <s>${p.monthly}/mo</s>
                  </p>
                )}
                <div className="pl-plan-price">
                  <span className="pl-plan-amount">${price}</span>
                  <span className="pl-plan-unit">/mo</span>
                </div>
              </div>

              <p className={cn("pl-plan-bill", !bill && "is-blank")}>{bill || "\u00a0"}</p>

              <dl className="pl-plan-limits" aria-label={`${p.name} plan limits`}>
                {planCompareRows(p).map((row) => (
                  <div key={row.label} className={cn("pl-plan-limit", row.muted && "is-empty", row.unlimited && "is-unlimited")}>
                    <dt>{row.label}</dt>
                    <dd>
                      {row.check ? <Check size={14} strokeWidth={2.5} aria-label="Included" /> : row.value}
                    </dd>
                  </div>
                ))}
              </dl>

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
  const { hash } = useLocation();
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
  useEffect(() => {
    const id = (hash || window.location.hash || "").replace(/^#/, "");
    if (!id) return undefined;
    const t = window.setTimeout(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 50);
    return () => window.clearTimeout(t);
  }, [hash]);
  return (
    <div className="pl">
      <SiteHeader />

      <section className="pl-hero">
        <div className="pl-sky" aria-hidden="true" />
        <div className="pl-scrim" aria-hidden="true" />
        <div className="pl-hero-grid">
          <div>
            <a href="#features" className="pl-announce" data-testid="landing-announce">
              <span>New</span> Free Features — open in the browser, no account
            </a>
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

      <section className="pl-trust pl-reveal" aria-label="Where Postry posts">
        <div className="pl-wrap">
          <p className="pl-trust-kicker">Trusted by operators who ship weekly</p>
          <div className="pl-trust-row">
            {["LinkedIn", "X", "Instagram", "Bluesky", "TikTok", "YouTube"].map((name) => (
              <span key={name} className="pl-trust-chip">{name}</span>
            ))}
          </div>
        </div>
      </section>

      <section className="pl-pain pl-reveal">
        <div className="pl-wrap">
          <p className="pl-kicker">Problem</p>
          <p className="pl-lit">You have something worth saying every week. A client win. A lesson from a call. An opinion you'd defend at dinner. Then you open the composer, and the box is <em>empty, and another week goes by.</em></p>
          <div className="pl-compose" aria-hidden="true">
            <div className="pl-who"><span className="pl-avatar">Y</span><div><p className="pl-name">You</p><p className="pl-sub">Post to anyone</p></div></div>
            <p className="pl-compose-prompt">What do you want to talk about?<span className="pl-caret" /></p>
            <p className="pl-sub" style={{ marginTop: 10 }}>Last draft saved 3 weeks ago</p>
          </div>
        </div>
      </section>

      <RollingExamples />

      <section id="products" className="pl-story pl-reveal" data-testid="landing-products">
        <div className="pl-wrap">
          <p className="pl-kicker">How it works</p>
          <h2 className="pl-h2">Just three steps. <em>Your voice.</em></h2>
          <p className="pl-products-blurb">
            Postry helps you show up online without starting from a blank box.
          </p>
          <ol className="pl-steps" aria-label="How Postry works">
            {PRODUCT_LINES.map(([title, body], i) => (
              <li key={title} className="pl-step">
                <span className="pl-step-num" aria-hidden="true">{i + 1}</span>
                <div>
                  <strong>{title}</strong>
                  <span>{body}</span>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="features" className="pl-features-band pl-reveal" data-testid="landing-features">
        <div className="pl-wrap">
          <p className="pl-kicker">Features</p>
          <h2 className="pl-h2">Open a Feature. <em>No account.</em></h2>
          <p className="pl-products-blurb">
            Four free rooms in the browser — same colors as the menu above.
          </p>
          <div className="pl-feat-bento">
            {FREE_TOOLS.map((tool) => (
              <Link
                key={tool.slug}
                to={`/tools/${tool.slug}`}
                className={cn("pl-feat-card", `is-${tool.hue}`, tool.featured && "is-wide")}
                data-testid={`landing-feature-card-${tool.slug}`}
              >
                <span className={cn("pl-tool-swatch", `is-${tool.hue}`)}>
                  <tool.icon size={18} strokeWidth={2} />
                </span>
                <strong>{tool.title}</strong>
                <small>{tool.body}</small>
              </Link>
            ))}
          </div>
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

      <section className="pl-final-cta pl-reveal" data-testid="landing-final-band">
        <div className="pl-wrap pl-final-inner">
          <p className="pl-kicker pl-kicker-on-tint">Ready to get started?</p>
          <h2 className="pl-h2">Open your studio for $1.</h2>
          <p className="pl-products-blurb">Ten days on Starter. Cancel anytime — we’ll remind you before it ends.</p>
          <div className="pl-ctas" style={{ marginTop: 18 }}>
            <EnterLink plan="starter" className="pl-btn" testId="landing-final-cta">Start for $1</EnterLink>
            <a href="#pricing" className="pl-final-ghost">See pricing</a>
          </div>
        </div>
      </section>

      <footer className="pl-footer">
        <div className="pl-wrap pl-footer-inner">
          <div className="pl-footer-brand">
            <span className="pl-footer-name">Postry</span>
            <p>The social media workspace that writes like you.</p>
          </div>
          <div className="pl-footer-cols">
            <div>
              <p>Product</p>
              <a href="#features">Features</a>
              <a href="#products">How it works</a>
              <a href="#pricing">Pricing</a>
            </div>
            <div>
              <p>Try free</p>
              {FREE_TOOLS.map((t) => (
                <Link key={t.slug} to={`/tools/${t.slug}`}>{t.title}</Link>
              ))}
            </div>
            <div>
              <p>Account</p>
              <Link to={dev ? "/home" : "/sign-in"}>{dev ? "Open workspace" : "Log in"}</Link>
              <EnterLink plan="starter" testId="landing-footer-start">Start for $1</EnterLink>
            </div>
          </div>
          <p className="pl-footer-copy">© {new Date().getFullYear()} Postry</p>
        </div>
      </footer>
    </div>
  );
}
