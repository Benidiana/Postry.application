import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUp, Check, Loader2, MessageSquare, ShieldCheck, Sparkles, SquarePen, X,
} from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { useWorkspace } from "@/context/WorkspaceContext";

// Postry Agent — a familiar chat-app layout (conversations rail, centred
// thread, big rounded composer) with original Postry branding. Ember routes,
// Spark acts. Plan Assist turns via usage ledger, every write
// needs approval, approved actions create an internal draft only.
const SUGGESTIONS = [
  { title: "Draft a post", text: "Draft a post for my audience this week" },
  { title: "Plan my week", text: "Plan a week of posts for my brand" },
  { title: "Write a hook", text: "Write a hook for my next post" },
  { title: "Grow my page", text: "Give me 5 post ideas to grow my page this week" },
];


// Postry Agent figure — simple, innocent, original character.
// One soft rounded form, few colours (lavender, violet, ink, blush).
// idle: bob, blink, wave. thinking: eyes look around/up, head tilts,
// thought dots pop. discovery: "Found it!" happy dance, arms up, sparkles.
// working: groove bounce, paws pat, check pops. typing: eyes scan the
// reply, head nods, arms tap, reply dots bounce.
const FIGURE_CSS = `
.pa-figure{display:inline-block;flex:none;line-height:0}
.pa-figure svg{overflow:visible}
.pa-figure svg *{transform-box:view-box}
.pa-shadow{transform-origin:60px 109px;animation:pa-shadow 3.6s ease-in-out infinite}
.pa-body{transform-origin:60px 104px;animation:pa-bob 3.6s ease-in-out infinite}
.pa-thinking .pa-body{animation:pa-ponder 3.2s ease-in-out infinite}
.pa-discovery .pa-body{animation:pa-dance 1.15s ease-in-out infinite}
.pa-working .pa-body{animation:pa-work-groove 1.1s ease-in-out infinite}
.pa-typing .pa-body{animation:pa-typing-groove 1.5s ease-in-out infinite}
.pa-discovery .pa-shadow{animation:pa-shadow-dance 1.15s ease-in-out infinite}
.pa-eyes{transform-origin:60px 58px;animation:pa-blink 4.8s ease-in-out infinite}
.pa-thinking .pa-eyes{animation:pa-look-around 3.2s ease-in-out infinite}
.pa-typing .pa-eyes{animation:pa-typing-scan 1.5s ease-in-out infinite}
.pa-working .pa-eyes{animation:pa-work-eyes 1.1s ease-in-out infinite}
.pa-eyes-happy{display:none}
.pa-discovery .pa-eyes{display:none}
.pa-discovery .pa-eyes-happy{display:block}
.pa-leaf{transform-origin:61px 18px;animation:pa-leaf 3.6s ease-in-out infinite}
.pa-thinking .pa-leaf{animation:pa-leaf-think 3.2s ease-in-out infinite}
.pa-discovery .pa-leaf{animation:pa-leaf-dance 1.15s ease-in-out infinite}
.pa-cheek{transform-origin:center}
.pa-discovery .pa-cheek{animation:pa-cheek-pulse 1.15s ease-in-out infinite}
.pa-arm-l{transform-origin:28px 72px}.pa-arm-r{transform-origin:92px 72px}
.pa-idle .pa-arm-r{animation:pa-wave 3.6s ease-in-out infinite}
.pa-thinking .pa-arm-r{animation:pa-chin-tap 3.2s ease-in-out infinite}
.pa-thinking .pa-arm-l{animation:pa-scratch 3.2s ease-in-out infinite}
.pa-discovery .pa-arm-l{animation:pa-celebrate-l .58s ease-in-out infinite alternate}
.pa-discovery .pa-arm-r{animation:pa-celebrate-r .58s ease-in-out infinite alternate}
.pa-typing .pa-arm-l{animation:pa-tap .38s ease-in-out infinite alternate}
.pa-typing .pa-arm-r{animation:pa-tap .38s ease-in-out .19s infinite alternate}
.pa-working .pa-arm-l{animation:pa-pat .5s ease-in-out infinite alternate}
.pa-working .pa-arm-r{animation:pa-pat .5s ease-in-out .25s infinite alternate}
.pa-foot-l{transform-origin:45px 104px}.pa-foot-r{transform-origin:75px 104px}
.pa-discovery .pa-foot-l{animation:pa-shuffle-l .58s ease-in-out infinite alternate}
.pa-discovery .pa-foot-r{animation:pa-shuffle-r .58s ease-in-out infinite alternate}
.pa-working .pa-foot-l{animation:pa-toe-tap 1.1s ease-in-out infinite}
.pa-mouth-think,.pa-mouth-work{display:none}
.pa-thinking .pa-mouth-idle,.pa-working .pa-mouth-idle,.pa-discovery .pa-mouth-idle{display:none}
.pa-thinking .pa-mouth-think{display:block}
.pa-working .pa-mouth-work,.pa-discovery .pa-mouth-work{display:block}
.pa-thought,.pa-replydots,.pa-check,.pa-sparkles{opacity:0;transition:opacity .25s ease}
.pa-thinking .pa-thought{opacity:1}
.pa-typing .pa-replydots{opacity:1;animation:pa-bubble-wiggle 1.5s ease-in-out infinite;transform-origin:102px 16px}
.pa-working .pa-check{opacity:1;animation:pa-check-pop 1.1s ease-in-out infinite;transform-origin:103px 17px}
.pa-discovery .pa-sparkles{opacity:1}
.pa-working .pa-sparkles{opacity:.55}
.pa-sparkles path{transform-origin:center;animation:pa-sparkle 1.15s ease-in-out infinite}
.pa-sparkles .pa-s2{animation-delay:.22s}.pa-sparkles .pa-s3{animation-delay:.44s}.pa-sparkles .pa-s4{animation-delay:.66s}
.pa-thought circle,.pa-replydots circle{animation:pa-dot 1.2s ease-in-out infinite}
.pa-thought .pa-t2,.pa-replydots .pa-d2{animation-delay:.18s}
.pa-thought .pa-t3,.pa-replydots .pa-d3{animation-delay:.36s}
.pa-status-dots span{animation:pa-dot 1.2s ease-in-out infinite;display:inline-block}
.pa-status-dots span:nth-child(2){animation-delay:.15s}
.pa-status-dots span:nth-child(3){animation-delay:.3s}
@keyframes pa-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-2.5px)}}
@keyframes pa-shadow{0%,100%{transform:scaleX(1);opacity:.10}50%{transform:scaleX(.92);opacity:.08}}
@keyframes pa-shadow-dance{0%,100%{transform:scaleX(.82);opacity:.07}30%{transform:scaleX(1.05);opacity:.12}55%{transform:scaleX(.8);opacity:.07}80%{transform:scaleX(1.02);opacity:.11}}
@keyframes pa-ponder{0%,100%{transform:rotate(-4deg)}22%{transform:rotate(-4deg) translateY(-1px)}48%{transform:rotate(4deg)}72%{transform:rotate(4deg) translateY(-1.5px)}88%{transform:rotate(0deg) translateY(-2px)}}
@keyframes pa-look-around{0%,14%{transform:translate(-3.5px,-3.5px)}30%,44%{transform:translate(3.5px,-3.5px)}58%,70%{transform:translate(4px,.5px)}82%{transform:translate(0,-4px) scaleY(1)}90%{transform:translate(0,-4px) scaleY(.12)}96%,100%{transform:translate(-3.5px,-3.5px)}}
@keyframes pa-dance{0%,100%{transform:translate(0,0) rotate(-5deg)}18%{transform:translate(-3px,-8px) rotate(4deg)}36%{transform:translate(0,1px) rotate(6deg) scaleY(.96)}54%{transform:translate(3px,-9px) rotate(-4deg)}72%{transform:translate(0,1px) rotate(-6deg) scaleY(.96)}88%{transform:translate(-2px,-6px) rotate(3deg)}}
@keyframes pa-work-groove{0%,100%{transform:translateY(0) rotate(-2deg)}45%{transform:translateY(-5px) rotate(2deg)}70%{transform:translateY(-1px) rotate(0deg)}}
@keyframes pa-typing-groove{0%,100%{transform:rotate(-1.6deg) translateY(0)}50%{transform:rotate(1.6deg) translateY(1.5px)}}
@keyframes pa-typing-scan{0%,100%{transform:translate(-3px,3px)}50%{transform:translate(3px,3px)}}
@keyframes pa-work-eyes{0%,100%{transform:translate(-1.5px,1px)}50%{transform:translate(1.5px,-1px)}}
@keyframes pa-blink{0%,92%,100%{transform:scaleY(1)}95%{transform:scaleY(.1)}}
@keyframes pa-leaf{0%,100%{transform:rotate(0deg)}50%{transform:rotate(7deg)}}
@keyframes pa-leaf-think{0%,100%{transform:rotate(-8deg)}50%{transform:rotate(10deg)}}
@keyframes pa-leaf-dance{0%,100%{transform:rotate(-16deg)}50%{transform:rotate(18deg)}}
@keyframes pa-cheek-pulse{0%,100%{transform:scale(1);opacity:.65}50%{transform:scale(1.25);opacity:.9}}
@keyframes pa-wave{0%,100%{transform:rotate(0deg)}50%{transform:rotate(-20deg)}}
@keyframes pa-chin-tap{0%,55%,100%{transform:rotate(-38deg)}68%,84%{transform:rotate(-30deg)}76%{transform:rotate(-40deg)}}
@keyframes pa-scratch{0%,58%,100%{transform:rotate(0deg)}70%{transform:rotate(-16deg)}82%{transform:rotate(-6deg)}}
@keyframes pa-celebrate-l{from{transform:rotate(38deg)}to{transform:rotate(74deg)}}
@keyframes pa-celebrate-r{from{transform:rotate(-74deg)}to{transform:rotate(-38deg)}}
@keyframes pa-shuffle-l{from{transform:translateX(-2px) rotate(-7deg)}to{transform:translateX(2px) rotate(5deg)}}
@keyframes pa-shuffle-r{from{transform:translateX(2px) rotate(7deg)}to{transform:translateX(-2px) rotate(-5deg)}}
@keyframes pa-toe-tap{0%,100%{transform:rotate(0deg)}50%{transform:rotate(-8deg)}}
@keyframes pa-tap{from{transform:rotate(8deg)}to{transform:rotate(-14deg)}}
@keyframes pa-pat{from{transform:rotate(-5deg)}to{transform:rotate(13deg)}}
@keyframes pa-dot{0%,100%{transform:translateY(0);opacity:.45}50%{transform:translateY(-3px);opacity:1}}
@keyframes pa-sparkle{0%,100%{transform:scale(.45) rotate(0deg);opacity:.25}50%{transform:scale(1.15) rotate(24deg);opacity:1}}
@keyframes pa-check-pop{0%,100%{transform:scale(1)}45%{transform:scale(1.14) rotate(-4deg)}}
@keyframes pa-bubble-wiggle{0%,100%{transform:rotate(-2deg) translateY(0)}50%{transform:rotate(2deg) translateY(-2px)}}
@media (prefers-reduced-motion:reduce){.pa-figure *,.pa-status-dots span{animation:none!important}}
`;

