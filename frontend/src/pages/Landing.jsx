import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useReducedMotion } from "framer-motion";
import { useAuthMode } from "@/context/AuthMode";
import { cn } from "@/lib/utils";
import "@/new-landing.css";

/** Marketing pricing cards — kept as designed on the landing page. */
const MARKETING_PLANS = [
  { key: "starter", name: "Starter", tagline: "Solo creators", monthly: 29, yearly: 19, popular: false, cta: "Start for $1", limits: [1, 300, 1, 30, 0, 0] },
  { key: "pro", name: "Pro", tagline: "Daily posters", monthly: 49, yearly: 29, popular: true, cta: "Start for $1", limits: [1, "1,000", 3, 100, 60, 1] },
  { key: "team", name: "Team", tagline: "Growing teams", monthly: 99, yearly: 79, popular: false, cta: "Get started", limits: [1, "Unlimited", 5, "Unlimited", 200, 1] },
  { key: "agency", name: "Agency", tagline: "Agencies", monthly: 199, yearly: 159, popular: false, cta: "Talk to us", limits: ["Up to 30", "Unlimited", "Unlimited", "Unlimited", 200, 1] },
];
const PLAN_LIMIT_LABELS = ["Brands", "AI credits", "Seats", "X link posts", "For You drafts", "Own AI key"];
const AGENCY_MAIL = "mailto:hello@postry.app?subject=Postry%20Agency";

const CTA_ICON = (
  <i className="ic" aria-hidden="true">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="12" width="8" height="8" rx="2" />
      <rect x="13" y="4" width="8" height="8" rx="2" />
      <path d="M7 12V9a2 2 0 0 1 2-2h4" />
    </svg>
  </i>
);

const CHEVRON = (
  <svg className="cv" viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M2.5 4.5 6 8l3.5-3.5" />
  </svg>
);

const HERO_POSTS = [
  ["Mon", "LinkedIn", "#0a66c2", "We stopped discounting in January. Revenue held. The people who left were never going to refer anyone."],
  ["Tue", "X", "#111", "Cheap customers ask for the most. Price like you mean it."],
  ["Wed", "Instagram", "#c13584", "Behind the quote: three rounds, one blunt email, and the call that saved the deal."],
  ["Thu", "Bluesky", "#1185fe", "Hot take: your onboarding email is your best sales page."],
  ["Fri", "LinkedIn", "#0a66c2", "Five weeks of messy notes became this week’s posts. No blank box in sight."],
];

const VOICE_STEPS = [
  { t: "I’m thrilled to share some thoughts on how consistency drives growth! 🚀", k: ["Wordy, upbeat", "Big announcement", "Emoji, hype, hashtags"] },
  { t: "After a year of daily posting, most of it turned out to be filler.", k: ["Medium", "A summary", "Hashtags"] },
  { t: "I posted every day for a year. Most of it was filler.", k: ["Short, punchy", "A story or a number", "Emojis, “Here’s the thing”"] },
];
const VOICE_LABELS = ["Line length", "Opens with", "Never uses"];

const REVIEW_POSTS = [
  "Three things I learned on a podcast this week. The third one took me two years.",
  "Nobody asks what a post is for. Ask that before you edit.",
  "The best sales call I had this month was the one where I said no.",
];

const ASK_BASE = "We stopped discounting in January. Revenue held. The people who left were never going to refer anyone.";
const ASK_ACTIONS = [
  { m: "Make it shorter", t: "Stopped discounting in January. Revenue held. The leavers were never going to refer anyone.", r: "Done. Cut it to three short lines." },
  { m: "Make the hook stronger", t: "Discounting was costing us more than it earned.\nWe stopped in January.\nRevenue held.", r: "Done. Opened with the sharpest claim." },
  { m: "Move it to mornings", t: `${ASK_BASE}\n\nScheduled: Thursday 8:30`, r: "Done. Moved to Thursday at 8:30." },
];

