import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useLocation } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUp, CornerDownLeft, MessageSquare, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { api, streamAI } from "@/lib/api";
import { useAssistant } from "@/context/WorkspaceContext";

const QUICK = ["Make it shorter", "Give me 3 stronger hooks", "Suggest hashtags", "When should I post this?", "Adapt this for X"];

const splitPost = (text) => {
  const m = text.match(/<post>([\s\S]*?)(<\/post>|$)/);
  return { post: m ? m[1].trim() : "", rest: text.replace(/<post>[\s\S]*?(<\/post>|$)/, "").trim() };
};

const Bubble = ({ m, onInsert }) => {
  const { post, rest } = m.role === "assistant" ? splitPost(m.text) : { post: "", rest: m.text };
  if (m.role === "user") return <div className="ml-10 rounded-xl rounded-tr-sm bg-[#6e56cf] px-3.5 py-2.5 text-[13px] text-[#ffffff]">{m.text}</div>;
  return (
    <div className="space-y-2 text-[13px] leading-relaxed text-[#18181b]">
      {rest && <p className="whitespace-pre-wrap">{rest}</p>}
      {post && (
        <div className="rounded-lg border border-[#e4e4e7] bg-[#ffffff] p-3">
          <p className="whitespace-pre-wrap">{post}</p>
          {onInsert && <button className="btn-ghost mt-2 text-[#4c3f91]" onClick={() => onInsert(post)} data-testid="assistant-insert-button"><CornerDownLeft className="h-3.5 w-3.5" /> Insert into editor</button>}
        </div>
      )}
    </div>
  );
};

export function AssistantDrawer() {
  const { open, setOpen, pageContext } = useAssistant();
  const loc = useLocation();
  const qc = useQueryClient();
  const [input, setInput] = useState("");
  const [live, setLive] = useState(null);
  const [busy, setBusy] = useState(false);
  const endRef = useRef(null);
  const { data: history = [] } = useQuery({ queryKey: ["assistant"], queryFn: () => api.get("/ai/assistant/history").then((r) => r.data), enabled: open });

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") { e.preventDefault(); setOpen((o) => !o); }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [history, live]);
  useEffect(() => { if (window.innerWidth < 768) setOpen(false); }, [loc.pathname, setOpen]);

  const send = async (text) => {
    const message = (text ?? input).trim();
    if (!message || busy) return;
    setInput(""); setBusy(true);
    qc.setQueryData(["assistant"], (h = []) => [...h, { id: `u${Date.now()}`, role: "user", text: message }]);
    setLive("");
    try {
      await streamAI("/ai/assistant/stream", { message, page: pageContext.page, context: pageContext.text }, (full) => setLive(full));
    } catch (e) { toast.error(e.message); }
    setLive(null); setBusy(false);
    qc.invalidateQueries({ queryKey: ["assistant"] });
  };
  const clear = async () => { await api.delete("/ai/assistant/history"); qc.invalidateQueries({ queryKey: ["assistant"] }); };

  return (
    <AnimatePresence>
      {open && (
        <motion.aside
          initial={{ x: "100%", opacity: 0.5 }} animate={{ x: 0, opacity: 1 }} exit={{ x: "100%", opacity: 0 }} transition={{ type: "spring", damping: 30, stiffness: 300 }}
          className="fixed bottom-3 right-3 top-3 z-50 flex w-[calc(100%-24px)] max-w-[400px] flex-col rounded-2xl border border-[#ececee] bg-[#ffffff]/90 shadow-[0_24px_60px_rgba(28,25,23,0.12)] backdrop-blur-2xl"
          data-testid="ai-assistant-drawer-panel"
        >
          <div className="flex items-center gap-2 border-b border-[#ececee] px-4 py-3">
            <MessageSquare className="h-4 w-4 text-[#71717a]" />
            <span className="text-[15px] font-semibold">Ask Postry</span>
            <span className="rounded border border-[#ececee] px-1.5 font-mono text-[10px] text-[#a1a1aa]">⌘J</span>
            <button className="btn-ghost ml-auto h-8 w-8 justify-center" onClick={clear} title="Clear conversation" data-testid="assistant-clear-button"><Trash2 className="h-3.5 w-3.5" /></button>
            <button className="btn-ghost h-8 w-8 justify-center" onClick={() => setOpen(false)} data-testid="assistant-close-button"><X className="h-4 w-4" /></button>
          </div>
          {pageContext.page && (
            <div className="border-b border-[#f4f4f5] px-4 py-2 text-[11px] text-[#71717a]" data-testid="assistant-context-label">
              Working with: <span className="font-medium text-[#18181b]">{pageContext.page}</span>{pageContext.text ? " · current text attached" : ""}
            </div>
          )}
          <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
            {!history.length && live === null && (
              <div className="space-y-3 pt-6">
                <p className="text-lg font-semibold tracking-tight leading-snug text-[#18181b]">Ask anything.</p>
                <p className="text-[13px] text-[#71717a]">General questions, research, or post help — I can also see what you're working on and write in your brand voice. Nothing publishes without you.</p>
              </div>
            )}
            {history.map((m) => <Bubble key={m.id} m={m} onInsert={pageContext.onInsert} />)}
            {live !== null && <div className="typing-caret whitespace-pre-wrap text-[13px] leading-relaxed text-[#18181b]" data-testid="assistant-streaming">{splitPost(live).rest || splitPost(live).post}</div>}
            <div ref={endRef} />
          </div>
          <div className="flex flex-wrap gap-1.5 px-4 pb-2">
            {QUICK.map((q) => <button key={q} className="chip hover:border-[#e4e4e7] hover:text-[#4c3f91]" onClick={() => send(q)} disabled={busy}>{q}</button>)}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); send(); }} className="m-3 mt-1 flex items-end gap-2 rounded-xl border border-[#e4e4e7] bg-white p-2 focus-within:border-[#4c3f91]">
            <textarea value={input} onChange={(e) => setInput(e.target.value)} rows={2} placeholder="Ask anything…" data-testid="assistant-input"
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
              className="flex-1 resize-none bg-transparent px-1 text-[13px] outline-none placeholder:text-[#a1a1aa]" />
            <button type="submit" disabled={busy || !input.trim()} className="btn-primary h-8 w-8 justify-center p-0" data-testid="assistant-send-button"><ArrowUp className="h-4 w-4" /></button>
          </form>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
