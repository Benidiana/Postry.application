import { useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Check, Loader2, Minus, Wand2 } from "lucide-react";
import { API } from "@/lib/api";
import { useAuthMode } from "@/context/AuthMode";
import { PLANS } from "@/lib/plans";
import { PlatformGlyph } from "@/components/common";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { cn } from "@/lib/utils";

const ease = [0.16, 1, 0.3, 1];
const Reveal = ({ children, delay = 0, className }) => (
  <motion.div initial={{ opacity: 0, y: 18 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-80px" }} transition={{ duration: 0.6, delay, ease }} className={className}>{children}</motion.div>
);
const SAMPLE_NOTE = "Lost a big client in week two. What saved it was asking: what would make you look good to your boss?";

function VoiceSimulator() {
  const [text, setText] = useState(SAMPLE_NOTE);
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
    <div className="ai-ring rounded-[28px] bg-white/80 p-2 shadow-[0_40px_120px_-40px_rgba(140,61,73,0.35)] backdrop-blur-2xl" data-testid="voice-simulator">
      <div className="rounded-[22px] border border-[#F0E6DE] bg-[#FFFDFB]">
        <div className="flex items-center gap-2 border-b border-[#F0E6DE] px-4 py-3">
          <span className="flex gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-[#EBDDD8]" /><i className="h-2.5 w-2.5 rounded-full bg-[#EBDDD8]" /><i className="h-2.5 w-2.5 rounded-full bg-[#EBDDD8]" /></span>
          <span className="ml-2 font-mono text-[10px] uppercase tracking-[0.2em] text-[#A8A29E]">Live demo · real AI, no sign-up</span>
        </div>
        <div className="p-4">
          <label className="eyebrow text-[10px]">Your rough note</label>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={1200} className="mt-2 w-full resize-none rounded-xl border border-[#EBE3DA] bg-[#FAF8F5] p-3 text-sm leading-relaxed outline-none focus:border-[#9E4A56]" data-testid="hero-demo-input" />
          <button onClick={run} disabled={busy || text.trim().length < 8} className="btn-primary mt-3 w-full justify-center rounded-xl py-3 text-sm" data-testid="hero-demo-run">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />} {busy ? "Writing three versions…" : "Turn it into posts"}
          </button>
          {err && <p className="mt-2 text-xs text-[#B4412F]" data-testid="hero-demo-error">{err}</p>}
          <div className="mt-4 flex gap-1 rounded-xl bg-[#F4EFEA] p-1">
            {[["linkedin", "LinkedIn"], ["x", "X post"], ["thread", "Thread"]].map(([k, l]) => (
              <button key={k} onClick={() => setTab(k)} className="relative flex-1 rounded-lg py-1.5 text-xs" data-testid={`voice-simulate-tab-${k}`}>
                {tab === k && <motion.span layoutId="demo-tab" className="absolute inset-0 rounded-lg bg-white shadow-sm" />}
                <span className={cn("relative", tab === k ? "text-[#1C1917]" : "text-[#78716C]")}>{l}</span>
              </button>
            ))}
          </div>
          <div className="mt-3 min-h-[180px] rounded-xl border border-[#F0E6DE] bg-white p-4 text-[13px] leading-relaxed text-[#292524]" data-testid="hero-demo-output">
            <AnimatePresence mode="wait">
              <motion.p key={tab + (out ? "o" : "e")} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="whitespace-pre-wrap">
                {busy ? <span className="text-[#A8A29E]">Reading your note…</span> : body || <span className="text-[#A8A29E]">Three ready-to-post versions appear here. Inside Postry they're written from your own past posts.</span>}
              </motion.p>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </div>
  );
}

const MockWeekly = () => (
  <div className="space-y-2">
    {[["Mon", "We almost lost our biggest client in week two.", "keep"], ["Tue", "Your price is a filter. Use it.", "edit"], ["Wed", "Three questions I ask on every first call.", "skip"]].map(([d, t, s]) => (
      <div key={d} className="flex items-center gap-3 rounded-xl border border-[#EBE3DA] bg-white px-3 py-2.5 text-[13px]">
        <span className="w-8 font-mono text-[11px] text-[#A8A29E]">{d}</span><span className="flex-1 truncate">{t}</span>
        <span className={cn("rounded-full px-2.5 py-1 text-[11px] font-medium", s === "keep" ? "bg-[#1C1917] text-white" : s === "edit" ? "border border-[#E0D7CD] bg-[#F4EFEA]" : "text-[#A8A29E]")}>{s === "keep" ? "Keep" : s === "edit" ? "Edit" : "Skip"}</span>
      </div>
    ))}
  </div>
);
const MockInbox = () => (
  <div className="grid grid-cols-[1fr_1.3fr] overflow-hidden rounded-xl border border-[#EBE3DA] bg-white text-[12px]">
    <div className="border-r border-[#F0E6DE]">{[["Maya O.", "Is the blush glaze back?", "instagram", true], ["Daniel R.", "Podcast next month?", "linkedin", false], ["Priya N.", "Template please!", "x", false]].map(([n, m, pl, u]) => (
      <div key={n} className={cn("flex items-center gap-2 border-b border-[#F4EFEA] px-3 py-2.5", u && "bg-[#FBF4F3]")}><PlatformGlyph platform={pl} size={16} /><div className="min-w-0"><div className="font-semibold">{n}</div><div className="truncate text-[#78716C]">{m}</div></div></div>
    ))}</div>
    <div className="space-y-2 bg-[#FBF9F6] p-3">
      <div className="w-4/5 rounded-xl rounded-tl-sm border border-[#EBE3DA] bg-white px-3 py-2">Is the blush glaze back? The site says sold out.</div>
      <div className="rounded-lg border border-[#EBDDD8] bg-white p-2 text-[11px] text-[#57534E]"><span className="font-semibold text-[#8C3D49]">Suggested reply · </span>It's back Friday, 20 pieces only. Want me to hold one?</div>
    </div>
  </div>
);
const MockCalendar = () => (
  <div className="grid grid-cols-7 gap-1 text-[10px]">
    {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <div key={i} className="pb-1 text-center text-[#A8A29E]">{d}</div>)}
    {Array.from({ length: 14 }).map((_, i) => (
      <div key={i} className="h-14 rounded-lg border border-[#F0E6DE] bg-white p-1">
        <div className="font-mono text-[#A8A29E]">{i + 3}</div>
        {[1, 3, 4, 8, 10, 11].includes(i) && <div className={cn("mt-1 h-2 rounded-sm", i % 2 ? "bg-[#EBDDD8]" : "bg-[#1C1917]/80")} />}
      </div>
    ))}
  </div>
);
const MockAsk = () => (
  <div className="rounded-xl border border-[#EBE3DA] bg-white p-3 text-[12px]">
    <div className="mb-2 flex items-center gap-2 text-[#A8A29E]"><span className="rounded border border-[#E7DFD5] px-1.5 font-mono text-[10px]">⌘J</span>Ask Postry</div>
    <div className="ml-8 rounded-xl rounded-tr-sm bg-[#1C1917] px-3 py-2 text-white">Shorter, and end with a question</div>
    <div className="mt-2 rounded-lg bg-[#FBF4F3] px-3 py-2 text-[#292524]">Posting less made us more money. What would you stop doing first?</div>
  </div>
);