const WHO = [
  ["Founders", "You’re the face of the business and the busiest person in it. Drop in client wins and Postry turns them into posts you’d put your name on.", "Alex Rivera", "Founder · studio", "The best sales call I had this month was the one where I said no.", "A"],
  ["Newsletter writers", "You already write essays every week. Paste a link and Postry cuts it into posts that send readers back to the full piece.", "Jamie Park", "Writer · The Weekly Draft", "I rewrote the opening of this week’s essay nine times.\n\nThe one that stayed was the one I’d say out loud.", "J"],
  ["Agencies", "Many brands, one workspace. Every client gets their own voice, their own calendar and their own approvals.", "Northside Studio", "For Fieldwork Coffee", "Three roasters, one rule: if you can’t taste it, don’t write it.", "N"],
];

const FAQ = [
  ["Will people be able to tell it’s AI?", "Postry drafts from your own posts and notes, so the writing carries your phrasing. You review every post before it goes out."],
  ["Is it safe for my LinkedIn account?", "You connect with each platform’s official sign-in, and Postry only publishes posts you approve."],
  ["How is it different from ChatGPT?", "A chat tool starts from a blank prompt every time. Postry keeps your voice, your calendar and every platform in one place."],
  ["Can my team or clients use it?", "Team and Agency plans add seats and separate brands, each with its own voice."],
  ["I barely post. Will it work?", "Yes. Drop in call notes, a link or a voice memo and Postry drafts from that."],
  ["What happens after the trial?", "Starter and Pro start at $1 for 10 days, then continue at the plan price. Cancel anytime."],
];

function EnterLink({ plan, className, testId, children, icon }) {
  const { dev } = useAuthMode();
  const to = dev ? "/home" : `/sign-up${plan ? `?plan=${plan}` : ""}`;
  return (
    <Link
      to={to}
      className={className}
      data-testid={testId}
      onClick={() => (plan ? localStorage.setItem("postry.plan-intent", plan) : localStorage.removeItem("postry.plan-intent"))}
    >
      {icon ? CTA_ICON : null}
      {children}
    </Link>
  );
}

function AuthLink({ className, testId }) {
  const { dev } = useAuthMode();
  return (
    <Link to={dev ? "/home" : "/sign-in"} className={className} data-testid={testId}>
      {dev ? "Open workspace" : "Log in"}
    </Link>
  );
}

function useDropdown() {
  const [open, setOpen] = useState(null);
  const timer = useRef(0);
  const clear = () => window.clearTimeout(timer.current);
  const show = (id) => { clear(); setOpen(id); };
  const hide = () => {
    clear();
    timer.current = window.setTimeout(() => setOpen(null), 140);
  };
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") setOpen(null); };
    const onDown = (e) => {
      if (!e.target.closest?.(".dd")) setOpen(null);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("click", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("click", onDown);
      clear();
    };
  }, []);
  return { open, setOpen, show, hide, clear };
}

