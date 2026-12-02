import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useReducedMotion } from "framer-motion";
import { Check, Minus } from "lucide-react";
import { useAuthMode } from "@/context/AuthMode";
import { PLANS, TRIAL_NOTICE, billingAside, planCompareRows, planCtaLabel } from "@/lib/plans";
import SiteHeader from "@/components/marketing/SiteChrome";
import { PRODUCT_DEMOS } from "@/components/marketing/ProductDemos";
import AiWriteStudio from "@/components/marketing/AiWriteStudio";
import VisibilityDemo from "@/components/marketing/VisibilityDemo";
import { PlatformGlyph } from "@/components/common";
import { cn } from "@/lib/utils";
import MarketingLenis, { useMarketingScroll } from "@/motion/MarketingLenis";
import DotWave from "@/motion/DotWave";
import StackingCards from "@/motion/StackingCards";
import ScrollChapter from "@/motion/ScrollChapter";
import "@/landing.css";
import "@/motion/motion.css";

const DRAFTS = [
  {
    day: "Tue",
    time: "9:12",
    platform: "linkedin",
    targets: ["linkedin", "x", "bluesky"],
    text: "We almost lost the account in week two.\n\nWhat saved it wasn't a better deck. It was one question: what would make you look good to your boss?\n\nAsk it on the first call.",
  },
  {
    day: "Wed",
    time: "12:05",
    platform: "linkedin",
    targets: ["linkedin", "instagram", "x"],
    text: "We raised the price. Two customers left.\n\nRevenue went up, and the ones who stayed give better feedback.\n\nYour price is a filter.",
  },
  {
    day: "Fri",
    time: "10:30",
    platform: "linkedin",
    targets: ["linkedin", "tiktok", "youtube"],
    text: "I posted every day for a year. Most of it was filler.\n\nThe four posts that brought clients all had one thing in common: a real opinion.",
  },
];

const NETWORKS = [
  { name: "LinkedIn", platform: "linkedin", angle: -90, depth: 1 },
  { name: "X", platform: "x", angle: -28, depth: 0.92 },
  { name: "Instagram", platform: "instagram", angle: 38, depth: 0.86 },
  { name: "Bluesky", platform: "bluesky", angle: 118, depth: 0.9 },
  { name: "TikTok", platform: "tiktok", angle: 158, depth: 0.84 },
  { name: "YouTube", platform: "youtube", angle: 212, depth: 0.95 },
];

const HERO_PLATFORMS = ["linkedin", "x", "instagram", "bluesky", "tiktok", "youtube"];