const STEPS = [
  ["Drop in anything", "Call notes, a link, a voice memo transcript, a half-sentence. Rough is the point."],
  ["It learns your voice", "Paste a few posts you're proud of. Postry maps your line length, openings and the words you never use."],
  ["Review, don't rewrite", "Rewrite, shorten, stronger hook — or just ask in plain words with ⌘J. Every change is undoable."],
  ["Publish and reply", "Drag drafts onto the calendar, then answer every DM and comment from one inbox."],
];
const BENTO = [
  [MockWeekly, "A week of drafts, every Monday", "Postry writes next week from your voice and what you've already posted. Keep schedules it, Edit opens it, Skip removes it.", ""],
  [MockInbox, "One inbox for every reply", "DMs, comments and mentions in one queue, with a reply drafted in your tone and a summary of every thread.", ""],
  [MockAsk, "Edit by asking", "⌘J opens an assistant that sees the post you're on. Say what you want changed; it edits in place and you can undo.", ""],
  [MockCalendar, "A calendar made for publishing", "Month, week and day views. Drag to reschedule, hover to preview, unscheduled drafts waiting in the margin.", ""],
];
const COMPARE = [
  ["Free plan forever", true, false], ["Sign up with any email", true, false], ["Try the AI before signing up", true, false],
  ["Unified inbox for DMs & comments", true, false], ["Community moderation with bulk actions", true, false],
  ["Writes from your past posts", true, true], ["Weekly drafts to keep, edit or skip", true, true], ["Viral post library", true, true], ["Plain-language edits (⌘J)", true, true],
];
const FAQ = [
  ["Will people be able to tell it's AI?", "Postry writes from your own examples and notes, and you approve every line. Banned phrases you set in Brand Voice are never used."],
  ["Which platforms can I publish to today?", "Bluesky publishes live today. LinkedIn, X, Instagram, Threads, Facebook, TikTok and YouTube connect through their official APIs and are rolling out. We'll never automate logins or likes."],
  ["What counts as an AI request?", "One generation, rewrite, reply suggestion or assistant answer. Your usage meter is always visible in Billing. No hidden credits per word."],
  ["Can my team or clients use it?", "Yes. Each workspace has owner, editor and viewer roles with an audit log. Studio includes unlimited seats."],
  ["Can I cancel anytime?", "Yes. Plans are monthly or yearly and you can drop back to Free whenever you like. Your drafts stay yours."],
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
    <section id="pricing" className="mx-auto max-w-6xl px-6 py-28" data-testid="landing-pricing">
      <Reveal className="text-center">
        <div className="eyebrow mb-4">Pricing</div>
        <h2 className="font-serif text-4xl tracking-tight sm:text-5xl">Start free. Upgrade when it pays for itself.</h2>
        <div className="mx-auto mt-8 inline-flex rounded-full border border-[#EBE3DA] bg-white/70 p-1 text-xs">
          {[[false, "Monthly"], [true, "Yearly · save 30%"]].map(([v, l]) => (
            <button key={l} onClick={() => setYearly(v)} className="relative rounded-full px-4 py-2" data-testid={`pricing-toggle-${v ? "annual" : "monthly"}`}>
              {yearly === v && <motion.span layoutId="price-tog" className="absolute inset-0 rounded-full bg-[#1C1917]" />}
              <span className={cn("relative", yearly === v ? "text-white" : "text-[#57534E]")}>{l}</span>
            </button>
          ))}
        </div>
      </Reveal>
      <div className="mt-14 grid gap-5 lg:grid-cols-3">
        {PLANS.map((p, i) => (
          <Reveal key={p.key} delay={i * 0.08}>
            <div className={cn("relative flex h-full flex-col rounded-[24px] border p-7", p.popular ? "border-[#1C1917] bg-[#1C1917] text-[#FAF8F5] shadow-[0_30px_80px_-30px_rgba(28,25,23,0.6)]" : "border-[#EBE3DA] bg-white/80")} data-testid={`pricing-card-${p.key}`}>
              {p.popular && <span className="absolute -top-3 left-7 rounded-full bg-[#F3E3E3] px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#8C3D49]">Most chosen</span>}
              <div className="font-serif text-2xl">{p.name}</div>
              <div className={cn("text-sm", p.popular ? "text-[#D6CFC7]" : "text-[#78716C]")}>{p.tagline}</div>
              <div className="mt-6 flex items-baseline gap-1">
                <span className="font-serif text-5xl">${yearly ? p.yearly : p.monthly}</span><span className={p.popular ? "text-[#D6CFC7]" : "text-[#78716C]"}>/mo</span>
              </div>
              <div className={cn("mt-1 h-4 text-xs", p.popular ? "text-[#A8A29E]" : "text-[#A8A29E]")}>{p.monthly ? (yearly ? `$${p.yearly * 12} billed yearly` : "billed monthly") : "free forever"}</div>
              <div className={cn("mt-6 space-y-1 border-y py-4 text-sm font-medium", p.popular ? "border-white/10" : "border-[#F0E6DE]")}><div>{p.ai}</div><div>{p.seats}</div></div>
              <ul className="mt-5 flex-1 space-y-2.5 text-sm">
                {p.features.map((f) => <li key={f} className="flex gap-2"><Check className={cn("mt-0.5 h-4 w-4 shrink-0", p.popular ? "text-[#EAC8CD]" : "text-[#9E4A56]")} />{f}</li>)}
              </ul>
              <EnterLink plan={p.key} className={cn("mt-8 justify-center rounded-full py-3 text-sm", p.popular ? "btn-secondary border-0 bg-[#FAF8F5]" : "btn-primary")} testId={`upgrade-plan-${p.key}-btn`}>
                {p.key === "free" ? "Start free" : `Choose ${p.name}`} <ArrowRight className="h-4 w-4" />
              </EnterLink>
            </div>
          </Reveal>
        ))}
      </div>
      <p className="mt-6 text-center text-xs text-[#A8A29E]">Prices in USD. Taxes calculated at checkout. Change or cancel anytime.</p>
    </section>
  );
}

