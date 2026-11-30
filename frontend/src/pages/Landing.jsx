import { useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowRight, Check, Loader2, Minus } from "lucide-react";
import { API } from "@/lib/api";
import { useAuthMode } from "@/context/AuthMode";
import { PLANS } from "@/lib/plans";
import { PlatformGlyph } from "@/components/common";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { cn } from "@/lib/utils";

const ease = [0.2, 0, 0, 1];

const WEEK = [
  { day: "Mon", time: "08:40", generic: "Excited to share some thoughts on client relationships and communication strategies that drive results.", yours: "We almost lost the account in week two. What saved it was one question: what would make you look good to your boss?" },
  { day: "Tue", time: "09:12", generic: "Here are three key takeaways from a recent podcast episode you should definitely listen to.", yours: "Three things from a podcast this week. The third one took two years to admit out loud." },
  { day: "Wed", time: "12:05", generic: "Pricing strategy is important for sustainable business growth. Here is why you should revisit yours.", yours: "We raised the price. Two customers left. Revenue went up. Your price is a filter." },
  { day: "Thu", time: "08:55", generic: "The best discovery calls start with the right questions. A thread on what we ask first.", yours: "The question I ask on every first call, before the deck, before the price." },
  { day: "Fri", time: "10:30", generic: "Consistency is the secret to growing your audience. Post every day and watch what happens.", yours: "I posted every day for a year. Most of it was filler. The four that brought clients all had a real opinion." },
];

function Reveal({ children, className, delay = 0 }) {
  const reduce = useReducedMotion();
  if (reduce) return <div className={className}>{children}</div>;
  return (
    <motion.div initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-60px" }} transition={{ duration: 0.45, delay, ease }} className={className}>
      {children}
    </motion.div>
  );
}

function Words({ text }) {
  const reduce = useReducedMotion();
  const words = text.split(" ");
  return (
    <p className="font-serif text-[1.35rem] leading-[1.35] tracking-[-0.02em] text-[#171614] sm:text-[1.55rem]">
      {words.map((word, i) => (
        <motion.span key={`${word}-${i}`} className="mr-[0.28em] inline-block" initial={reduce ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, delay: reduce ? 0 : Math.min(i * 0.028, 0.45), ease }}>
          {word}
        </motion.span>
      ))}
    </p>
  );
}