function AgentFigure({ state = "idle", size = 40, label }) {
  const mini = size < 44;
  return (
    <span className={`pa-figure pa-${state}`} style={{ width: size, height: size }}
      role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}
      data-testid="agent-figure" data-state={state}>
      <svg viewBox="0 0 120 120" width={size} height={size} focusable="false">
        <ellipse className="pa-shadow" cx="60" cy="109" rx="25" ry="4.5" fill="#18181b" opacity="0.10" />
        <g className="pa-body">
          <ellipse className="pa-foot-l" cx="45" cy="104" rx="10" ry="5.5" fill="#6e56cf" />
          <ellipse className="pa-foot-r" cx="75" cy="104" rx="10" ry="5.5" fill="#6e56cf" />
          <g className="pa-arm-l"><ellipse cx="25" cy="76" rx="7" ry="12" fill="#c9bdf3" transform="rotate(18 25 76)" /></g>
          <g className="pa-arm-r"><ellipse cx="95" cy="76" rx="7" ry="12" fill="#c9bdf3" transform="rotate(-18 95 76)" /></g>
          <path d="M60 17 C84 17 97 38 97 65 C97 91 82 105 60 105 C38 105 23 91 23 65 C23 38 36 17 60 17 Z" fill="#ece5ff" />
          <path className="pa-leaf" d="M60 17 C61 8 68 4 76 5 C75 13 69 18 61 19 Z" fill="#6e56cf" />
          <g className="pa-eyes">
            <circle cx="47" cy="58" r="5" fill="#26204a" />
            <circle cx="73" cy="58" r="5" fill="#26204a" />
            <circle cx="48.7" cy="56.2" r="1.6" fill="#ffffff" />
            <circle cx="74.7" cy="56.2" r="1.6" fill="#ffffff" />
          </g>
          <g className="pa-eyes-happy" fill="none" stroke="#26204a" strokeWidth="3" strokeLinecap="round">
            <path d="M41 59 Q47 52 53 59" />
            <path d="M67 59 Q73 52 79 59" />
          </g>
          <ellipse className="pa-cheek" cx="38" cy="69" rx="5" ry="3.2" fill="#f3b8d3" opacity="0.65" />
          <ellipse className="pa-cheek" cx="82" cy="69" rx="5" ry="3.2" fill="#f3b8d3" opacity="0.65" />
          <path className="pa-mouth-idle" d="M54 70 Q60 75 66 70" fill="none" stroke="#26204a" strokeWidth="2.6" strokeLinecap="round" />
          <circle className="pa-mouth-think" cx="60" cy="72" r="2.7" fill="none" stroke="#26204a" strokeWidth="2.3" />
          <path className="pa-mouth-work" d="M53 69 Q60 77 67 69 Q60 72.5 53 69 Z" fill="#26204a" />
        </g>
        {!mini && (
          <g className="pa-sparkles">
            <path d="M14 30 l2.2 5.8 5.8 2.2 -5.8 2.2 -2.2 5.8 -2.2 -5.8 -5.8 -2.2 5.8 -2.2 Z" fill="#6e56cf" />
            <path className="pa-s2" d="M104 44 l1.8 4.7 4.7 1.8 -4.7 1.8 -1.8 4.7 -1.8 -4.7 -4.7 -1.8 4.7 -1.8 Z" fill="#f3b8d3" />
            <path className="pa-s3" d="M96 8 l1.5 4 4 1.5 -4 1.5 -1.5 4 -1.5 -4 -4 -1.5 4 -1.5 Z" fill="#6e56cf" />
            <path className="pa-s4" d="M8 62 l1.4 3.7 3.7 1.4 -3.7 1.4 -1.4 3.7 -1.4 -3.7 -3.7 -1.4 3.7 -1.4 Z" fill="#f3b8d3" />
          </g>
        )}
        {!mini && (
          <g className="pa-thought" fill="#6e56cf">
            <circle cx="98" cy="34" r="3" />
            <circle className="pa-t2" cx="106" cy="25" r="4" />
            <circle className="pa-t3" cx="114" cy="15" r="5" />
          </g>
        )}
        {!mini && (
          <g className="pa-replydots">
            <rect x="86" y="6" width="32" height="20" rx="10" fill="#ffffff" stroke="#e3e4e7" />
            <circle cx="95.5" cy="16" r="2.7" fill="#6e56cf" />
            <circle className="pa-d2" cx="102" cy="16" r="2.7" fill="#6e56cf" />
            <circle className="pa-d3" cx="108.5" cy="16" r="2.7" fill="#6e56cf" />
          </g>
        )}
        {!mini && (
          <g className="pa-check">
            <circle cx="103" cy="17" r="12" fill="#ffffff" stroke="#e3e4e7" />
            <path d="M97 17.5 l4 4 l7 -8" fill="none" stroke="#6e56cf" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        )}
      </svg>
    </span>
  );
}