function joinNames(names) {
  if (names.length <= 1) return names[0] || "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function Deck() {
  const reduce = useReducedMotion();
  const stage = useRef(null);
  const [index, setIndex] = useState(0);
  const [count, setCount] = useState(reduce ? 999 : 0);
  const [prompt, setPrompt] = useState("Your price is a filter.");
  const [override, setOverride] = useState(null);
  const [fillEpoch, setFillEpoch] = useState(0);
  const [phase, setPhase] = useState("writing"); // writing | arming | scheduled
  const [armed, setArmed] = useState([]);
  const draft = DRAFTS[index];
  const cardText = override || draft.text;
  const words = cardText.split(/(\s+)/);
  const wordTotal = words.filter((w) => w.trim()).length;
  const contentKey = override ? `fill:${fillEpoch}:${override}` : `draft:${index}`;
  const targets = override ? ["linkedin", "x", "instagram"] : draft.targets;
  const stamp = override ? "Now" : `${draft.day} ${draft.time}`;
  const targetNames = targets
    .map((id) => NETWORKS.find((n) => n.platform === id)?.name)
    .filter(Boolean);

  const statusLabel =
    phase === "scheduled"
      ? `Scheduled for ${joinNames(targetNames)}`
      : phase === "arming"
        ? "Scheduling across your networks"
        : "Writing in your voice";

  const fill = (text) => {
    const next = (text || prompt).trim();
    if (!next) return;
    setOverride(next);
    setFillEpoch((n) => n + 1);
  };

  useEffect(() => {
    setPhase("writing");
    setArmed([]);
    if (reduce) {
      setCount(999);
      setPhase("scheduled");
      setArmed(targets);
      return undefined;
    }
    setCount(0);
    const tick = window.setInterval(() => {
      setCount((n) => (n >= wordTotal ? n : n + 1));
    }, override ? 36 : 52);
    return () => window.clearInterval(tick);
  }, [contentKey, reduce]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (reduce || phase !== "writing") return undefined;
    if (count < wordTotal) return undefined;
    const armDelay = window.setTimeout(() => setPhase("arming"), 280);
    return () => window.clearTimeout(armDelay);
  }, [count, wordTotal, phase, reduce]);

  useEffect(() => {
    if (reduce || phase !== "arming") return undefined;
    const timers = [];
    targets.forEach((id, i) => {
      timers.push(window.setTimeout(() => {
        setArmed((prev) => (prev.includes(id) ? prev : [...prev, id]));
      }, 120 + i * 160));
    });
    timers.push(window.setTimeout(() => setPhase("scheduled"), 120 + targets.length * 160 + 220));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [phase, reduce, contentKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (reduce || phase !== "scheduled") return undefined;
    const hold = override ? 2600 : 3200;
    const advance = window.setTimeout(() => {
      if (override) setOverride(null);
      setIndex((i) => (i + 1) % DRAFTS.length);
    }, hold);
    return () => window.clearTimeout(advance);
  }, [phase, reduce, contentKey, override]);

  let seen = 0;
  const shown = words.map((part) => {
    if (!part.trim()) return part;
    seen += 1;
    return seen <= count || reduce ? part : "";
  }).join("");

  const tilt = (e) => {
    if (reduce || !stage.current) return;
    const r = stage.current.getBoundingClientRect();
    stage.current.style.setProperty("--tilt-x", `${((e.clientX - r.left) / r.width - 0.5) * 12}px`);
    stage.current.style.setProperty("--tilt-y", `${((e.clientY - r.top) / r.height - 0.5) * 10}px`);
  };

  return (
    <div
      className={cn("pl-stage", reduce && "is-still", `is-${phase}`)}
      data-testid="landing-week-stage"
      data-phase={phase}
      ref={stage}
      onMouseMove={tilt}
      onMouseLeave={() => {
        stage.current?.style.setProperty("--tilt-x", "0px");
        stage.current?.style.setProperty("--tilt-y", "0px");
      }}
    >
      <div className="pl-orbit" aria-hidden="true">
        {NETWORKS.map((net, i) => {
          const live = armed.includes(net.platform);
          const waking = phase === "arming" && targets.includes(net.platform) && !live;
          return (
            <div
              key={net.name}
              className={cn(
                "pl-orbit-slot",
                live && "is-live",
                waking && "is-wake",
                !live && !waking && "is-idle",
              )}
              style={{
                "--a": `${net.angle}deg`,
                "--i": i,
                "--depth": net.depth,
              }}
            >
              <div className="pl-orbit-node" title={net.name}>
                <PlatformGlyph platform={net.platform} size={20} />
                <span className="pl-orbit-sr">{net.name}</span>
              </div>
              <span className={cn("pl-orbit-meta", live && "is-on")}>
                {live ? stamp : net.name}
              </span>
            </div>
          );
        })}
      </div>

      <div className="pl-deck">
        <article className="pl-card pl-main" aria-label="Example draft written in your voice">
          <div className={cn("pl-chip", phase !== "writing" && "is-done")}>
            <span className={cn("pl-orb", phase === "writing" && "is-spin")} />
            <span key={statusLabel} className="pl-chip-label">{statusLabel}</span>
          </div>
          <div className="pl-who">
            <span className="pl-avatar">A</span>
            <div style={{ flex: 1 }}>
              <p className="pl-name">Alex Rivera</p>
              <p className="pl-sub">Founder · studio</p>
              <p className="pl-sub">{override ? "Just now" : `${draft.day} · ${draft.time}`}</p>
            </div>
            <PlatformGlyph platform={draft.platform} size={22} />
          </div>
          <p className="pl-post">{shown}</p>
          <p className="pl-foot">
            {phase === "scheduled"
              ? `Queued · ${joinNames(targetNames)}`
              : override
                ? "Draft from your prompt"
                : `Draft for ${draft.day}`}
          </p>
          <div className="pl-bar" aria-hidden="true"><span>Like</span><span>Comment</span><span>Repost</span><span>Send</span></div>
        </article>
      </div>

      <form className="pl-prompt" onSubmit={(e) => { e.preventDefault(); fill(); }}>
        <label htmlFor="landing-bubble-prompt">Prompt</label>
        <input id="landing-bubble-prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} data-testid="landing-bubble-prompt" />
        <button type="submit" data-testid="landing-bubble-fill">Fill</button>
      </form>
    </div>
  );
}

