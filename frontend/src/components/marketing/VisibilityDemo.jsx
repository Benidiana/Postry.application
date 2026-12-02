import { useEffect, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { ArrowRight, Eye, TrendingUp, Users } from "lucide-react";
import { PlatformGlyph } from "@/components/common";
import { cn } from "@/lib/utils";

const BEFORE = {
  followers: 1840,
  reach: 920,
  profile: 64,
  posts: [
    { label: "Mon", h: 18 },
    { label: "Tue", h: 12 },
    { label: "Wed", h: 22 },
    { label: "Thu", h: 9 },
    { label: "Fri", h: 15 },
    { label: "Sat", h: 7 },
    { label: "Sun", h: 11 },
  ],
};

const AFTER = {
  followers: 6120,
  reach: 14800,
  profile: 890,
  posts: [
    { label: "Mon", h: 58 },
    { label: "Tue", h: 72 },
    { label: "Wed", h: 64 },
    { label: "Thu", h: 81 },
    { label: "Fri", h: 76 },
    { label: "Sat", h: 48 },
    { label: "Sun", h: 69 },
  ],
};

function format(n) {
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, "")}k`;
  return String(n);
}

function useCount(target, active, reduce) {
  const [value, setValue] = useState(reduce || !active ? target : 0);
  useEffect(() => {
    if (reduce) {
      setValue(target);
      return undefined;
    }
    if (!active) {
      setValue(0);
      return undefined;
    }
    let frame;
    const start = performance.now();
    const from = 0;
    const dur = 1100;
    const tick = (now) => {
      const t = Math.min(1, (now - start) / dur);
      const eased = 1 - (1 - t) ** 3;
      setValue(Math.round(from + (target - from) * eased));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, active, reduce]);
  return value;
}

function ProfileCard({ mode, data, active }) {
  const reduce = useReducedMotion();
  const followers = useCount(data.followers, active, reduce);
  const reach = useCount(data.reach, active, reduce);
  const profile = useCount(data.profile, active, reduce);
  const after = mode === "after";

  return (
    <article className={cn("pl-vis-card", after && "is-after")}>
      <header className="pl-vis-head">
        <span className="pl-vis-avatar">{after ? "A" : "A"}</span>
        <div>
          <p className="pl-vis-name">Alex Rivera</p>
          <p className="pl-vis-handle">Founder · studio</p>
        </div>
        <span className={cn("pl-vis-badge", after ? "is-up" : "is-flat")}>
          {after ? "With Postry" : "Before"}
        </span>
      </header>

      <div className="pl-vis-metrics">
        <div>
          <Users size={14} strokeWidth={2} />
          <b>{format(followers)}</b>
          <span>Followers</span>
        </div>
        <div>
          <TrendingUp size={14} strokeWidth={2} />
          <b>{format(reach)}</b>
          <span>Weekly reach</span>
        </div>
        <div>
          <Eye size={14} strokeWidth={2} />
          <b>{format(profile)}</b>
          <span>Profile views</span>
        </div>
      </div>

      <div className="pl-vis-chart" aria-hidden="true">
        {data.posts.map((p) => (
          <div key={p.label} className="pl-vis-bar-col">
            <i style={{ height: `${active || reduce ? p.h : 8}%` }} />
            <em>{p.label}</em>
          </div>
        ))}
      </div>

      <div className="pl-vis-feed" aria-hidden="true">
        {(after
          ? ["Posted Tue · 9:12", "Posted Thu · 18:40", "Posted Fri · 11:05"]
          : ["Draft saved 3 weeks ago", "Skipped this week", "Blank composer"]
        ).map((line) => (
          <span key={line} className={cn("pl-vis-feed-row", after && "is-live")}>{line}</span>
        ))}
      </div>
    </article>
  );
}

export default function VisibilityDemo({ forceAfter }) {
  const reduce = useReducedMotion();
  const [mode, setMode] = useState(reduce ? "after" : "before");
  const [inView, setInView] = useState(false);
  const scrubbed = typeof forceAfter === "boolean";

  useEffect(() => {
    if (reduce) {
      setMode("after");
      setInView(true);
      return undefined;
    }
    const el = document.getElementById("visibility");
    if (!el || !("IntersectionObserver" in window)) {
      setInView(true);
      return undefined;
    }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) setInView(true);
      });
    }, { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, [reduce]);

  useEffect(() => {
    if (scrubbed) {
      setMode(forceAfter ? "after" : "before");
      setInView(true);
      return undefined;
    }
    if (reduce || !inView) return undefined;
    setMode("before");
    const t1 = window.setTimeout(() => setMode("after"), 1600);
    const loop = window.setInterval(() => {
      setMode("before");
      window.setTimeout(() => setMode("after"), 1400);
    }, 5200);
    return () => {
      clearTimeout(t1);
      clearInterval(loop);
    };
  }, [inView, reduce, scrubbed, forceAfter]);

  const data = mode === "after" ? AFTER : BEFORE;

  return (
    <div className="pl-vis" data-testid="landing-visibility-demo">
      <div className="pl-vis-toggle" role="group" aria-label="Visibility comparison">
        <button type="button" className={cn(mode === "before" && "is-on")} onClick={() => setMode("before")} data-testid="visibility-before">
          Before
        </button>
        <button type="button" className={cn(mode === "after" && "is-on")} onClick={() => setMode("after")} data-testid="visibility-after">
          After Postry
        </button>
      </div>

      <div className="pl-vis-stage">
        <ProfileCard mode={mode} data={data} active={inView} />
        <div className="pl-vis-bridge" aria-hidden="true">
          <ArrowRight size={18} strokeWidth={2} />
          <p>Same account. More signal in the feed.</p>
          <div className="pl-vis-nets">
            {["linkedin", "x", "instagram", "bluesky"].map((p) => (
              <PlatformGlyph key={p} platform={p} size={14} color="#8a847c" />
            ))}
          </div>
        </div>
        <div className="pl-vis-delta" aria-live="polite">
          <p className="pl-vis-delta-kicker">Illustrative example</p>
          <p className="pl-vis-delta-num">{mode === "after" ? "3.3×" : "1.0×"}</p>
          <p className="pl-vis-delta-copy">
            {mode === "after"
              ? "Consistent posts in your voice compound into reach, not one viral bet."
              : "Irregular posting keeps the account quiet, even with good ideas."}
          </p>
        </div>
      </div>
    </div>
  );
}