const PHASES = [
  { state: "thinking", label: "Thinking", ms: 2800 },
  { state: "discovery", label: "Found it", ms: 1500 },
  { state: "working", label: "Working on it", ms: 2800 },
  { state: "typing", label: "Writing your reply", ms: Infinity },
];

const eur = (n) => `€${Number(n || 0).toFixed(n && n < 0.01 ? 4 : 2)}`;
const modelLabel = (m) => (m?.includes("ember") ? "Ember" : "Spark");


// Safe mini-markdown: bold, headings, lists, quotes. No raw ** ever reaches the user.
const inline = (t) => t.split(/(\*\*[^*]+\*\*)/g).map((p, i) =>
  p.startsWith("**") ? <strong key={i} className="font-semibold">{p.slice(2, -2)}</strong> : <span key={i}>{p}</span>);
function Markdown({ text, onUse }) {
  const blocks = String(text || "").split(/\n{2,}/);
  return <div className="space-y-3 text-[15px] leading-7">{blocks.map((b, i) => {
    const lines = b.split("\n").filter(Boolean);
    if (lines.every((l) => l.startsWith("> "))) {
      const quote = lines.map((l) => l.slice(2)).join(" ");
      return (<div key={i} className="rounded-2xl border border-[#e3e4e7] bg-white p-4 shadow-[var(--postry-shadow)]">
        <p className="text-[15px] font-medium leading-relaxed">{inline(quote)}</p>
        {onUse && <button type="button" onClick={() => onUse(quote)} className="btn-ai mt-3">Turn into draft</button>}
      </div>);
    }
    if (lines.every((l) => /^[-*] /.test(l))) return <ul key={i} className="list-disc space-y-1 pl-5">{lines.map((l, j) => <li key={j}>{inline(l.replace(/^[-*] /, ""))}</li>)}</ul>;
    return <p key={i}>{lines.map((l, j) => <span key={j}>{inline(l.replace(/^#{1,3} /, ""))}{j < lines.length - 1 && <br />}</span>)}</p>;
  })}</div>;
}

export default function Agent() {
  const { canEdit } = useWorkspace();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const [input, setInput] = useState(() => params.get("q") || "");
  const [turns, setTurns] = useState([]); // {role, text, model?, cost_eur?, approvals?}
  const [decided, setDecided] = useState({}); // actionId -> "approved" | "declined"
  const [chats, setChats] = useState([{ id: 1, title: "New task" }]);
  const [activeChat, setActiveChat] = useState(1);
  const [railOpen, setRailOpen] = useState(false);
  const [phase, setPhase] = useState(0);
  const bottomRef = useRef(null);

  const { data: budget } = useQuery({
    queryKey: ["muse-agent-budget"],
    queryFn: () => api.get("/muse-agent/budget").then((r) => r.data),
  });

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [turns, phase]);


  useEffect(() => {
    api.get("/muse-agent/history").then((r) => {
      const items = (r.data || []).map((m) => ({ role: m.role, text: m.text, model: m.model, cost_eur: m.cost_eur }));
      if (items.length) setTurns(items);
    }).catch(() => {});
  }, []);

  const send = useMutation({
    mutationFn: (message) => api.post("/muse-agent/task", { message }).then((r) => r.data),
    onSuccess: (r) => {
      setTurns((t) => [...t, { role: "agent", text: r.reply, model: r.model, cost_eur: r.cost_eur, approvals: r.pending_approvals || [] }]);
      qc.invalidateQueries({ queryKey: ["muse-agent-budget"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const decide = useMutation({
    mutationFn: ({ id, approve }) => api.post(`/muse-agent/approve/${id}`, { approve }).then((r) => r.data),
    onSuccess: (r, { id }) => {
      setDecided((d) => ({ ...d, [id]: r.status }));
      toast.success(r.status === "approved" ? "Approved — saved in Postry Drafts/Calendar. Nothing published." : "Declined. It will not be retried.");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  // While a task runs: thinking (looks around) -> discovery dance -> working -> typing.
  useEffect(() => {
    if (!send.isPending) { setPhase(0); return undefined; }
    setPhase(0);
    let at = 0;
    const timers = PHASES.slice(0, -1).map((ph, i) => {
      at += ph.ms;
      return setTimeout(() => setPhase(i + 1), at);
    });
    return () => timers.forEach(clearTimeout);
  }, [send.isPending]);

  const submit = (text) => {
    const message = (text ?? input).trim();
    if (!message || send.isPending) return;
    if (!turns.length) {
      setChats((c) => c.map((x) => (x.id === activeChat ? { ...x, title: message.slice(0, 42) } : x)));
    }
    setTurns((t) => [...t, { role: "user", text: message }]);
    setInput("");
    send.mutate(message);
  };

  const newTask = () => {
    const id = Date.now();
    setChats((c) => [{ id, title: "New task" }, ...c]);
    setActiveChat(id);
    setTurns([]);
    setDecided({});
    setInput("");
  };

  const pct = budget?.assist_turns_limit ? Math.min(100, (budget.assist_turns_used / budget.assist_turns_limit) * 100) : 0;

  return (
    <div className="flex h-full min-h-0 bg-[#fdfdfc] text-[#18181b]" data-testid="agent-page">
      <style>{FIGURE_CSS}</style>
      {/* Conversations rail */}
      <aside className={`${railOpen ? "flex" : "hidden"} w-[264px] shrink-0 flex-col border-r border-[#e3e4e7] bg-[#f6f6f8] px-3 py-4`} data-testid="agent-rail">
        <div className="flex items-center gap-2 px-2 pb-4">
          <AgentFigure state={send.isPending ? PHASES[phase].state : "idle"} size={30} />
          <span className="text-[15px] font-semibold tracking-tight">Postry Agent</span>
        </div>

        <button
          type="button"
          onClick={newTask}
          className="flex h-10 items-center justify-center gap-2 rounded-full bg-[#18181b] text-sm font-medium text-white transition hover:bg-[#2c2c30]"
          data-testid="agent-new-task"
        >
          <SquarePen className="h-4 w-4" /> New task
        </button>


        <div className="mt-6 px-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#a39e93]">Today</div>
        <nav className="mt-2 space-y-0.5 overflow-y-auto">
          {chats.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setActiveChat(c.id)}
              className={`flex w-full items-center gap-2.5 truncate rounded-xl px-3 py-2.5 text-left text-sm transition ${
                c.id === activeChat ? "bg-white font-medium shadow-[0_1px_4px_rgba(28,25,23,0.08)]" : "text-[#52525b] hover:bg-white/70"
              }`}
            >
              <MessageSquare className="h-4 w-4 shrink-0 text-[#a39e93]" />
              <span className="truncate">{c.title}</span>
            </button>
          ))}
        </nav>

        <div className="mt-auto px-2 pt-4" data-testid="agent-budget">
          <div className="flex items-baseline justify-between text-xs text-[#71717a]">
            <span className="font-medium text-[#3f3f46]">Assist turns{budget?.on_trial ? " (trial)" : ""}</span>
            <span>{budget ? `${budget.assist_turns_used} / ${budget.assist_turns_limit ?? "∞"}` : "…"}</span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#e7e4da]">
            <div className="h-full rounded-full bg-[#6e56cf] transition-all" style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-[#a39e93]">
            {budget ? `${budget.plan_name || ""} plan · ${budget.ai_credits_used}/${budget.ai_credits_limit ?? "∞"} AI credits` : "Loading…"}
          </p>
        </div>
      </aside>

      {/* Chat column */}
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between px-5">
          <span className="flex items-center gap-2"><button type="button" aria-label="Toggle conversations" aria-expanded={railOpen} onClick={() => setRailOpen((v) => !v)} className="btn-ghost h-8 w-8 justify-center"><MessageSquare className="h-4 w-4" /></button><AgentFigure state={send.isPending ? PHASES[phase].state : "idle"} size={30} /><span className="px-1 py-1 text-[15px] font-semibold tracking-tight">Postry Agent</span></span>
          <span className="rounded-full border border-[#e3e4e7] bg-white px-3 py-1.5 text-xs font-medium text-[#52525b]" data-testid="agent-budget-chip">
            {budget ? `${budget.assist_turns_used} of ${budget.assist_turns_limit ?? "∞"} Assist turns · ${budget.ai_credits_used}/${budget.ai_credits_limit ?? "∞"} credits` : "Loading…"}
          </span>
        </header>

        {budget && !budget.configured && (
          <div className="mx-auto w-full max-w-[760px] px-5">
            <div className="rounded-2xl border border-[#e3e4e7] bg-[#faf8f5] px-4 py-3 text-sm text-[#52525b]" data-testid="agent-not-configured">
              Postry Agent isn’t switched on yet. Please try again later.
            </div>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto" data-testid="agent-thread">
          <div className="mx-auto w-full max-w-[760px] px-5 py-6">
            {!turns.length && !send.isPending && (
              <div className="pt-[10vh]" data-testid="agent-empty">
                <div className="flex flex-col items-center text-center">
                  <AgentFigure state="idle" size={104} label="Postry Agent" />
                  <h1 className="mt-5 text-[32px] font-semibold leading-tight tracking-tight">What can I do for you?</h1>
                  <p className="mt-2 max-w-md text-[15px] leading-relaxed text-[#71717a]">
                    Give me a task. I plan and draft inside Postry — and ask before anything is created, sent or published.
                  </p>
                </div>
                <div className="mt-10 grid gap-3 sm:grid-cols-2">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s.title}
                      type="button"
                      onClick={() => submit(s.text)}
                      disabled={!canEdit}
                      className="rounded-2xl border border-[#e3e4e7] bg-white p-4 text-left transition hover:border-[#d8d2c4] hover:shadow-[0_6px_20px_-12px_rgba(28,25,23,0.25)] disabled:opacity-50"
                      data-testid="agent-suggestion"
                    >
                      <span className="flex items-center gap-1.5 text-sm font-semibold">
                        <Sparkles className="h-3.5 w-3.5 text-[#6e56cf]" /> {s.title}
                      </span>
                      <span className="mt-1 block text-sm leading-relaxed text-[#71717a]">{s.text}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-8">
              {turns.map((t, i) =>
                t.role === "user" ? (
                  <div key={i} className="flex justify-end">
                    <div className="max-w-[75%] whitespace-pre-wrap rounded-[22px] bg-[#f0efe8] px-5 py-3 text-[15px] leading-relaxed">
                      {t.text}
                    </div>
                  </div>
                ) : (
                  <div key={i} className="flex gap-3.5">
                    <span className="mt-0.5 shrink-0"><AgentFigure state="idle" size={36} /></span>
                    <div className="min-w-0 flex-1">
                      <Markdown text={t.text} onUse={(q) => submit(`Turn this into a draft post: ${q}`)} />
                      <p className="mt-3 flex items-center gap-1.5 text-xs text-[#6f6e69]"><Check className="h-3.5 w-3.5 text-[#6e56cf]" /> Read your brand voice{(t.approvals || []).length ? " · draft ready for approval" : ""}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-[#a39e93]">
                        <span className="rounded-full bg-[#f0f0f2] px-2.5 py-1 font-medium text-[#71717a]">{modelLabel(t.model)}</span>
                        <span className="rounded-full bg-[#f0f0f2] px-2.5 py-1 font-medium text-[#71717a]">{eur(t.cost_eur)} this task</span>
                      </div>

                      {(t.approvals || []).map((a) => (
                        <div
                          key={a.id}
                          className="mt-4 rounded-2xl border border-[#e7e4da] bg-white p-5 shadow-[0_10px_30px_-18px_rgba(28,25,23,0.35)]"
                          data-testid={`agent-approval-${a.id}`}
                        >
                          <div className="flex items-center gap-2 text-sm font-semibold">
                            <ShieldCheck className="h-4 w-4 text-[#6e56cf]" />
                            Approval needed
                            <span className="font-mono text-[11px] font-normal text-[#a39e93]">{a.tool}</span>
                          </div>
                          <p className="mt-1 text-sm text-[#71717a]">Approve and I save this in your Postry Drafts/Calendar. Nothing publishes.</p>
                          <div className="mt-3 whitespace-pre-wrap rounded-xl bg-[#faf8f5] p-4 text-[15px] leading-relaxed">
                            {a.args?.text || "Untitled draft"}
                          </div>
                          {decided[a.id] ? (
                            <p className="mt-4 flex items-center gap-1.5 text-sm font-medium text-[#3f6212]">
                              <Check className="h-4 w-4" />
                              {decided[a.id] === "approved" ? "Approved — saved in Drafts/Calendar. Nothing published." : "Declined — never retried."}
                            </p>
                          ) : (
                            <div className="mt-4 flex gap-2">
                              <button
                                type="button"
                                className="flex h-10 items-center gap-1.5 rounded-full bg-[#18181b] px-5 text-sm font-medium text-white transition hover:bg-[#2c2c30] disabled:opacity-50"
                                disabled={decide.isPending}
                                onClick={() => decide.mutate({ id: a.id, approve: true })}
                                data-testid={`agent-approve-${a.id}`}
                              >
                                {decide.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                                Approve
                              </button>
                              <button
                                type="button"
                                className="flex h-10 items-center gap-1.5 rounded-full border border-[#e7e4da] bg-white px-5 text-sm font-medium transition hover:bg-[#faf8f5] disabled:opacity-50"
                                disabled={decide.isPending}
                                onClick={() => decide.mutate({ id: a.id, approve: false })}
                                data-testid={`agent-decline-${a.id}`}
                              >
                                <X className="h-4 w-4" /> Decline
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ),
              )}

              {send.isPending && (
                <div className="flex items-center gap-4" data-testid="agent-working" aria-live="polite">
                  <AgentFigure state={PHASES[phase].state} size={72} label={`Postry Agent is ${PHASES[phase].label.toLowerCase()}`} />
                  <div>
                    <p className="text-[15px] font-medium text-[#3f3f46]">
                      {PHASES[phase].label}
                      <span className="pa-status-dots" aria-hidden="true"><span>.</span><span>.</span><span>.</span></span>
                    </p>
                    <div className="mt-2 flex gap-1.5" aria-hidden="true">
                      {PHASES.map((ph, i) => (
                        <span key={ph.state} className={`h-1.5 rounded-full transition-all ${i === phase ? "w-7 bg-[#6e56cf]" : i < phase ? "w-3.5 bg-[#c4b8ec]" : "w-3.5 bg-[#e3e4e7]"}`} />
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
            <div ref={bottomRef} />
          </div>
        </div>

        {/* Composer */}
        <div className="shrink-0 px-5 pb-4">
          <form
            className="mx-auto w-full max-w-[760px]"
            onSubmit={(e) => { e.preventDefault(); submit(); }}
          >
            <div className="rounded-[28px] border border-[#e7e4da] bg-white p-3 shadow-[0_12px_36px_-16px_rgba(28,25,23,0.28)] transition focus-within:border-[#d8d2c4]">
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } }}
                rows={2}
                className="w-full resize-none bg-transparent px-2.5 pt-1 text-[15px] leading-relaxed outline-none placeholder:text-[#b6b0a2]"
                placeholder="Give Postry Agent a task…"
                disabled={!canEdit}
                data-testid="agent-input"
              />
              <div className="flex items-center gap-2 pt-1">
                <span className="ml-auto rounded-full bg-[#f0f0f2] px-3 py-1.5 text-xs font-medium text-[#71717a]">{modelLabel([...turns].reverse().find((t) => t.model)?.model)}</span>
                <button
                  type="submit"
                  aria-label="Send"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-[#18181b] text-white transition hover:bg-[#2c2c30] disabled:bg-[#e7e4da] disabled:text-[#a39e93]"
                  disabled={!canEdit || send.isPending || !input.trim()}
                  data-testid="agent-send"
                >
                  {send.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-[18px] w-[18px]" />}
                </button>
              </div>
            </div>
            <p className="mt-2.5 text-center text-[11px] text-[#b6b0a2]">
              Postry Agent can make mistakes. Writes need approval · nothing publishes without you.
            </p>
          </form>
        </div>
      </main>
    </div>
  );
}