function HeroBoard({ reduce }) {
  const [texts, setTexts] = useState(() => HERO_POSTS.map(() => ""));
  const [badges, setBadges] = useState(() => HERO_POSTS.map(() => "Waiting"));
  const [active, setActive] = useState(-1);
  const [status, setStatus] = useState("Waiting");
  const [progress, setProgress] = useState(0);
  const timers = useRef([]);

  const clearTimers = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };
  const later = (fn, ms) => {
    const id = window.setTimeout(fn, ms);
    timers.current.push(id);
    return id;
  };

  useEffect(() => {
    if (reduce) {
      setTexts(HERO_POSTS.map((p) => p[3]));
      setBadges(HERO_POSTS.map(() => "Ready"));
      setStatus("Week ready to review");
      setProgress(100);
      setActive(-1);
      return undefined;
    }

    let cancelled = false;
    const reset = () => {
      setTexts(HERO_POSTS.map(() => ""));
      setBadges(HERO_POSTS.map(() => "Waiting"));
      setActive(-1);
      setProgress(0);
      setStatus("Waiting");
    };

    const typePost = (index) => {
      if (cancelled) return;
      const full = HERO_POSTS[index][3];
      setActive(index);
      setStatus(`Drafting ${HERO_POSTS[index][0]} · ${HERO_POSTS[index][1]}`);
      setProgress((index / HERO_POSTS.length) * 100);
      let n = 0;
      const tick = () => {
        if (cancelled) return;
        n += 2;
        setTexts((prev) => prev.map((t, i) => (i === index ? full.slice(0, n) : t)));
        if (n < full.length) later(tick, 22);
        else {
          setActive(-1);
          setBadges((prev) => prev.map((b, i) => (i === index ? "Ready" : b)));
          setTexts((prev) => prev.map((t, i) => (i === index ? full : t)));
          later(() => run(index + 1), 450);
        }
      };
      tick();
    };

    const run = (index) => {
      if (cancelled) return;
      if (index >= HERO_POSTS.length) {
        setStatus("Week ready to review");
        setProgress(100);
        later(() => {
          reset();
          later(() => run(0), 80);
        }, 4200);
        return;
      }
      typePost(index);
    };

    reset();
    later(() => run(0), 200);
    return () => {
      cancelled = true;
      clearTimers();
    };
  }, [reduce]);

  return (
    <div className="board" aria-label="Example week of posts">
      <div className="bh">
        <div>
          <b>Your week</b>
          <small>Drafted before Monday coffee</small>
        </div>
        <span id="hl" role="status" aria-live="polite">{status}</span>
      </div>
      <div className="bar"><i style={{ width: `${progress}%` }} /></div>
      <div className="cols">
        {HERO_POSTS.map(([day, network, color], i) => (
          <div className="col" key={day + network}>
            <span className="dy">{day}</span>
            <div className={cn("sl", active === i && "act")} style={{ "--c": color }}>
              <span className="pt"><i />{network}</span>
              <p>{texts[i]}</p>
              <span className={cn("bd", badges[i] !== "Ready" && "d")}>{badges[i]}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Statement() {
  const reduce = useReducedMotion();
  const ref = useRef(null);
  const [onCount, setOnCount] = useState(0);
  const words = useMemo(() => {
    const raw = "Every week you know something worth sharing. The deal you closed, the mistake you fixed, the take you keep repeating in meetings. Then you open LinkedIn, the cursor blinks, and Friday arrives with nothing posted.";
    const highlight = "Friday arrives with nothing posted.";
    const parts = raw.split(/(\s+)/);
    return parts.map((w) => ({
      text: w,
      space: !w.trim(),
      vivid: highlight.includes(w) && !!w.trim(),
    }));
  }, []);

  useEffect(() => {
    if (reduce) {
      setOnCount(words.filter((w) => !w.space).length);
      return undefined;
    }
    const onScroll = () => {
      const el = ref.current;
      if (!el) return;
      const h = el.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, (window.innerHeight * 0.85 - h.top) / (h.height + window.innerHeight * 0.25)));
      const total = words.filter((w) => !w.space).length;
      setOnCount(Math.round(p * total));
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [reduce, words]);

  let seen = 0;
  return (
    <section className="sec">
      <div className="w stm">
        <div>
          <p className="lab">The blank box</p>
          <h2 id="stm" ref={ref}>
            {words.map((w, i) => {
              if (w.space) return w.text;
              const idx = seen;
              seen += 1;
              return (
                <span key={`${i}-${w.text}`} className={cn(w.vivid && "v", idx < onCount && "on")}>
                  {w.text}
                </span>
              );
            })}
          </h2>
        </div>
        <div className="comp rv">
          <b>You</b>
          <i>What do you want to talk about?</i>
          <small>Last draft saved 3 weeks ago</small>
        </div>
      </div>
    </section>
  );
}

function VoiceCompare() {
  const [value, setValue] = useState(100);
  const step = value < 34 ? 0 : value < 67 ? 1 : 2;
  const data = VOICE_STEPS[step];
  return (
    <div className="vz">
      <div className="vh">How you write <small>from your past posts</small></div>
      <div className="box" style={{ minHeight: 58 }}>{data.t}</div>
      <div>
        {VOICE_LABELS.map((label, j) => (
          <div className="kv" key={label}><span>{label}</span><b>{data.k[j]}</b></div>
        ))}
      </div>
      <input type="range" min={0} max={100} value={value} aria-label="Generic AI to your voice" onChange={(e) => setValue(+e.target.value)} />
      <div className="rl"><span>Generic AI</span><span>You</span></div>
    </div>
  );
}

function ReviewDemo() {
  const [ri, setRi] = useState(0);
  const [kept, setKept] = useState(0);
  const done = ri >= REVIEW_POSTS.length;
  return (
    <div className="vz">
      <div className="vh">Review <small>{done ? "Done" : `${ri + 1} of ${REVIEW_POSTS.length}`}</small></div>
      <div className="box" style={{ minHeight: 90 }}>
        {done ? `All reviewed. ${kept} kept for next week.` : REVIEW_POSTS[ri]}
      </div>
      <div className="act">
        <button type="button" disabled={done} onClick={() => setRi((n) => n + 1)}>Skip</button>
        <button type="button" disabled={done}>Edit</button>
        <button
          type="button"
          className="k"
          disabled={done}
          onClick={() => { setKept((k) => k + 1); setRi((n) => n + 1); }}
        >
          Keep
        </button>
      </div>
    </div>
  );
}

function AskDemo() {
  const [msg, setMsg] = useState("Make Thursday’s post shorter");
  const [body, setBody] = useState(ASK_BASE);
  const [reply, setReply] = useState("Ready. Pick a change below.");
  const [canUndo, setCanUndo] = useState(false);
  return (
    <div className="chat">
      <div className="vh">Postry assistant</div>
      <div className="me">{msg}</div>
      <div className="box" style={{ whiteSpace: "pre-line" }}>{body}</div>
      <p className="rp">{reply}</p>
      {canUndo && (
        <button
          type="button"
          className="un"
          onClick={() => {
            setBody(ASK_BASE);
            setReply("Undone. Back to the original.");
            setCanUndo(false);
          }}
        >
          Undo
        </button>
      )}
      <div>
        {ASK_ACTIONS.map((a, i) => (
          <button
            key={a.m}
            type="button"
            className="cp"
            onClick={() => {
              setMsg(a.m);
              setBody(a.t);
              setReply(a.r);
              setCanUndo(true);
            }}
          >
            {i === 0 ? "Make it shorter" : i === 1 ? "Stronger hook" : "Move to mornings"}
          </button>
        ))}
      </div>
    </div>
  );
}

function WhoSection({ whoIndex, setWhoIndex }) {
  const w = WHO[whoIndex];
  return (
    <section className="sec" id="who">
      <div className="w who">
        <div>
          <p className="lab">Who it’s for</p>
          <h2>Built for people who <em>sell what they know.</em></h2>
          <div className="tabs" role="tablist">
            {WHO.map((row, i) => (
              <button
                key={row[0]}
                type="button"
                role="tab"
                aria-selected={whoIndex === i}
                onClick={() => setWhoIndex(i)}
              >
                {row[0]}
              </button>
            ))}
          </div>
          <p style={{ color: "var(--mut)", maxWidth: "28em", margin: 0 }}>{w[1]}</p>
        </div>
        <article className="pc lt fl" key={whoIndex}>
          <span className="eg">Example post</span>
          <div className="ph">
            <div className="av">{w[5]}</div>
            <div>
              <b>{w[2]}</b>
              <small>{w[3]}</small>
            </div>
          </div>
          <p>{w[4]}</p>
        </article>
      </div>
    </section>
  );
}

function PlanCta({ plan, className, children, icon }) {
  const { dev } = useAuthMode();
  if (plan.key === "agency") {
    return (
      <a className={className} href={AGENCY_MAIL} data-testid="pricing-cta-agency">
        {icon ? CTA_ICON : null}
        {children}
      </a>
    );
  }
  const to = dev ? "/home" : `/sign-up?plan=${plan.key}`;
  return (
    <Link
      to={to}
      className={className}
      data-testid={`pricing-cta-${plan.key}`}
      onClick={() => localStorage.setItem("postry.plan-intent", plan.key)}
    >
      {icon ? CTA_ICON : null}
      {children}
    </Link>
  );
}

function PricingSection() {
  const [yearly, setYearly] = useState(false);
  return (
    <section className="dk pr" id="pricing" data-testid="landing-pricing">
      <div className="bg" aria-hidden="true" />
      <div className="w">
        <div className="ph2">
          <div>
            <p className="lab">Pricing</p>
            <h2>Choose a plan. <em>Day one costs $1.</em></h2>
            <p style={{ margin: "14px 0 0", opacity: 0.9 }}>
              Every plan writes in your voice and publishes where you do. Bigger plans add brands, seats and AI.
            </p>
          </div>
          <div className="tg" role="group" aria-label="Billing period">
            <button type="button" aria-pressed={!yearly} data-testid="pricing-toggle-monthly" onClick={() => setYearly(false)}>Monthly</button>
            <button type="button" aria-pressed={yearly} data-testid="pricing-toggle-annual" onClick={() => setYearly(true)}>
              Yearly<b>-40%</b>
            </button>
          </div>
        </div>
        <div className="pg">
          {MARKETING_PLANS.map((p, i) => {
            const price = yearly ? p.yearly : p.monthly;
            const aside = i < 2 && !yearly
              ? `or $${p.yearly}/mo billed yearly`
              : yearly
                ? "billed yearly"
                : `or $${p.yearly}/mo billed yearly`;
            return (
              <article key={p.key} className={cn("pl", p.popular && "pro")} data-testid={`pricing-card-${p.key}`}>
                <h3>
                  {p.name}
                  {p.popular ? <span className="mp">Most popular</span> : null}
                </h3>
                <small>{p.tagline}</small>
                <div className="pp">
                  {yearly ? <s>${p.monthly}</s> : null}
                  ${price}
                  <span>/mo</span>
                </div>
                <div className="bn">{aside}</div>
                <div className="lim">
                  {p.limits.map((v, j) => {
                    const shown = v === 0 ? "–" : v === 1 ? "✓" : v;
                    return (
                      <div key={PLAN_LIMIT_LABELS[j]}>
                        <span>{PLAN_LIMIT_LABELS[j]}</span>
                        <b>{shown}</b>
                      </div>
                    );
                  })}
                </div>
                <PlanCta plan={p} className={cn("btn", p.popular ? "cr" : "gl")} icon={p.popular}>
                  {p.cta}
                </PlanCta>
              </article>
            );
          })}
        </div>
        <p className="nt">$1 for your first 10 days on Starter and Pro. Change or cancel your plan anytime.</p>
      </div>
    </section>
  );
}

export default function Landing() {
  const reduce = useReducedMotion();
  const { hash } = useLocation();
  const { open, setOpen, show, hide } = useDropdown();
  const [whoIndex, setWhoIndex] = useState(0);
  const [navOn, setNavOn] = useState(false);
  const [prog, setProg] = useState(0);

  useEffect(() => {
    document.documentElement.classList.add("nl-active");
    document.title = "Postry — sound like you, everywhere you post";
    return () => {
      document.documentElement.classList.remove("nl-active");
    };
  }, []);

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      const H = document.documentElement.scrollHeight - window.innerHeight;
      setNavOn(y > window.innerHeight * 0.5 || y > 380);
      setProg(H > 0 ? (y / H) * 100 : 0);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    const nodes = document.querySelectorAll(".nl .rv");
    if (reduce || !("IntersectionObserver" in window)) {
      nodes.forEach((n) => n.classList.add("in"));
      return undefined;
    }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add("in");
          io.unobserve(e.target);
        }
      });
    }, { threshold: 0.15 });
    nodes.forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, [reduce]);

  useEffect(() => {
    const id = (hash || window.location.hash || "").replace(/^#/, "");
    if (!id) return undefined;
    const t = window.setTimeout(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    }, 80);
    return () => window.clearTimeout(t);
  }, [hash, reduce]);

  const jumpWho = (i) => (e) => {
    setWhoIndex(i);
    setOpen(null);
  };

  return (
    <div className="nl" data-testid="landing-root">
      <nav id="nav" className={cn(navOn && "on")}>
        <div className="w">
          <Link className="logo" to="/welcome" aria-label="Postry home"><i>P</i>Postry</Link>
          <div className="lk">
            <div
              className={cn("dd", open === "product" && "open")}
              onMouseEnter={() => show("product")}
              onMouseLeave={hide}
            >
              <button
                className="tr"
                type="button"
                aria-expanded={open === "product"}
                aria-haspopup="true"
                onClick={() => setOpen(open === "product" ? null : "product")}
              >
                Product{CHEVRON}
              </button>
              <div className="mg">
                <a className="ft2" href="#how" onClick={() => setOpen(null)}>
                  {CTA_ICON}
                  <b>Voice-matched drafts</b>
                  <span>Your whole week, written the way you actually sound.</span>
                </a>
                <div className="ml">
                  <a className="mgi" href="#how" onClick={() => setOpen(null)}><b>Learns your voice</b><span>Studies your past posts first.</span></a>
                  <a className="mgi" href="#how" onClick={() => setOpen(null)}><b>One calendar</b><span>Every platform, scheduled together.</span></a>
                  <a className="mgi" href="#ask" onClick={() => setOpen(null)}><b>Edit by talking</b><span>Change any post in plain words.</span></a>
                </div>
              </div>
            </div>
            <div
              className={cn("dd", open === "who" && "open")}
              onMouseEnter={() => show("who")}
              onMouseLeave={hide}
            >
              <button
                className="tr"
                type="button"
                aria-expanded={open === "who"}
                aria-haspopup="true"
                onClick={() => setOpen(open === "who" ? null : "who")}
              >
                Who it’s for{CHEVRON}
              </button>
              <div className="mg">
                <a className="ft2" href="#who" onClick={() => setOpen(null)}>
                  {CTA_ICON}
                  <b>Built for experts</b>
                  <span>People whose work is what they know.</span>
                </a>
                <div className="ml">
                  <a className="mgi" href="#who" onClick={jumpWho(0)}><b>Founders</b><span>Turn client wins into posts.</span></a>
                  <a className="mgi" href="#who" onClick={jumpWho(1)}><b>Newsletter writers</b><span>Cut essays into posts.</span></a>
                  <a className="mgi" href="#who" onClick={jumpWho(2)}><b>Agencies</b><span>Many brands, one workspace.</span></a>
                </div>
              </div>
            </div>
            <a href="#pricing">Pricing</a>
            <a href="#faq">FAQ</a>
          </div>
          <div className="nr">
            <AuthLink className="btn gl sm lg" testId="landing-sign-in-link" />
            <EnterLink plan="starter" className="btn cr sm" testId="landing-get-started-button" icon>Start for $1</EnterLink>
          </div>
        </div>
        <div className="prog" style={{ width: `${prog}%` }} />
      </nav>

      <header className="hero">
        <div className="bg" aria-hidden="true" />
        <div className="w hg">
          <div>
            <a className="ann" href="#how"><b>New</b>A full week of posts, drafted for you</a>
            <h1>Sound like you. <em>Everywhere you post.</em></h1>
            <p className="sub">Postry studies how you write, drafts your whole week for every platform, then waits for your yes.</p>
            <div className="ctas">
              <EnterLink plan="starter" className="btn cr" testId="landing-hero-cta" icon>Start for $1</EnterLink>
              <a className="btn gl" href="#how" data-testid="landing-hero-how">See how it works</a>
            </div>
            <p className="mi">$1 for 10 days · Cancel anytime</p>
          </div>
          <HeroBoard reduce={!!reduce} />
        </div>
      </header>

      <Statement />

      <section className="sec how" id="how" style={{ paddingTop: 0 }}>
        <div className="w">
          <p className="lab">How it works</p>
          <h2>Notes in. <em>A full week out.</em></h2>
          <div className="row rv">
            <div className="tx">
              <div className="num">01</div>
              <h3>Feed it your raw material.</h3>
              <p>Meeting notes, a link, a voice memo, a podcast you guested on. Messy is fine.</p>
            </div>
            <div className="vz">
              <div className="vh">Postry assistant</div>
              <span className="cp">Call notes · Tue</span>
              <span className="cp">podcast-ep-112.mp3</span>
              <span className="cp">blog link</span>
              <div className="box">Draft next week from these. Start with LinkedIn.</div>
            </div>
          </div>
          <div className="row rv">
            <div className="tx">
              <div className="num">02</div>
              <h3>It studies your voice.</h3>
              <p>Postry reads your past posts before it writes a word: your rhythm, your openers, the phrases you avoid. Drag to compare.</p>
            </div>
            <VoiceCompare />
          </div>
          <div className="row rv">
            <div className="tx">
              <div className="num">03</div>
              <h3>Every platform, one calendar.</h3>
              <p>Each post is rewritten for where it lands and placed on your calendar. You open next week and it’s already full.</p>
            </div>
            <div className="vz">
              <div className="vh">Next week <small>7 posts</small></div>
              <div className="cal">
                <div>Mon<i style={{ background: "#111" }}>X</i></div>
                <div>Tue<i style={{ background: "#0a66c2" }}>LinkedIn</i><i style={{ background: "#111" }}>X</i></div>
                <div>Wed<i style={{ background: "#1185fe" }}>Bluesky</i></div>
                <div>Thu<i style={{ background: "#0a66c2" }}>LinkedIn</i><i style={{ background: "#c13584" }}>Instagram</i></div>
                <div>Fri<i style={{ background: "#1185fe" }}>Bluesky</i></div>
              </div>
            </div>
          </div>
          <div className="row rv">
            <div className="tx">
              <div className="num">04</div>
              <h3>You approve everything.</h3>
              <p>Keep it, tweak it or bin it. Nothing publishes without your yes.</p>
            </div>
            <ReviewDemo />
          </div>
        </div>
      </section>

      <section className="dk sec" id="ask">
        <div className="bg" aria-hidden="true" />
        <div className="w ask">
          <div>
            <p className="lab">Postry assistant</p>
            <h2>Edit by <em>talking to it.</em></h2>
            <p>Tighter. A bolder opening. A different day. Type it like you’d text a colleague and the post updates in place. Undo is always one click away.</p>
          </div>
          <AskDemo />
        </div>
      </section>

      <WhoSection whoIndex={whoIndex} setWhoIndex={setWhoIndex} />
      <PricingSection />

      <section className="sec" id="faq">
        <div className="w">
          <h2 style={{ textAlign: "center" }}>Before <em>you ask</em></h2>
          <div className="fq">
            {FAQ.map(([q, a]) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <footer className="dk ft">
        <div className="bg" aria-hidden="true" />
        <div className="w">
          <h2>Monday morning, <em>already written.</em></h2>
          <div className="ctas" style={{ marginTop: 28 }}>
            <EnterLink plan="starter" className="btn cr" testId="landing-final-cta" icon>Start for $1</EnterLink>
          </div>
          <p className="mi">$1 for 10 days · Cancel anytime</p>
          <div className="wm" aria-hidden="true">Postry</div>
          <div className="fb">
            <span>© {new Date().getFullYear()} Postry</span>
            <span>
              Imprint
              {" · "}
              <Link to="/privacy">Privacy</Link>
              {" · "}
              <Link to="/terms">Terms</Link>
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