function ProductCards() {
  const [hover, setHover] = useState(null);
  return (
    <StackingCards
      items={PRODUCT_DEMOS}
      renderCard={({ key, title, body, Demo }, i) => (
        <div
          className={cn("pl-stack-body", hover === key && "is-tint")}
          onMouseEnter={() => setHover(key)}
          onMouseLeave={() => setHover(null)}
          onFocus={() => setHover(key)}
          onBlur={() => setHover(null)}
        >
          <div className="pl-stack-kicker">
            <span>Workflow</span>
            <b>0{i + 1} / 0{PRODUCT_DEMOS.length}</b>
          </div>
          <strong>{title}</strong>
          <p>{body}</p>
          <div className="pl-stack-stage" aria-hidden="true">
            <Demo paused={hover != null && hover !== key} />
          </div>
        </div>
      )}
    />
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

const QUOTES = [
  { text: "We almost lost the account in week two. What saved it was one question.", mark: "one question" },
  { text: "We raised the price. Two customers left. Revenue went up.", mark: "Revenue went up" },
  { text: "I posted every day for a year. Most of it was filler.", mark: "Most of it was filler" },
  { text: "Your price is a filter.", mark: "price is a filter" },
  { text: "Posting less made more room for the work.", mark: "Posting less" },
  { text: "Three things from a podcast this week. The third one took two years to admit.", mark: "two years to admit" },
  { text: "The question I ask on every first call still works.", mark: "every first call" },
  { text: "Open it on Monday and next week's posts are already written.", mark: "already written" },
];

function markText(text, mark) {
  if (!mark || !text.includes(mark)) return text;
  const i = text.indexOf(mark);
  return (
    <>
      {text.slice(0, i)}
      <mark className="pl-mark-hit">{mark}</mark>
      {text.slice(i + mark.length)}
    </>
  );
}

const MARQUEE_NETS = [
  { name: "LinkedIn", platform: "linkedin" },
  { name: "X", platform: "x" },
  { name: "Instagram", platform: "instagram" },
  { name: "Bluesky", platform: "bluesky" },
  { name: "TikTok", platform: "tiktok" },
  { name: "YouTube", platform: "youtube" },
];

function TrustMarquee() {
  const reduce = useReducedMotion();
  const loop = [...MARQUEE_NETS, ...MARQUEE_NETS];
  const row = (suffix) => (
    <div className="pl-marquee-track" aria-hidden="true">
      {loop.map((n, i) => (
        <span key={`${suffix}-${n.name}-${i}`} className="pl-marquee-item">
          <PlatformGlyph platform={n.platform} size={16} color="#9a948a" />
          {n.name}
        </span>
      ))}
    </div>
  );
  return (
    <section className="pl-marquee pl-reveal" aria-label="Networks Postry writes for">
      <p className="pl-marquee-kicker">Trusted by operators who ship weekly</p>
      <div className={cn("pl-marquee-viewport", reduce && "is-still")}>
        {row("a")}
        {!reduce && row("b")}
      </div>
    </section>
  );
}

function RollingExamples() {
  const reduce = useReducedMotion();
  const left = QUOTES.filter((_, i) => i % 2 === 0);
  const right = QUOTES.filter((_, i) => i % 2 === 1);
  const column = (items, down) => {
    const loop = reduce ? items : [...items, ...items];
    return (
      <div className={cn("pl-roll-col", down && "pl-roll-down")}>
        <div className="pl-roll-track">
          {loop.map((q, i) => (
            <article key={`${down ? "d" : "u"}-${i}`} className="pl-quote">
              <p>{markText(q.text, q.mark)}</p>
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

function LandingInner() {
  const { dev } = useAuthMode();
  const reduce = useReducedMotion();
  const { hash } = useLocation();
  const scroll = useMarketingScroll();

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
      const el = document.getElementById(id);
      if (!el) return;
      if (scroll?.scrollTo) scroll.scrollTo(el, { offset: -12 });
      else el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    }, 80);
    return () => window.clearTimeout(t);
  }, [hash, scroll, reduce]);

  return (
    <div className="pl">
      <SiteHeader />

      <section className="pl-hero pl-has-wave">
        <div className="pl-sky" aria-hidden="true" />
        <DotWave variant="dark" density={1.05} fade="bottom" />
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

      <TrustMarquee />

      <ScrollChapter className="pl-pain pl-reveal pl-has-wave" fadeEdges>
        <DotWave variant="light" density={0.85} fade="both" interactive={false} />
        <div className="pl-wrap pl-chapter-copy">
          <p className="pl-kicker">Sound familiar?</p>
          <p className="pl-lit">You have something worth saying every week. A client win. A lesson from a call. An opinion you'd defend at dinner. Then you open the composer, and the box is <em>empty, and another week goes by.</em></p>
          <div className="pl-compose" aria-hidden="true">
            <div className="pl-who"><span className="pl-avatar">Y</span><div><p className="pl-name">You</p><p className="pl-sub">Post to anyone</p></div></div>
            <p className="pl-compose-prompt">What do you want to talk about?<span className="pl-caret" /></p>
            <p className="pl-sub" style={{ marginTop: 10 }}>Last draft saved 3 weeks ago</p>
          </div>
        </div>
      </ScrollChapter>

      <RollingExamples />

      <section id="products" className="pl-story pl-reveal pl-has-wave" data-testid="landing-products">
        <DotWave variant="light" density={0.75} fade="both" interactive={false} />
        <div className="pl-wrap">
          <p className="pl-kicker">Products</p>
          <h2 className="pl-h2">One studio. <em>Your voice.</em></h2>
          <p className="pl-products-blurb">
            Postry helps you show up online without starting from a blank box.
          </p>
          <ProductCards />
        </div>
      </section>

      <section id="demo" className="pl-demo pl-reveal">
        <div className="pl-wrap" style={{ display: "grid", gap: 24 }}>
          <div>
            <p className="pl-kicker">AI writing studio</p>
            <h2 className="pl-h2">Watch the writer <em>think in your voice.</em></h2>
            <p className="pl-products-blurb">
              Drop a rough sentence. Postry drafts network-ready posts that still sound like you.
            </p>
          </div>
          <AiWriteStudio />
        </div>
      </section>

      <ScrollChapter id="visibility" className="pl-visibility pl-reveal pl-has-wave" pin pinVh={130} data-testid="landing-visibility">
        {({ progress }) => (
          <>
            <DotWave variant="light" density={0.7} fade="both" interactive={false} />
            <div className="pl-wrap">
              <p className="pl-kicker">Visibility</p>
              <h2 className="pl-h2 pl-chapter-copy">Increase your visibility <em>online.</em></h2>
              <p className="pl-products-blurb pl-chapter-copy">
                Showing up every week in your voice compounds into followers, reach, and profile visits without posting noise.
              </p>
              <div className="pl-chapter-progress" aria-hidden="true"><i /></div>
              <div className="pl-chapter-reveal" style={{ marginTop: 20 }}>
                <VisibilityDemo forceAfter={progress > 0.45} />
              </div>
            </div>
          </>
        )}
      </ScrollChapter>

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

      <footer className="pl-footer pl-wrap">
        <div className="pl-footer-brand">
          <span className="pl-footer-mark">Postry</span>
          <p className="pl-footer-line">Writing in your voice, every week.</p>
          <p className="pl-footer-copy">© {new Date().getFullYear()} Postry</p>
        </div>
        <div className="pl-footer-links">
          <a href="#pricing">Pricing</a>
          <Link to="/privacy">Privacy</Link>
          <Link to="/terms">Terms</Link>
          <Link to={dev ? "/home" : "/sign-in"}>{dev ? "Open workspace" : "Log in"}</Link>
          <EnterLink className="pl-btn" testId="landing-final-cta">Open your studio</EnterLink>
        </div>
      </footer>
    </div>
  );
}

export default function Landing() {
  return (
    <MarketingLenis>
      <LandingInner />
    </MarketingLenis>
  );
}
