import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, Copy } from "lucide-react";
import SiteHeader, { FREE_TOOLS } from "@/components/marketing/SiteChrome";
import { PlatformGlyph } from "@/components/common";
import { cn } from "@/lib/utils";
import "@/landing.css";

const NETWORK_KEYS = { LinkedIn: "linkedin", X: "x", Instagram: "instagram", Bluesky: "bluesky" };

const HOOKS = [
  (t) => `Nobody tells you this about ${t}.`,
  (t) => `I was wrong about ${t}.`,
  (t) => `The part of ${t} I stopped dressing up.`,
  (t) => `Three notes on ${t}. The last one took the longest.`,
  (t) => `If ${t} is stuck, say the plain version first.`,
  (t) => `${t.charAt(0).toUpperCase()}${t.slice(1)} is a filter. Most people never use it that way.`,
];

const LIMITS = [
  { id: "x", name: "X", limit: 280, note: "One post" },
  { id: "bluesky", name: "Bluesky", limit: 300, note: "One post" },
  { id: "threads", name: "Threads", limit: 500, note: "One post" },
  { id: "linkedin", name: "LinkedIn", limit: 3000, note: "The first 210 characters show before “see more”", fold: 210 },
  { id: "instagram", name: "Instagram", limit: 2200, note: "Caption" },
  { id: "youtube", name: "YouTube", limit: 100, note: "Title" },
];

const NETWORKS = ["LinkedIn", "X", "Instagram", "Bluesky"];

const SLOTS = {
  LinkedIn: { days: [1, 2, 3], row: "am", why: "Weekday mornings, before the feed fills with company news." },
  X: { days: [1, 2, 3, 4], row: "pm", why: "Late afternoon, when people are between one tab and the next." },
  Instagram: { days: [2, 4], row: "pm", why: "Midweek evenings, when the scroll slows down." },
  Bluesky: { days: [0, 1, 2, 3], row: "am", why: "Morning, while the smaller feed is still quiet." },
};

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const ROWS = [
  { key: "am", label: "9:00" },
  { key: "pm", label: "17:30" },
];

function cap(text) {
  const t = text.trim().replace(/\s+/g, " ");
  return t || "the work";
}

function HookStudio() {
  const reduce = useReducedMotion();
  const [topic, setTopic] = useState("raising the price");
  const [lines, setLines] = useState([]);
  const [tick, setTick] = useState(0);
  const [copied, setCopied] = useState(-1);
  const fill = () => {
    const t = cap(topic);
    const start = (tick * 3) % HOOKS.length;
    setLines([0, 1, 2].map((i) => HOOKS[(start + i) % HOOKS.length](t)));
    setTick((n) => n + 1);
    setCopied(-1);
  };
  return (
    <section className="pl-room pl-room-violet" data-testid="tool-hooks">
      <div className="pl-room-copy">
        <p className="pl-kicker pl-kicker-light">Hook studio</p>
        <h1>A topic. Three ways to open.</h1>
        <p>Type the thing you actually want to say. Fill writes three first lines you can edit later.</p>
      </div>
      <form className="pl-room-form" onSubmit={(e) => { e.preventDefault(); fill(); }}>
        <label htmlFor="tool-hooks-topic">Topic</label>
        <input id="tool-hooks-topic" value={topic} onChange={(e) => setTopic(e.target.value)} data-testid="tool-hooks-topic" />
        <button type="submit" className="pl-cta pl-cta-cream" data-testid="tool-hooks-fill">Fill</button>
      </form>
      <div className="pl-hook-grid">
        <AnimatePresence mode="popLayout">
          {(lines.length ? lines : ["The first line lands here.", "A second angle, still yours.", "And one you might not have tried."]).map((line, i) => (
            <motion.article key={`${tick}-${i}-${line}`} className={cn("pl-hook", `is-${i}`)} data-testid={`tool-hook-${i}`}
              initial={reduce ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: reduce ? 0 : i * 0.06 }}>
              <p>{line}</p>
              <button type="button" onClick={() => { navigator.clipboard?.writeText(line); setCopied(i); }} data-testid={`tool-hook-copy-${i}`}>
                {copied === i ? <Check size={14} /> : <Copy size={14} />} {copied === i ? "Copied" : "Copy"}
              </button>
            </motion.article>
          ))}
        </AnimatePresence>
      </div>
    </section>
  );
}

