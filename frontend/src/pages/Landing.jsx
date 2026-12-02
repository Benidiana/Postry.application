import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useReducedMotion } from "framer-motion";
import { Check } from "lucide-react";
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
  { day: "Tuesday", time: "9:12", text: "We almost lost the account in week two.\n\nWhat saved it wasn't a better deck. It was one question: what would make you look good to your boss?\n\nAsk it on the first call." },
  { day: "Wednesday", time: "12:05", text: "We raised the price. Two customers left.\n\nRevenue went up, and the ones who stayed give better feedback.\n\nYour price is a filter." },
  { day: "Friday", time: "10:30", text: "I posted every day for a year. Most of it was filler.\n\nThe four posts that brought clients all had one thing in common: a real opinion." },
];

const NETWORKS = [
  { name: "LinkedIn", platform: "linkedin", top: "2%", left: "0%", line: "Ask it on the first call." },
  { name: "X", platform: "x", top: "30%", left: "1%", line: "Your price is a filter." },
  { name: "Instagram", platform: "instagram", top: "58%", left: "0%", line: "Four posts that brought clients." },
  { name: "Bluesky", platform: "bluesky", top: "2%", right: "0%", line: "A real opinion, kept short." },
  { name: "TikTok", platform: "tiktok", top: "30%", right: "1%", line: "Post when it is ready." },
  { name: "YouTube", platform: "youtube", top: "58%", right: "0%", line: "One question saved the account." },
];

const HERO_PLATFORMS = ["linkedin", "x", "instagram", "bluesky", "tiktok", "youtube"];

function Deck() {
  const reduce = useReducedMotion();
  const stage = useRef(null);
  const [index, setIndex] = useState(0);
  const [count, setCount] = useState(reduce ? 999 : 0);
  const draft = DRAFTS[index];
  const words = draft.text.split(/(\s+)/);

  useEffect(() => {
    if (reduce) return undefined;
    setCount(0);
    const total = words.filter((w) => w.trim()).length;
    const tick = setInterval(() => {
      setCount((n) => (n >= total ? n : n + 1));
    }, 55);
    const next = setTimeout(() => setIndex((i) => (i + 1) % DRAFTS.length), 5200);
    return () => { clearInterval(tick); clearTimeout(next); };
  }, [index, reduce]); // eslint-disable-line react-hooks/exhaustive-deps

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
    <div
      className="pl-stage"
      data-testid="landing-week-stage"
      ref={stage}
      onMouseMove={tilt}
      onMouseLeave={() => {
        stage.current?.style.setProperty("--tilt-x", "0px");
        stage.current?.style.setProperty("--tilt-y", "0px");
      }}
    >
      {NETWORKS.map((net, i) => (
        <article
          key={net.name}
          className="pl-float"
          style={{ top: net.top, left: net.left, right: net.right, animationDelay: `${i * 0.4}s`, animationDuration: `${6.5 + i * 0.45}s` }}
          aria-hidden="true"
        >
          <div className="pl-bubble">
            <PlatformGlyph platform={net.platform} size={16} />
            <b>{net.name}</b>
            <p>{net.line}</p>
          </div>
        </article>
      ))}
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
            <span>Step</span>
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
        <DotWave variant="dark" density={0.9} fade="bottom" />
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

      <ScrollChapter className="pl-pain pl-reveal" fadeEdges>
        <div className="pl-wrap pl-chapter-copy">
          <p className="pl-kicker">Sound familiar?</p>
          <p className="pl-lit">You have something worth saying every week. A client win. A lesson from a call. An opinion you'd defend at dinner. Then you open the composer, and the box is <em>empty, and another week goes by.</em></p>
        </div>
      </ScrollChapter>

      <section id="products" className="pl-story pl-reveal" data-testid="landing-products">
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

      <ScrollChapter id="visibility" className="pl-visibility pl-reveal" pin pinVh={120} data-testid="landing-visibility">
        {({ progress }) => (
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
        )}
      </ScrollChapter>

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