export default function Landing() {
  const { dev } = useAuthMode();
  return (
    <div className="relative min-h-screen overflow-x-hidden bg-[#FAF8F5] text-[#1C1917]">
      <header className="sticky top-0 z-30 border-b border-transparent bg-[#FAF8F5]/70 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center gap-8 px-6 py-4">
          <span className="flex items-center gap-2 font-serif text-2xl tracking-tight"><span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#1C1917] text-sm italic text-[#F3E3E3]">P</span>Postry</span>
          <nav className="hidden gap-6 text-sm text-[#57534E] md:flex">
            {[["How it works", "#how"], ["Features", "#features"], ["Compare", "#compare"], ["Pricing", "#pricing"], ["FAQ", "#faq"]].map(([l, h]) => <a key={h} href={h} className="transition-colors hover:text-[#1C1917]">{l}</a>)}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <Link to={dev ? "/home" : "/sign-in"} className="btn-ghost" data-testid="landing-sign-in-link">{dev ? "Open workspace" : "Sign in"}</Link>
            <EnterLink className="btn-primary rounded-full" testId="landing-get-started-button">Start free <ArrowRight className="h-3.5 w-3.5" /></EnterLink>
          </div>
        </div>
      </header>

      <section className="relative mx-auto grid max-w-6xl items-start gap-14 px-6 pb-24 pt-14 lg:grid-cols-[1.05fr_1fr] lg:pt-20">
        <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease }}>
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-[#EAC8CD] bg-white/70 px-3 py-1 text-xs text-[#8C3D49]">Write, publish and reply in one place</div>
          <h1 className="font-serif text-5xl leading-[1.04] tracking-tight sm:text-6xl lg:text-7xl">Sound like you. <em className="text-[#9E4A56]">Every day,</em> on every platform.</h1>
          <p className="mt-7 max-w-lg text-lg leading-relaxed text-[#57534E]">Postry turns your rough notes into posts written in your voice, fills your calendar, and answers every comment and DM from one inbox. Try it right here, no account needed.</p>
          <div className="mt-9 flex flex-wrap items-center gap-3">
            <EnterLink className="btn-primary rounded-full px-6 py-3.5 text-sm" testId="landing-hero-cta">Start free, no card <ArrowRight className="h-4 w-4" /></EnterLink>
            <a href="#pricing" className="btn-secondary rounded-full px-6 py-3.5 text-sm" data-testid="landing-hero-pricing">See pricing</a>
          </div>
          <div className="mt-10 flex flex-wrap items-center gap-3 text-xs text-[#857F78]">
            <span className="flex -space-x-1.5">{["linkedin", "x", "instagram", "threads", "bluesky", "facebook", "tiktok", "youtube"].map((p) => <PlatformGlyph key={p} platform={p} size={22} className="ring-2 ring-[#FAF8F5]" />)}</span>
            Built on official platform APIs
          </div>
        </motion.div>
        <motion.div initial={{ opacity: 0, y: 24, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.8, delay: 0.1, ease }}><VoiceSimulator /></motion.div>
      </section>

      <section className="border-y border-[#EBE3DA] bg-[#F4EFEA]/60">
        <Reveal className="mx-auto max-w-4xl px-6 py-20 text-center">
          <p className="font-serif text-3xl leading-snug text-[#1C1917] sm:text-4xl">You have something worth saying every week. A client win, a lesson from a call, an opinion you'd defend at dinner. <span className="text-[#A8A29E]">Then the box is empty, and another week goes by.</span></p>
        </Reveal>
      </section>

      <section id="how" className="mx-auto max-w-6xl px-6 py-28">
        <Reveal><div className="eyebrow mb-4">How it works</div><h2 className="max-w-2xl font-serif text-4xl tracking-tight sm:text-5xl">From a rough note to a full week of posts.</h2></Reveal>
        <div className="mt-14 grid gap-px overflow-hidden rounded-[24px] border border-[#EBE3DA] bg-[#EBE3DA] md:grid-cols-2 lg:grid-cols-4">
          {STEPS.map(([t, b], i) => (
            <Reveal key={t} delay={i * 0.06} className="bg-[#FFFDFB] p-7">
              <div className="font-mono text-xs text-[#B5707B]">0{i + 1}</div>
              <div className="mt-6 font-serif text-2xl">{t}</div>
              <p className="mt-3 text-sm leading-relaxed text-[#78716C]">{b}</p>
            </Reveal>
          ))}
        </div>
      </section>

      <section id="features" className="mx-auto max-w-6xl px-6 pb-28">
        <Reveal><div className="eyebrow mb-4">Beyond the writer</div><h2 className="max-w-2xl font-serif text-4xl tracking-tight sm:text-5xl">Writing is half the job. Postry does the other half.</h2></Reveal>
        <div className="mt-14 grid gap-5 md:grid-cols-2">
          {BENTO.map(([Mock, t, b], i) => (
            <Reveal key={t} delay={i * 0.06}>
              <div className="h-full rounded-[24px] border border-[#EBE3DA] bg-[#F7F3EE]/60 p-6 transition-shadow duration-300 hover:shadow-[0_30px_60px_-34px_rgba(28,25,23,0.25)]">
                <div className="pointer-events-none select-none" aria-hidden="true"><Mock /></div>
                <div className="mt-7 text-lg font-semibold tracking-tight">{t}</div>
                <p className="mt-2 max-w-md text-sm leading-relaxed text-[#78716C]">{b}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      <section id="compare" className="mx-auto max-w-4xl px-6 pb-28" data-testid="landing-compare">
        <Reveal><div className="eyebrow mb-4">Compare</div><h2 className="font-serif text-4xl tracking-tight sm:text-5xl">What you get that others charge for, or skip.</h2></Reveal>
        <Reveal delay={0.1} className="mt-10 overflow-hidden rounded-[24px] border border-[#EBE3DA] bg-white/80">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-[#F0E6DE] text-left text-xs text-[#78716C]"><th className="px-6 py-4 font-medium"></th><th className="px-4 py-4 font-serif text-base text-[#1C1917]">Postry</th><th className="px-4 py-4 font-medium">Typical AI post writers</th></tr></thead>
            <tbody>{COMPARE.map(([l, a, b]) => (
              <tr key={l} className="border-b border-[#F4EFEA] last:border-0"><td className="px-6 py-3.5">{l}</td>
                <td className="px-4">{a ? <Check className="h-4 w-4 text-[#9E4A56]" /> : <Minus className="h-4 w-4 text-[#C4BBB0]" />}</td>
                <td className="px-4">{b ? <Check className="h-4 w-4 text-[#78716C]" /> : <Minus className="h-4 w-4 text-[#C4BBB0]" />}</td></tr>
            ))}</tbody>
          </table>
        </Reveal>
      </section>

      <Pricing />

      <section id="faq" className="mx-auto max-w-3xl px-6 pb-28" data-testid="landing-faq">
        <Reveal><h2 className="font-serif text-4xl tracking-tight">Questions people ask first</h2></Reveal>
        <Accordion type="single" collapsible className="mt-8">
          {FAQ.map(([q, a], i) => (
            <AccordionItem key={q} value={`q${i}`} className="border-[#EBE3DA]">
              <AccordionTrigger className="text-left font-serif text-lg hover:no-underline" data-testid={`faq-item-${i}`}>{q}</AccordionTrigger>
              <AccordionContent className="text-sm leading-relaxed text-[#57534E]">{a}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </section>

      <section className="mx-auto max-w-6xl px-6 pb-20">
        <Reveal className="relative overflow-hidden rounded-[32px] bg-[#1C1917] px-8 py-20 text-center text-[#FAF8F5]">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(50%_60%_at_50%_0%,rgba(234,200,205,0.25),transparent)]" />
          <h2 className="relative font-serif text-4xl tracking-tight sm:text-6xl">Next week, <em className="text-[#EAC8CD]">already written.</em></h2>
          <EnterLink className="relative mt-10 inline-flex items-center gap-2 rounded-full bg-[#FAF8F5] px-7 py-3.5 text-sm font-medium text-[#1C1917] transition-transform hover:scale-[1.02]" testId="landing-final-cta">Open your studio free <ArrowRight className="h-4 w-4" /></EnterLink>
        </Reveal>
      </section>
      <footer className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 border-t border-[#EBE3DA] px-6 py-8 text-xs text-[#857F78]">
        <span className="font-serif text-base text-[#1C1917]">Postry</span><span>© {new Date().getFullYear()}</span>
        <a href="#pricing" className="ml-auto hover:text-[#1C1917]">Pricing</a><a href="#faq" className="hover:text-[#1C1917]">FAQ</a><Link to={dev ? "/home" : "/sign-in"} className="hover:text-[#1C1917]">{dev ? "Open workspace" : "Sign in"}</Link>
      </footer>
    </div>
  );
}