function LengthDesk() {
  const [text, setText] = useState("We raised the price. Two customers left. Revenue went up, and the ones who stayed give better feedback.");
  const count = text.length;
  return (
    <section className="pl-room pl-room-paper" data-testid="tool-length">
      <div className="pl-room-copy">
        <p className="pl-kicker">Length desk</p>
        <h1>Write once. See every limit.</h1>
        <p>The bar fills in violet while you still have room, and shifts when a network would cut you off.</p>
      </div>
      <label className="pl-sr" htmlFor="tool-length-text">Caption</label>
      <textarea id="tool-length-text" className="pl-tool-text" value={text} onChange={(e) => setText(e.target.value)} data-testid="tool-length-text" />
      <div className="pl-limit-grid">
        {LIMITS.map((net) => {
          const over = count > net.limit;
          const fold = net.fold && count > net.fold && !over;
          const pct = Math.min(100, Math.round((count / net.limit) * 100));
          return (
            <article key={net.id} className={cn("pl-limit", `is-${net.id}`, over && "is-over", fold && "is-fold")} data-testid={`tool-limit-${net.id}`}>
              <header><strong>{net.name}</strong><span>{count} / {net.limit}</span></header>
              <div className="pl-limit-track"><span style={{ width: `${pct}%` }} /></div>
              <p>{over ? `Cut ${count - net.limit} characters.` : fold ? "Past the fold. The rest hides behind see more." : net.note}</p>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function PostFrame() {
  const [text, setText] = useState("Your price is a filter.\n\nWe raised it. Two customers left. The ones who stayed give better feedback.");
  const [network, setNetwork] = useState("LinkedIn");
  return (
    <section className="pl-room pl-room-split" data-testid="tool-preview">
      <div>
        <p className="pl-kicker">Post frame</p>
        <h1>Read it the way the feed will.</h1>
        <label className="pl-sr" htmlFor="tool-preview-text">Caption</label>
        <textarea id="tool-preview-text" className="pl-tool-text" value={text} onChange={(e) => setText(e.target.value)} data-testid="tool-preview-text" />
        <div className="pl-net-switch" role="tablist" aria-label="Network">
          {NETWORKS.map((n) => (
            <button key={n} type="button" role="tab" aria-selected={network === n} className={cn(network === n && "is-on")} onClick={() => setNetwork(n)} data-testid={`tool-preview-${n.toLowerCase()}`}>{n}</button>
          ))}
        </div>
      </div>
      <article className={cn("pl-frame", `is-${network.toLowerCase()}`)} data-testid="tool-preview-frame">
        <header><PlatformGlyph platform={NETWORK_KEYS[network]} size={18} /><div><strong>You</strong><small>{network}</small></div></header>
        <p>{text || "Your caption appears here."}</p>
      </article>
    </section>
  );
}

function SlotPicker() {
  const [network, setNetwork] = useState("LinkedIn");
  const [picked, setPicked] = useState(null);
  const advice = SLOTS[network];
  const chosen = useMemo(() => {
    if (!picked) return null;
    const [day, row] = picked.split("-");
    const hit = advice.days.includes(Number(day)) && advice.row === row;
    return { day: DAYS[Number(day)], row: ROWS.find((r) => r.key === row).label, hit };
  }, [picked, advice]);
  return (
    <section className="pl-room pl-room-paper" data-testid="tool-slots">
      <div className="pl-room-copy">
        <p className="pl-kicker">Slot picker</p>
        <h1>Two times. The rest can wait.</h1>
        <p>Pick a network. The board marks the morning or evening slots worth using first.</p>
      </div>
      <div className="pl-net-switch" role="tablist" aria-label="Network">
        {Object.keys(SLOTS).map((n) => (
          <button key={n} type="button" role="tab" aria-selected={network === n} className={cn(network === n && "is-on")} onClick={() => { setNetwork(n); setPicked(null); }} data-testid={`tool-slot-net-${n.toLowerCase()}`}>{n}</button>
        ))}
      </div>
      <div className="pl-slot-board" data-testid="tool-slot-board">
        <div className="pl-slot-head">{DAYS.map((d) => <span key={d}>{d}</span>)}</div>
        {ROWS.map((row) => (
          <div key={row.key} className="pl-slot-row">
            {DAYS.map((d, i) => {
              const hot = advice.days.includes(i) && advice.row === row.key;
              const on = picked === `${i}-${row.key}`;
              return (
                <button key={d} type="button" className={cn("pl-slot", hot && "is-hot", on && "is-on", row.key === "pm" && hot && "is-evening")} onClick={() => setPicked(`${i}-${row.key}`)} data-testid={`tool-slot-${i}-${row.key}`}>
                  {row.label}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <p className="pl-slot-why" data-testid="tool-slot-why">{chosen ? `${chosen.day} at ${chosen.row}. ${chosen.hit ? advice.why : "Open, if you already know this one should go then."}` : advice.why}</p>
    </section>
  );
}

const ROOMS = { hooks: HookStudio, length: LengthDesk, preview: PostFrame, slots: SlotPicker };

export default function FreeTool() {
  const { tool } = useParams();
  const Room = ROOMS[tool];
  const meta = FREE_TOOLS.find((t) => t.slug === tool);
  return (
    <div className="pl">
      <SiteHeader />
      <main className="pl-wrap pl-tool-page">
        <nav className="pl-tool-crumb" aria-label="Tools">
          {FREE_TOOLS.map((t) => (
            <Link key={t.slug} to={`/tools/${t.slug}`} className={cn(t.slug === tool && "is-on")} data-testid={`tool-nav-${t.slug}`}>{t.title}</Link>
          ))}
        </nav>
        {Room ? <Room /> : (
          <div>
            <h1 className="pl-h2">That tool isn’t here.</h1>
            <Link to="/tools/hooks">Open Hook studio</Link>
          </div>
        )}
        {meta && <p className="pl-tool-note">Free on this page. Nothing is saved, and nothing is posted.</p>}
      </main>
    </div>
  );
}

export function ToolsBand() {
  return (
    <section id="tools" className="pl-wrap pl-reveal" style={{ paddingBottom: 72 }} data-testid="landing-tools">
      <p className="pl-kicker">Free tools</p>
      <h2 className="pl-h2">Four tools, on this page. <em>No account.</em></h2>
      <div className="pl-tool-band">
        {FREE_TOOLS.map((tool) => (
          <Link key={tool.slug} to={`/tools/${tool.slug}`} className={cn("pl-tool-card", `is-${tool.hue}`)} data-testid={`landing-tool-card-${tool.slug}`}>
            <tool.icon size={18} />
            <strong>{tool.title}</strong>
            <span>{tool.body}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
