import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { useReducedMotion } from "framer-motion";
import { PlatformGlyph } from "@/components/common";
import { cn } from "@/lib/utils";

const WRITE_NOTE = "Lost the account in week two.";
const WRITE_DRAFT = "We almost lost the account in week two. What saved it was one question.";

const PLAN_DAYS = [
  { day: "Mon", chip: "Hook", hot: false },
  { day: "Tue", chip: "For you", hot: true },
  { day: "Wed", chip: "Lesson", hot: false },
  { day: "Thu", chip: null, hot: false },
  { day: "Fri", chip: "Offer", hot: false },
  { day: "Sat", chip: null, hot: false },
  { day: "Sun", chip: "Recap", hot: false },
];

const SHIP_NETS = ["linkedin", "x", "instagram", "bluesky", "tiktok", "youtube"];
const SHIP_CAPTION = "Your price is a filter.";

function usePausedLoop(steps, stepMs, reduce, paused) {
  const [step, setStep] = useState(reduce ? steps - 1 : 0);
  useEffect(() => {
    if (reduce || paused) return undefined;
    const id = window.setInterval(() => setStep((s) => (s + 1) % steps), stepMs);
    return () => window.clearInterval(id);
  }, [steps, stepMs, reduce, paused]);
  return step;
}

function DemoChrome({ children, label }) {
  return (
    <div className="pl-demo-chrome" aria-hidden="true">
      <div className="pl-demo-dots"><span /><span /><span /></div>
      {label ? <p className="pl-demo-chrome-label">{label}</p> : null}
      {children}
    </div>
  );
}

export function WriteDemo({ paused }) {
  const reduce = useReducedMotion();
  const words = WRITE_DRAFT.split(/(\s+)/);
  const total = words.filter((w) => w.trim()).length;
  const [phase, setPhase] = useState(reduce ? 2 : 0); // 0 note, 1 typing, 2 hold
  const [count, setCount] = useState(reduce ? total : 0);

  useEffect(() => {
    if (reduce || paused) return undefined;
    let cancelled = false;
    const timeouts = [];
    let tick = null;
    const clearAll = () => {
      timeouts.forEach((t) => clearTimeout(t));
      if (tick) clearInterval(tick);
    };
    const loop = () => {
      setPhase(0);
      setCount(0);
      timeouts.push(window.setTimeout(() => {
        if (cancelled) return;
        setPhase(1);
        let n = 0;
        tick = window.setInterval(() => {
          if (cancelled) return;
          n += 1;
          setCount(n);
          if (n >= total) {
            clearInterval(tick);
            tick = null;
            setPhase(2);
            timeouts.push(window.setTimeout(() => { if (!cancelled) loop(); }, 1600));
          }
        }, 70);
      }, 900));
    };
    loop();
    return () => {
      cancelled = true;
      clearAll();
    };
  }, [reduce, paused, total]);

  let seen = 0;
  const shown = words.map((part) => {
    if (!part.trim()) return part;
    seen += 1;
    return seen <= count || reduce ? part : "";
  }).join("");

  return (
    <DemoChrome>
      <div className="pl-write-demo">
        <div className={cn("pl-write-note", phase === 0 && "is-on")}>
          <span>Rough note</span>
          <p>{WRITE_NOTE}</p>
        </div>
        <div className={cn("pl-write-draft", phase > 0 && "is-on")}>
          <div className="pl-chip is-mini"><span className="pl-orb" /> AI writing in your voice</div>
          <div className="pl-who is-mini">
            <span className="pl-avatar">A</span>
            <div>
              <p className="pl-name">Alex Rivera</p>
              <p className="pl-sub">Founder · studio</p>
            </div>
            <PlatformGlyph platform="linkedin" size={16} />
          </div>
          <p className="pl-write-body">{shown || (phase === 0 ? "" : "…")}</p>
          {phase === 1 ? <span className="pl-write-beam" /> : null}
        </div>
      </div>
    </DemoChrome>
  );
}

export function PlanDemo({ paused }) {
  const reduce = useReducedMotion();
  const step = usePausedLoop(PLAN_DAYS.length + 2, 700, reduce, paused);
  const filled = reduce ? PLAN_DAYS.length : Math.min(step, PLAN_DAYS.length);

  return (
    <DemoChrome label="This week">
      <div className="pl-plan-demo">
        {PLAN_DAYS.map((d, i) => {
          const on = i < filled;
          return (
            <div key={d.day} className={cn("pl-plan-day", on && "is-on", d.hot && on && "is-hot")}>
              <span>{d.day}</span>
              {on && d.chip ? <b>{d.chip}</b> : <i />}
            </div>
          );
        })}
      </div>
    </DemoChrome>
  );
}

export function ShipDemo({ paused }) {
  const reduce = useReducedMotion();
  const step = usePausedLoop(SHIP_NETS.length + 3, 520, reduce, paused);
  const lit = reduce ? SHIP_NETS.length : Math.max(0, Math.min(step - 1, SHIP_NETS.length));
  const done = reduce || step > SHIP_NETS.length + 1;

  return (
    <DemoChrome>
      <div className="pl-ship-demo">
        <p className="pl-ship-caption">{SHIP_CAPTION}</p>
        <div className="pl-ship-nets">
          {SHIP_NETS.map((p, i) => (
            <span key={p} className={cn("pl-ship-net", i < lit && "is-on")}>
              <PlatformGlyph platform={p} size={14} />
            </span>
          ))}
        </div>
        <p className={cn("pl-ship-status", done && "is-done")}>
          {done ? <><Check size={14} strokeWidth={2.5} /> Posted</> : "Ready to post"}
        </p>
      </div>
    </DemoChrome>
  );
}

export const PRODUCT_DEMOS = [
  {
    key: "write",
    title: "Write",
    body: "Your voice on the page — not a template.",
    Demo: WriteDemo,
  },
  {
    key: "plan",
    title: "Plan",
    body: "A clear week before you open the feed.",
    Demo: PlanDemo,
  },
  {
    key: "ship",
    title: "Ship",
    body: "Post when it’s ready. Stay in one place.",
    Demo: ShipDemo,
  },
];
