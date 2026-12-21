import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { ArrowLeft, Archive, Flag, Loader2, Paperclip, Search, Send } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { fmtAgo, PLATFORM_META } from "@/lib/constants";
import { useChannels, useRefresh } from "@/lib/queries";
import { Avatar, EmptyState, LoadingRows, PlatformGlyph, SampleBadge } from "@/components/common";
import { useAssistantContext, useWorkspace } from "@/context/WorkspaceContext";
import { cn } from "@/lib/utils";

const FILTERS = [["all", "All"], ["unread", "Unread"], ["priority", "Priority"], ["open", "Open"], ["closed", "Closed"]];

function ThreadList({ filter, setFilter, channel, setChannel, q, setQ, selected, onSelect }) {
  const qc = useQueryClient();
  const { data: channels = [] } = useChannels();
  const params = new URLSearchParams({ filter, q, channel_id: channel }).toString();
  const { data: convs, isLoading } = useQuery({ queryKey: ["conversations", params], queryFn: () => api.get(`/conversations?${params}`).then((r) => r.data), refetchInterval: 30000 });
  return (
    <div className="flex h-full flex-col">
      <div className="space-y-3 border-b border-[#ececee] p-4">
        <div className="relative"><Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#a1a1aa]" />
          <p className="text-[15px] font-semibold tracking-tight text-[#18181b]">Reply threads</p>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search replies" className="field pl-8 text-xs" data-testid="inbox-search-input" /></div>
        <div className="flex flex-wrap gap-1">
          {FILTERS.map(([k, l]) => <button key={k} className="chip" data-active={filter === k} onClick={() => setFilter(k)} data-testid={`inbox-filter-${k}`}>{l}</button>)}
        </div>
        <button type="button" className="btn-ghost w-full justify-center text-[12px]" onClick={async () => {
          try { const { data } = await api.post("/mentions/sync"); toast.success(data.added ? `${data.added} new mentions` : "Mentions are up to date"); qc.invalidateQueries({ queryKey: ["conversations"] }); }
          catch (e) { toast.error(errorMessage(e, "Could not refresh mentions")); }
        }} data-testid="inbox-refresh-mentions">Refresh public mentions</button>
        <select value={channel} onChange={(e) => setChannel(e.target.value)} className="field py-1.5 text-xs" data-testid="inbox-channel-filter">
          <option value="">All connected accounts</option>
          {channels.map((c) => <option key={c.id} value={c.id}>{c.display_name} · {PLATFORM_META[c.platform]?.name || c.platform}</option>)}
        </select>
      </div>
      <div className="flex-1 overflow-y-auto">
        {isLoading ? <LoadingRows className="p-3" /> : !convs?.length ? <p className="p-6 text-sm text-[#71717a]" data-testid="inbox-empty">No public replies match.</p> : convs.map((c) => (
          <button key={c.id} onClick={() => onSelect(c.id)} data-testid="inbox-thread-item"
            className={cn("relative flex w-full gap-3 border-b border-[#f4f4f5] px-4 py-3 text-left transition-colors", selected === c.id ? "bg-white" : "hover:bg-white/60")}>
            {selected === c.id && <motion.span layoutId="thread-active" className="absolute left-0 top-0 h-full w-[2px] bg-[#71717a]" />}
            <div className="relative"><Avatar name={c.contact.name} src={c.contact.avatar_url} size={34} /><PlatformGlyph platform={c.platform} size={14} className="absolute -bottom-0.5 -right-0.5 ring-2 ring-white" /></div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className={cn("truncate text-[13px]", c.unread ? "font-semibold text-[#18181b]" : "text-[#3f3f46]")}>{c.contact.name}</span>
                {c.priority === "high" && <Flag className="h-3 w-3 text-[#18181b]" />}
                <span className="ml-auto font-mono text-[10px] text-[#a1a1aa]">{fmtAgo(c.last_at)}</span>
              </div>
              <p className={cn("mt-0.5 line-clamp-2 text-xs", c.unread ? "text-[#3f3f46]" : "text-[#71717a]")}>{c.last_message}</p>
            </div>
            {c.unread && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#71717a]" data-testid="inbox-unread-dot" />}
          </button>
        ))}
      </div>
    </div>
  );
}

function Conversation({ conv, canEdit, onBack, refresh }) {
  const [text, setText] = useState("");
  const [suggestions, setSuggestions] = useState(null);
  const endRef = useRef(null);
  useEffect(() => { endRef.current?.scrollIntoView(); setSuggestions(null); setText(""); }, [conv.id]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [conv.messages.length]);
  useAssistantContext(`Public reply with ${conv.contact.name}`, conv.messages.map((m) => `${m.direction === "in" ? conv.contact.name : "Us"}: ${m.text}`).join("\n"), setText);

  const send = useMutation({
    mutationFn: () => api.post(`/conversations/${conv.id}/messages`, { text }),
    onSuccess: () => { setText(""); refresh(); toast.success(conv.is_sample ? "Reply saved (sample conversation, not sent)" : "Reply sent"); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const suggest = useMutation({
    mutationFn: () => api.post("/ai/reply-suggestions", { conversation_id: conv.id }).then((r) => r.data.suggestions),
    onSuccess: setSuggestions, onError: (e) => toast.error(errorMessage(e)),
  });
  const update = useMutation({ mutationFn: (data) => api.patch(`/conversations/${conv.id}`, data), onSuccess: refresh });

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 border-b border-[#ececee] px-5 py-3">
        <button className="btn-ghost h-8 w-8 justify-center md:hidden" onClick={onBack} data-testid="inbox-back-button"><ArrowLeft className="h-4 w-4" /></button>
        <Avatar name={conv.contact.name} src={conv.contact.avatar_url} size={32} />
        <div className="min-w-0"><div className="flex items-center gap-2 text-sm font-semibold">{conv.contact.name}<SampleBadge show={conv.is_sample} /></div><div className="text-[11px] text-[#71717a]">{conv.contact.handle} · via {PLATFORM_META[conv.platform]?.name || conv.platform}</div></div>
        <div className="ml-auto flex gap-1">
          <button className="btn-ghost" disabled={!canEdit} onClick={() => update.mutate({ priority: conv.priority === "high" ? "normal" : "high" })} data-testid="inbox-priority-toggle"><Flag className={cn("h-3.5 w-3.5", conv.priority === "high" && "fill-[#18181b] text-[#18181b]")} /> Priority</button>
          <button className="btn-ghost" disabled={!canEdit} onClick={() => update.mutate({ status: conv.status === "closed" ? "open" : "closed" })} data-testid="inbox-close-toggle"><Archive className="h-3.5 w-3.5" /> {conv.status === "closed" ? "Reopen" : "Close"}</button>
        </div>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto bg-[#ffffff] px-5 py-6" data-testid="inbox-messages">
        {conv.messages.map((m, i) => (
          <motion.div key={m.id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i * 0.03, 0.3) }}
            className={cn("max-w-[78%] rounded-2xl px-4 py-2.5 text-[13px] leading-relaxed", m.direction === "in" ? "rounded-tl-sm border border-[#ececee] bg-white" : "ml-auto rounded-tr-sm bg-[#6e56cf] text-[#ffffff]")}>
            <p className="whitespace-pre-wrap">{m.text}</p>
            <div className={cn("mt-1 font-mono text-[10px]", m.direction === "in" ? "text-[#a1a1aa]" : "text-[#a1a1aa]")}>{m.author} · {fmtAgo(m.created_at)}</div>
          </motion.div>
        ))}
        <div ref={endRef} />
      </div>
      {suggestions && (
        <div className="flex gap-2 overflow-x-auto border-t border-[#ececee] bg-[#ffffff] px-5 py-3" data-testid="inbox-suggestions">
          {suggestions.map((s, i) => (
            <button key={i} onClick={() => setText(s.text)} className="w-64 shrink-0 rounded-lg border border-[#e4e4e7] bg-white p-3 text-left text-xs transition-shadow hover:shadow-md" data-testid={`inbox-suggestion-${i}`}>
              <span className="eyebrow text-[9px] text-[#1b1b1a]">{s.tone}</span><p className="mt-1 line-clamp-3 text-[#3f3f46]">{s.text}</p>
            </button>
          ))}
        </div>
      )}
      <div className="border-t border-[#ececee] p-4">
        <div className="rounded-xl border border-[#e4e4e7] bg-white p-2 focus-within:border-[#4c3f91]">
          {!conv.is_sample && conv.external_id && <p className="px-2 pb-1 text-[11px] text-[#71717a]" data-testid="inbox-public-reply-note">Posted publicly on {conv.platform === "x" ? "X" : conv.platform === "bluesky" ? "Bluesky" : conv.platform === "youtube" ? "YouTube" : conv.platform}.</p>}
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} disabled={!canEdit} placeholder={canEdit ? (conv.is_sample ? `Reply to ${conv.contact.name}…` : "Write a public reply…") : "Viewers can't reply"}
            className="w-full resize-none bg-transparent px-2 py-1 text-[13px] outline-none" data-testid="inbox-reply-input"
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && text.trim()) send.mutate(); }} />
          <div className="flex items-center gap-2">
            <button className="btn-ghost" disabled title="Attachments aren't supported for this channel's API" data-testid="inbox-attach-button"><Paperclip className="h-3.5 w-3.5" /></button>
            <button className="btn-ai" onClick={() => suggest.mutate()} disabled={!canEdit || suggest.isPending} data-testid="inbox-ai-reply-button">
              {suggest.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Suggest replies
            </button>
            <button className="btn-primary ml-auto" onClick={() => send.mutate()} disabled={!text.trim() || send.isPending || !canEdit} data-testid="inbox-send-button"><Send className="h-3.5 w-3.5" /> Send</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ContextPanel({ conv }) {
  const summary = useMutation({ mutationFn: () => api.post("/ai/summary", { conversation_id: conv.id }).then((r) => r.data), onError: (e) => toast.error(errorMessage(e)) });
  useEffect(() => { summary.reset(); }, [conv.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="h-full space-y-6 overflow-y-auto p-5" data-testid="inbox-context-panel">
      <div className="flex flex-col items-start gap-3">
        <Avatar name={conv.contact.name} src={conv.contact.avatar_url} size={52} />
        <div><div className="text-[15px] font-semibold">{conv.contact.name}</div><div className="text-xs text-[#71717a]">{conv.contact.handle}</div></div>
        {conv.contact.note && <span className="chip">{conv.contact.note}</span>}
      </div>
      <dl className="space-y-2 text-xs">
        {[["Channel", PLATFORM_META[conv.platform]?.name || conv.platform], ["Status", conv.status], ["Priority", conv.priority], ["Conversations", conv.history_count], ["Messages", conv.messages.length]].map(([k, v]) => (
          <div key={k} className="flex justify-between border-b border-[#f4f4f5] pb-2"><dt className="text-[#71717a]">{k}</dt><dd className="font-medium capitalize">{v}</dd></div>
        ))}
      </dl>
      <div className="ai-ring rounded-xl bg-white/80 p-4">
        <div className="mb-2 flex items-center gap-2"><span className="text-xs font-semibold text-[#71717a]">Summary</span></div>
        {summary.data ? (
          <div className="space-y-2 text-xs text-[#3f3f46]" data-testid="inbox-ai-summary">
            <p className="leading-relaxed">{summary.data.summary}</p>
            <div className="flex flex-wrap gap-1"><span className="chip capitalize">{summary.data.sentiment}</span><span className="chip capitalize">{summary.data.intent}</span></div>
            {summary.data.next_step && <p className="text-[#71717a]"><span className="font-medium text-[#18181b]">Next:</span> {summary.data.next_step}</p>}
          </div>
        ) : (
          <button className="btn-ghost -ml-2 text-[#4c3f91]" onClick={() => summary.mutate()} disabled={summary.isPending} data-testid="inbox-summarize-button">
            {summary.isPending ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Reading thread…</> : "Summarise this conversation"}
          </button>
        )}
      </div>
    </div>
  );
}

export default function Inbox() {
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState("all");
  const [channel, setChannel] = useState("");
  const [q, setQ] = useState("");
  const { canEdit } = useWorkspace();
  const refresh = useRefresh();
  const selected = params.get("c");
  const { data: conv, isLoading } = useQuery({ queryKey: ["conversation", selected], queryFn: () => api.get(`/conversations/${selected}`).then((r) => r.data), enabled: !!selected });
  useEffect(() => { if (conv) refresh("conversations", "overview"); }, [conv?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const select = (id) => setParams({ c: id });
  const refreshAll = useMemo(() => () => refresh("conversation", "conversations", "overview"), [refresh]);

  return (
    <div className="flex h-full" data-testid="inbox-page">
      <div className={cn("w-full shrink-0 border-r border-[#ececee] bg-[#fafafa]/40 md:w-80", selected && "hidden md:block")}>
        <ThreadList {...{ filter, setFilter, channel, setChannel, q, setQ, selected, onSelect: select }} />
      </div>
      <div className={cn("min-w-0 flex-1 bg-[#ffffff]", !selected && "hidden md:block")}>
        {!selected ? <div className="p-10"><EmptyState title="Reply threads" body="Open a thread to read and send a public reply. Comment hide, flag, and resolve live in Comment moderation. Supported networks include X, Bluesky, YouTube, Mastodon, Instagram, Facebook, and Threads. LinkedIn and TikTok cannot reply with standard public scopes. Sample threads stay inside Postry." /></div>
          : isLoading || !conv ? <LoadingRows className="p-6" /> : <Conversation conv={conv} canEdit={canEdit} onBack={() => setParams({})} refresh={refreshAll} />}
      </div>
      {conv && selected && <div className="hidden w-72 shrink-0 border-l border-[#ececee] bg-[#fafafa]/40 xl:block"><ContextPanel conv={conv} /></div>}
    </div>
  );
}
