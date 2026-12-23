import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUp, Check, ChevronDown, Loader2, MessageSquare, Mic, Plus,
  Search, ShieldCheck, Sparkles, SquarePen, X,
} from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { useWorkspace } from "@/context/WorkspaceContext";

// Postry Agent — a familiar chat-app layout (conversations rail, centred
// thread, big rounded composer) with original Postry branding. Ember routes,
// Spark acts. Test guardrails: €30 hard cap, per-user task cap, every write
// needs approval, approved actions create an internal draft only.
const SUGGESTIONS = [
  { title: "Draft a post", text: "Draft a post announcing many clips scheduled for the whole week, first video free" },
  { title: "Plan my week", text: "Plan a week of posts for Creator Clips" },
  { title: "Write a hook", text: "Write a hook for a short AI automation demo" },
  { title: "Grow a page", text: "Give me 5 post ideas to grow a faceless page this week" },
];

const eur = (n) => `€${Number(n || 0).toFixed(n && n < 0.01 ? 4 : 2)}`;
const modelLabel = (m) => (m?.includes("ember") ? "Ember" : "Spark");

export default function Agent() {
  const { canEdit } = useWorkspace();
  const qc = useQueryClient();
  const [input, setInput] = useState("");
  const [turns, setTurns] = useState([]); // {role, text, model?, cost_eur?, approvals?}
  const [decided, setDecided] = useState({}); // actionId -> "approved" | "declined"
  const [chats, setChats] = useState([{ id: 1, title: "New task" }]);
  const [activeChat, setActiveChat] = useState(1);
  const bottomRef = useRef(null);

  const { data: budget } = useQuery({
    queryKey: ["muse-agent-budget"],
    queryFn: () => api.get("/muse-agent/budget").then((r) => r.data),
  });

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [turns]);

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
      toast.success(r.status === "approved" ? "Approved — saved as an internal draft. Nothing published." : "Declined. It will not be retried.");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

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

  const pct = budget?.cap_eur ? Math.min(100, (budget.spent_eur / budget.cap_eur) * 100) : 0;

  return (
    <div className="flex h-full min-h-0 bg-[#fdfdfc] text-[#18181b]" data-testid="agent-page">
      {/* Conversations rail */}
      <aside className="hidden w-[264px] shrink-0 flex-col border-r border-[#eceae4] bg-[#f7f6f2] px-3 py-4 md:flex" data-testid="agent-rail">
        <div className="flex items-center gap-2 px-2 pb-4">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#6e56cf] text-white">
            <Sparkles className="h-4 w-4" />
          </span>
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

        <div className="mt-3 flex items-center gap-2 rounded-full border border-[#e7e4da] bg-white px-3.5 py-2 text-sm text-[#a1a1aa]">
          <Search className="h-4 w-4" /> Search tasks
        </div>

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
            <span className="font-medium text-[#3f3f46]">Test budget</span>
            <span>{budget ? `${eur(budget.spent_eur)} / ${eur(budget.cap_eur)}` : "…"}</span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#e7e4da]">
            <div className="h-full rounded-full bg-[#6e56cf] transition-all" style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-[#a39e93]">
            {budget ? `${budget.your_tasks}/${budget.your_task_cap} tasks · hard stop at the cap` : "Loading…"}
          </p>
        </div>
      </aside>

      {/* Chat column */}
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between px-5">
          <button type="button" className="flex items-center gap-1.5 rounded-full px-2 py-1 text-[15px] font-semibold tracking-tight transition hover:bg-[#f4f2ec]">
            Postry Agent <ChevronDown className="h-4 w-4 text-[#a39e93]" />
          </button>
          <span className="rounded-full border border-[#eceae4] bg-white px-3 py-1.5 text-xs font-medium text-[#52525b]" data-testid="agent-budget-chip">
            {budget ? `${eur(budget.spent_eur)} of ${eur(budget.cap_eur)}` : "Loading budget…"}
          </span>
        </header>

        {budget && !budget.configured && (
          <div className="mx-auto w-full max-w-[760px] px-5">
            <div className="rounded-2xl border border-[#eceae4] bg-[#faf8f5] px-4 py-3 text-sm text-[#52525b]" data-testid="agent-not-configured">
              Agent isn’t configured yet. Add <span className="font-mono text-xs">MODEL_API_KEY</span> on the server to turn it on.
            </div>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto" data-testid="agent-thread">
          <div className="mx-auto w-full max-w-[760px] px-5 py-6">
            {!turns.length && !send.isPending && (
              <div className="pt-[10vh]" data-testid="agent-empty">
                <div className="flex flex-col items-center text-center">
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#6e56cf] text-white shadow-[0_10px_24px_-10px_rgba(110,86,207,0.8)]">
                    <Sparkles className="h-6 w-6" />
                  </span>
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
                      className="rounded-2xl border border-[#eceae4] bg-white p-4 text-left transition hover:border-[#d8d2c4] hover:shadow-[0_6px_20px_-12px_rgba(28,25,23,0.25)] disabled:opacity-50"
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
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#6e56cf] text-white">
                      <Sparkles className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="whitespace-pre-wrap text-[15px] leading-7">{t.text}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-[#a39e93]">
                        <span className="rounded-full bg-[#f4f2ec] px-2.5 py-1 font-medium text-[#71717a]">{modelLabel(t.model)}</span>
                        <span className="rounded-full bg-[#f4f2ec] px-2.5 py-1 font-medium text-[#71717a]">{eur(t.cost_eur)} this task</span>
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
                          <p className="mt-1 text-sm text-[#71717a]">Approve and I save this as an internal draft. Nothing publishes.</p>
                          <div className="mt-3 whitespace-pre-wrap rounded-xl bg-[#faf8f5] p-4 text-[15px] leading-relaxed">
                            {a.args?.text || "Untitled draft"}
                          </div>
                          {decided[a.id] ? (
                            <p className="mt-4 flex items-center gap-1.5 text-sm font-medium text-[#3f6212]">
                              <Check className="h-4 w-4" />
                              {decided[a.id] === "approved" ? "Approved — internal draft saved. Nothing published." : "Declined — never retried."}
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
                                Approve draft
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
                <div className="flex items-center gap-3.5" data-testid="agent-working">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#6e56cf] text-white">
                    <Sparkles className="h-4 w-4" />
                  </span>
                  <span className="animate-pulse text-[15px] text-[#71717a]">Working…</span>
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
                <button type="button" aria-label="Attach" className="flex h-9 w-9 items-center justify-center rounded-full border border-[#e7e4da] text-[#52525b] transition hover:bg-[#faf8f5]">
                  <Plus className="h-[18px] w-[18px]" />
                </button>
                <span className="ml-auto rounded-full bg-[#f4f2ec] px-3 py-1.5 text-xs font-medium text-[#71717a]">Spark</span>
                <button type="button" aria-label="Voice" className="flex h-9 w-9 items-center justify-center rounded-full text-[#52525b] transition hover:bg-[#faf8f5]">
                  <Mic className="h-[18px] w-[18px]" />
                </button>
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
              Postry Agent can make mistakes. €30 test cap · writes need approval · nothing publishes without you.
            </p>
          </form>
        </div>
      </main>
    </div>
  );
}