function WeekStage() {
  const [index, setIndex] = useState(0);
  const [voice, setVoice] = useState(2);
  const post = WEEK[index];
  const text = voice === 0 ? post.generic : voice === 1 ? post.yours.split(". ").slice(0, 1).join(". ") + "." : post.yours;
  return (
    <div className="relative" data-testid="landing-week-stage">
      <div className="mb-3 flex items-end justify-between">
        <p className="eyebrow">Next week · already drafted</p>
        <p className="font-mono text-[11px] text-[#8A847C]">{post.day} {post.time}</p>
      </div>
      <div className="grid grid-cols-[72px_minmax(0,1fr)] gap-3 sm:grid-cols-[88px_minmax(0,1fr)]">
        <ol className="flex flex-col gap-1">
          {WEEK.map((item, i) => (
            <li key={item.day}>
              <button type="button" onClick={() => setIndex(i)} aria-pressed={i === index} className={cn("flex w-full items-baseline justify-between rounded-lg px-2 py-2 text-left transition-colors", i === index ? "bg-[#171614] text-[#F4F1EA]" : "text-[#5E5952] hover:bg-[#E9E2D6]")} data-testid={`landing-day-${item.day.toLowerCase()}`}>
                <span className="font-serif text-lg leading-none">{item.day}</span>
              </button>
            </li>
          ))}
        </ol>
        <article className="flex min-h-[280px] flex-col border border-[#E4DCD0] bg-white p-5 sm:p-6">
          <div className="mb-5 flex items-center gap-3 text-xs text-[#5E5952]">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#171614] font-serif text-sm text-[#F4F1EA]">A</span>
            <span><span className="block font-medium text-[#171614]">Alex Rivera</span>Founder · studio</span>
            <PlatformGlyph platform="linkedin" size={16} className="ml-auto" />
          </div>
          <AnimatePresence mode="wait">
            <motion.div key={`${index}-${voice}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
              <Words text={text} />
            </motion.div>
          </AnimatePresence>
          <div className="mt-auto flex gap-4 pt-6 text-[12px] text-[#8A847C]">
            <span>Like</span><span>Comment</span><span>Repost</span><span>Send</span>
          </div>
        </article>
      </div>
      <label className="mt-4 block" htmlFor="landing-voice">
        <span className="mb-2 flex justify-between text-[12px] text-[#5E5952]"><span>Generic draft</span><span className="text-[#171614]">Your voice</span></span>
        <input id="landing-voice" type="range" min="0" max="2" step="1" value={voice} onChange={(e) => setVoice(Number(e.target.value))} aria-valuetext={["Generic draft", "Closer", "Your voice"][voice]} className="w-full accent-[#7A2430]" />
      </label>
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
    <div data-testid="voice-simulator" className="grid gap-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-start">
      <div>
        <p className="eyebrow">Try it on a note</p>
        <h2 className="mt-3 max-w-md font-serif text-4xl tracking-[-0.03em]">Drop a rough sentence. Read three posts.</h2>
        <p className="mt-4 max-w-md text-[15px] leading-relaxed text-[#5E5952]">This calls the same writer the workspace uses. Inside Postry it starts from posts you have already published, not a blank prompt.</p>
      </div>
      <div className="border border-[#E4DCD0] bg-white p-4 sm:p-5">
        <label className="eyebrow" htmlFor="hero-demo-input">Your rough note</label>
        <textarea id="hero-demo-input" value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={1200} className="field mt-3 resize-none font-serif text-[17px] leading-relaxed" data-testid="hero-demo-input" />
        <button onClick={run} disabled={busy || text.trim().length < 8} className="btn-primary mt-3 w-full justify-center py-3 text-sm" data-testid="hero-demo-run">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {busy ? "Writing three versions…" : "Turn it into posts"}
        </button>
        {err && <p className="mt-2 text-xs text-[#9A3412]" data-testid="hero-demo-error">{err}</p>}
        <div className="mt-4 flex gap-1" role="tablist">
          {[["linkedin", "LinkedIn"], ["x", "X"], ["thread", "Thread"]].map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cn("rounded-full px-3 py-1.5 text-xs", tab === k ? "bg-[#171614] text-[#F4F1EA]" : "text-[#5E5952] hover:bg-[#E9E2D6]")} data-testid={`voice-simulate-tab-${k}`}>{l}</button>
          ))}
        </div>
        <div className="mt-3 min-h-[160px] text-[15px] leading-relaxed text-[#29241F]" data-testid="hero-demo-output">
          <AnimatePresence mode="wait">
            <motion.p key={tab + (out ? "o" : "e")} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="whitespace-pre-wrap font-serif text-[1.15rem] leading-snug">
              {busy ? <span className="text-[#8A847C]">Reading your note…</span> : body || <span className="font-sans text-sm text-[#8A847C]">Three ready-to-post versions appear here.</span>}
            </motion.p>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

const STEPS = [
  ["Drop in anything", "Call notes, a link, a voice-memo transcript, a half sentence. Rough is the point."],
  ["It learns your voice", "Line length, how you open, and the phrases you refuse. Set them once in Brand Voice."],
  ["Review, don't rewrite", "Keep, edit, or skip each day. Or say the change in plain words with ⌘J."],
  ["Publish and reply", "Drag a draft onto the calendar. Comments and DMs wait in one inbox."],
];

function EnterLink({ plan, className, testId, children }) {
  const { dev } = useAuthMode();
  const to = dev ? "/home" : `/sign-up${plan && plan !== "free" ? `?plan=${plan}` : ""}`;
  return (
    <Link to={to} className={className} data-testid={testId} onClick={() => (plan && plan !== "free" ? localStorage.setItem("postry.plan-intent", plan) : localStorage.removeItem("postry.plan-intent"))}>
      {children}
    </Link>
  );
}

function Pricing() {
  const [yearly, setYearly] = useState(true);
  return (
    <section id="pricing" className="mx-auto max-w-6xl px-6 py-24" data-testid="landing-pricing">
      <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow">Pricing</p>
          <h2 className="mt-3 max-w-xl font-serif text-4xl tracking-[-0.03em] sm:text-5xl">Start free. Pay when the week fills itself.</h2>
        </div>
        <div className="inline-flex rounded-full border border-[#E4DCD0] bg-white p-1 text-xs">
          {[[false, "Monthly"], [true, "Yearly · save 30%"]].map(([v, l]) => (
            <button key={l} onClick={() => setYearly(v)} className="relative rounded-full px-4 py-2" data-testid={`pricing-toggle-${v ? "annual" : "monthly"}`}>
              {yearly === v && <motion.span layoutId="price-tog" className="absolute inset-0 rounded-full bg-[#171614]" transition={{ duration: 0.18 }} />}
              <span className={cn("relative", yearly === v ? "text-[#F4F1EA]" : "text-[#5E5952]")}>{l}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="mt-10 grid border border-[#E4DCD0] bg-white lg:grid-cols-3">
        {PLANS.map((p) => (
          <div key={p.key} className={cn("flex flex-col border-b border-[#E4DCD0] p-7 last:border-b-0 lg:border-b-0 lg:border-r lg:last:border-r-0", p.popular && "bg-[#171614] text-[#F4F1EA]")} data-testid={`pricing-card-${p.key}`}>
            <div className="flex items-baseline justify-between">
              <h3 className="font-serif text-3xl">{p.name}</h3>
              {p.popular && <span className="text-[11px] uppercase tracking-[0.14em] text-[#E7C3B4]">Most chosen</span>}
            </div>
            <p className={cn("mt-1 text-sm", p.popular ? "text-[#D2CBC2]" : "text-[#5E5952]")}>{p.tagline}</p>
            <p className="mt-8 flex items-baseline gap-1">
              <span className="font-serif text-5xl tabular-nums">${yearly ? p.yearly : p.monthly}</span>
              <span className={p.popular ? "text-[#D2CBC2]" : "text-[#5E5952]"}>/mo</span>
            </p>
            <p className="mt-1 h-4 text-xs text-[#8A847C]">{p.monthly ? (yearly ? `$${p.yearly * 12} billed yearly` : "billed monthly") : "free, no card"}</p>
            <p className={cn("mt-6 text-sm font-medium", p.popular ? "text-[#F4F1EA]" : "text-[#171614]")}>{p.ai}<br />{p.seats}</p>
            <ul className="mt-5 flex-1 space-y-2 text-sm">
              {p.features.map((f) => <li key={f} className="flex gap-2"><Check className={cn("mt-0.5 h-4 w-4 shrink-0", p.popular ? "text-[#E7C3B4]" : "text-[#7A2430]")} />{f}</li>)}
            </ul>
            <EnterLink plan={p.key} className={cn("mt-8 justify-center py-3 text-sm", p.popular ? "btn-secondary border-0 bg-[#F4F1EA] text-[#171614] hover:bg-white" : "btn-primary")} testId={`upgrade-plan-${p.key}-btn`}>
              {p.key === "free" ? "Start free" : `Choose ${p.name}`} <ArrowRight className="h-4 w-4" />
            </EnterLink>
          </div>
        ))}
      </div>
      <p className="mt-4 text-xs text-[#8A847C]">Prices in USD. Change or cancel from the workspace. Drafts stay yours.</p>
    </section>
  );
}

const COMPARE = [
  ["Free plan, no card", true, false],
  ["Try the writer before an account", true, false],
  ["One inbox for DMs and comments", true, false],
  ["Owner approval before a post goes live", true, false],
  ["Writes from your past posts", true, true],
  ["A week of drafts to keep, edit or skip", true, true],
  ["Plain-language edits (⌘J)", true, true],
];

const FAQ = [
  ["Will people be able to tell it's AI?", "Postry writes from your own examples and notes, and you approve every line. Phrases you ban in Brand Voice are never used."],
  ["Which platforms can I publish to today?", "Bluesky publishes live today. LinkedIn, X, Instagram, Threads, Facebook, TikTok and YouTube connect through their official APIs and are rolling out. Postry never automates logins or likes."],
  ["What counts as an AI request?", "One generation, rewrite, reply suggestion or assistant answer. The meter is always visible in Billing."],
  ["Can my team or clients use it?", "Yes. Each workspace has owner, editor and viewer roles. Editors can be required to wait for an owner before a post is scheduled or published."],
  ["Can I cancel anytime?", "Yes. Drop back to Free whenever you like. Your drafts stay in the workspace."],
];

const INBOX = [
  ["Maya O.", "Is the glaze back in stock?", "instagram", true],
  ["Daniel R.", "Can we record next month?", "linkedin", false],
  ["Priya N.", "Send the template?", "x", false],
];

export default function Landing() {
  const { dev } = useAuthMode();
  const [step, setStep] = useState(0);
  const [menu, setMenu] = useState(false);
  return (
    <div className="min-h-screen overflow-x-hidden bg-[#F4F1EA] text-[#171614]">
      <header className="sticky top-0 z-30 border-b border-[#E4DCD0]/80 bg-[#F4F1EA]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center gap-6 px-5 py-3 sm:px-6">
          <Link to="/" className="flex items-center gap-2 font-serif text-[1.65rem] tracking-[-0.03em]">
            <span className="flex h-7 w-7 items-center justify-center bg-[#7A2430] font-serif text-sm italic text-[#F4F1EA]">P</span>
            Postry
          </Link>
          <nav className="hidden items-center gap-5 text-[13px] text-[#5E5952] md:flex">
            {[["How it works", "#how"], ["Try it", "#demo"], ["Compare", "#compare"], ["Pricing", "#pricing"], ["FAQ", "#faq"]].map(([l, h]) => (
              <a key={h} href={h} className="transition-colors hover:text-[#171614]">{l}</a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            <Link to={dev ? "/home" : "/sign-in"} className="btn-ghost" data-testid="landing-sign-in-link"><span className="sm:hidden">{dev ? "Open" : "Sign in"}</span><span className="hidden sm:inline">{dev ? "Open workspace" : "Sign in"}</span></Link>
            <EnterLink className="btn-primary" testId="landing-get-started-button">Start free</EnterLink>
            <button className="btn-ghost md:hidden" aria-expanded={menu} onClick={() => setMenu((v) => !v)}>Menu</button>
          </div>
        </div>
        {menu && (
          <nav className="border-t border-[#E4DCD0] px-5 py-3 md:hidden">
            {[["How it works", "#how"], ["Try it", "#demo"], ["Compare", "#compare"], ["Pricing", "#pricing"], ["FAQ", "#faq"]].map(([l, h]) => (
              <a key={h} href={h} onClick={() => setMenu(false)} className="block py-2 text-sm">{l}</a>
            ))}
          </nav>
        )}
      </header>

      <section className="mx-auto grid max-w-6xl items-end gap-12 px-5 pb-20 pt-12 sm:px-6 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:pt-16">
        <div>
          <p className="eyebrow">Social workspace</p>
          <h1 className="mt-4 font-serif text-[3.1rem] leading-[0.92] tracking-[-0.045em] sm:text-7xl">
            Open Monday.<br />The week is <span className="mark">already written.</span>
          </h1>
          <p className="mt-6 max-w-md text-[17px] leading-relaxed text-[#5E5952]">Postry drafts the posts in your voice, puts them on a calendar, and keeps every reply in one place. You keep, edit, or skip.</p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <EnterLink className="btn-primary px-5 py-3 text-sm" testId="landing-hero-cta">Start free, no card <ArrowRight className="h-4 w-4" /></EnterLink>
            <a href="#demo" className="btn-secondary px-5 py-3 text-sm" data-testid="landing-hero-pricing">Write from a note</a>
          </div>
          <p className="mt-8 flex flex-wrap items-center gap-3 text-xs text-[#8A847C]">
            <span className="flex -space-x-1">{["linkedin", "x", "instagram", "threads", "bluesky", "youtube"].map((p) => <PlatformGlyph key={p} platform={p} size={22} className="ring-2 ring-[#F4F1EA]" />)}</span>
            Official platform APIs. No automated likes.
          </p>
        </div>
        <WeekStage />
      </section>

      <section className="border-y border-[#E4DCD0]">
        <p className="mx-auto max-w-5xl px-5 py-16 font-serif text-3xl leading-[1.25] tracking-[-0.03em] sm:px-6 sm:text-[2.6rem] sm:leading-[1.15]">
          You have something worth saying every week. A client win. A lesson from a call. An opinion you would defend at dinner.
          <span className="text-[#A39B91]"> Then the box is empty, and another week goes by.</span>
        </p>
      </section>

      <section id="how" className="mx-auto grid max-w-6xl gap-10 px-5 py-24 sm:px-6 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <div>
          <p className="eyebrow">How it works</p>
          <h2 className="mt-3 font-serif text-4xl tracking-[-0.03em] sm:text-5xl">Four moves. Then the calendar is full.</h2>
        </div>
        <ol className="border-t border-[#E4DCD0]">
          {STEPS.map(([title, body], i) => (
            <li key={title}>
              <button type="button" onClick={() => setStep(i)} className="grid w-full grid-cols-[3rem_minmax(0,1fr)] gap-4 border-b border-[#E4DCD0] py-5 text-left" aria-expanded={step === i}>
                <span className="font-mono text-xs text-[#7A2430]">0{i + 1}</span>
                <span>
                  <span className="font-serif text-2xl tracking-[-0.02em]">{title}</span>
                  <AnimatePresence initial={false}>
                    {step === i && (
                      <motion.span initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="block overflow-hidden text-sm leading-relaxed text-[#5E5952]">
                        <span className="mt-2 block">{body}</span>
                      </motion.span>
                    )}
                  </AnimatePresence>
                </span>
              </button>
            </li>
          ))}
        </ol>
      </section>

      <section id="demo" className="border-y border-[#E4DCD0] bg-[#EFEAE1]">
        <div className="mx-auto max-w-6xl px-5 py-20 sm:px-6"><VoiceSimulator /></div>
      </section>

      <section id="features" className="mx-auto max-w-6xl px-5 py-24 sm:px-6">
        <div className="grid items-end gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div>
            <p className="eyebrow">After the draft</p>
            <h2 className="mt-3 font-serif text-4xl tracking-[-0.03em] sm:text-5xl">Replies should not live in five apps.</h2>
            <p className="mt-4 max-w-md text-[15px] leading-relaxed text-[#5E5952]">DMs, comments and mentions land in one queue. Postry drafts the reply in the same voice, and you send it.</p>
          </div>
          <div className="border border-[#E4DCD0] bg-white">
            {INBOX.map(([name, message, platform, open]) => (
              <div key={name} className={cn("flex items-center gap-3 border-b border-[#E4DCD0] px-4 py-3 last:border-b-0", open && "bg-[#F8F1EC]")}>
                <PlatformGlyph platform={platform} size={18} />
                <div className="min-w-0">
                  <div className="text-sm font-medium">{name}</div>
                  <div className="truncate text-sm text-[#5E5952]">{message}</div>
                </div>
                {open && <span className="ml-auto text-[11px] uppercase tracking-[0.12em] text-[#7A2430]">Open</span>}
              </div>
            ))}
            <p className="px-4 py-4 font-serif text-lg leading-snug">It is back Friday. Twenty pieces. I can hold one if you want it.</p>
          </div>
        </div>

        <div className="mt-20 grid gap-10 lg:grid-cols-[220px_minmax(0,1fr)]">
          <div>
            <p className="eyebrow">Calendar</p>
            <h2 className="mt-3 font-serif text-3xl tracking-[-0.03em]">A week you can drag.</h2>
            <p className="mt-3 text-sm leading-relaxed text-[#5E5952]">Month, week and day. Hover a post to read it. Drop a draft on a morning and it is scheduled.</p>
          </div>
          <div className="grid grid-cols-7 gap-px bg-[#E4DCD0]">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="bg-[#F4F1EA] px-2 py-2 text-[11px] text-[#8A847C]">{d}</div>)}
            {Array.from({ length: 14 }).map((_, i) => (
              <div key={i} className="min-h-[72px] bg-white p-2">
                <div className={cn("font-mono text-[11px]", i === 2 && "inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#171614] text-white")}>{i + 2}</div>
                {[1, 2, 4, 8, 9].includes(i) && <p className="mt-2 truncate border-l-2 border-[#7A2430] pl-1.5 text-[11px] leading-tight">{WEEK[i % 5].yours}</p>}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="compare" className="mx-auto max-w-4xl px-5 pb-8 sm:px-6" data-testid="landing-compare">
        <h2 className="font-serif text-4xl tracking-[-0.03em]">What stays free, and what a typical writer skips.</h2>
        <div className="mt-8 overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead>
              <tr className="border-b border-[#171614] text-left">
                <th className="py-3 font-medium" />
                <th className="px-4 py-3 font-serif text-lg">Postry</th>
                <th className="px-4 py-3 font-medium text-[#5E5952]">Typical AI writers</th>
              </tr>
            </thead>
            <tbody>
              {COMPARE.map(([label, ours, theirs]) => (
                <tr key={label} className="border-b border-[#E4DCD0]">
                  <td className="py-3.5 pr-4">{label}</td>
                  <td className="px-4">{ours ? <Check className="h-4 w-4 text-[#7A2430]" /> : <Minus className="h-4 w-4 text-[#C4BBB0]" />}</td>
                  <td className="px-4">{theirs ? <Check className="h-4 w-4 text-[#5E5952]" /> : <Minus className="h-4 w-4 text-[#C4BBB0]" />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <Pricing />

      <section id="faq" className="mx-auto max-w-3xl px-5 pb-24 sm:px-6" data-testid="landing-faq">
        <h2 className="font-serif text-4xl tracking-[-0.03em]">Questions people ask first</h2>
        <Accordion type="single" collapsible className="mt-6">
          {FAQ.map(([q, a], i) => (
            <AccordionItem key={q} value={`q${i}`} className="border-[#E4DCD0]">
              <AccordionTrigger className="text-left font-serif text-xl hover:no-underline" data-testid={`faq-item-${i}`}>{q}</AccordionTrigger>
              <AccordionContent className="text-sm leading-relaxed text-[#5E5952]">{a}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </section>

      <section className="mx-auto max-w-6xl px-5 pb-16 sm:px-6">
        <div className="flex flex-col items-start justify-between gap-8 border-t border-[#171614] py-12 sm:flex-row sm:items-end">
          <h2 className="max-w-xl font-serif text-4xl tracking-[-0.03em] sm:text-6xl">Next Monday, <span className="mark">already written.</span></h2>
          <EnterLink className="btn-primary px-6 py-3.5 text-sm" testId="landing-final-cta">Open your studio <ArrowRight className="h-4 w-4" /></EnterLink>
        </div>
      </section>
      <footer className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-5 pb-10 text-xs text-[#8A847C] sm:px-6">
        <span className="font-serif text-base text-[#171614]">Postry</span>
        <span>© {new Date().getFullYear()}</span>
        <a href="#pricing" className="ml-auto hover:text-[#171614]">Pricing</a>
        <a href="#faq" className="hover:text-[#171614]">FAQ</a>
        <Link to={dev ? "/home" : "/sign-in"} className="hover:text-[#171614]">{dev ? "Open workspace" : "Sign in"}</Link>
      </footer>
    </div>
  );
}
