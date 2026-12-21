import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { Check, EyeOff, Flag, Loader2, Reply, Search } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { fmtAgo } from "@/lib/constants";
import { useRefresh } from "@/lib/queries";
import { Avatar, EmptyState, LoadingRows, PageHeader, PlatformGlyph, SampleBadge, StatusPill } from "@/components/common";
import { Checkbox } from "@/components/ui/checkbox";
import { useWorkspace } from "@/context/WorkspaceContext";

const STATUS_TABS = [["", "All"], ["new", "Needs review"], ["replied", "Replied"], ["flagged", "Flagged"], ["hidden", "Hidden"], ["resolved", "Resolved"]];

function CommentRow({ c, selected, toggle, canEdit, refresh }) {
  const [replying, setReplying] = useState(false);
  const [text, setText] = useState("");
  const act = useMutation({ mutationFn: (status) => api.patch(`/comments/${c.id}`, { status }), onSuccess: () => refresh(), onError: (e) => toast.error(errorMessage(e)) });
  const reply = useMutation({
    mutationFn: () => api.post(`/comments/${c.id}/reply`, { text }),
    onSuccess: () => { setReplying(false); setText(""); refresh(); toast.success(c.is_sample ? "Reply saved (sample, not posted)" : "Reply posted"); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const suggest = useMutation({
    mutationFn: () => api.post("/ai/reply-suggestions", { comment_id: c.id }).then((r) => r.data.suggestions),
    onSuccess: (s) => { setReplying(true); setText(s[0]?.text || ""); }, onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <motion.li layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, height: 0 }} className="grid grid-cols-[auto_1fr] gap-4 border-b border-[#ececee] px-5 py-4 lg:grid-cols-[auto_1fr_240px]" data-testid={`community-item-${c.id}`}>
      <Checkbox checked={selected} onCheckedChange={toggle} disabled={!canEdit} className="mt-1" data-testid={`community-select-${c.id}`} />
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          <Avatar name={c.author.name} size={24} /><span className="font-semibold">{c.author.name}</span><span className="text-[#a1a1aa]">{c.author.handle}</span>
          <PlatformGlyph platform={c.platform} size={14} /><span className="chip py-0 capitalize">{c.type}</span><StatusPill status={c.status} /><SampleBadge show={c.is_sample} />
          <span className="ml-auto font-mono text-[10px] text-[#a1a1aa]">{fmtAgo(c.created_at)}</span>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-[#18181b]">{c.text}</p>
        {c.replies?.map((r) => <p key={r.id} className="mt-2 border-l-2 border-[#e4e4e7] pl-3 text-[13px] text-[#52525b]"><span className="font-medium text-[#18181b]">{r.author}:</span> {r.text}</p>)}
        <AnimatePresence>
          {replying && (
            <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="mt-3 flex gap-2">
              <input value={text} onChange={(e) => setText(e.target.value)} className="field text-[13px]" placeholder="Write a public reply…" data-testid={`community-reply-input-${c.id}`} />
              <button className="btn-primary" onClick={() => reply.mutate()} disabled={!text.trim() || reply.isPending} data-testid={`community-reply-send-${c.id}`}>Reply</button>
            </motion.div>
          )}
        </AnimatePresence>
        {canEdit && (
          <div className="mt-3 flex flex-wrap gap-1">
            <button className="btn-ghost" onClick={() => setReplying((r) => !r)} data-testid={`community-reply-${c.id}`}><Reply className="h-3.5 w-3.5" /> Reply</button>
            <button className="btn-ghost" onClick={() => suggest.mutate()} disabled={suggest.isPending} data-testid={`community-ai-reply-${c.id}`}>{suggest.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} AI reply</button>
            <button className="btn-ghost" onClick={() => act.mutate("resolved")} data-testid={`community-resolve-${c.id}`}><Check className="h-3.5 w-3.5" /> Resolve</button>
            <button className="btn-ghost" onClick={() => act.mutate(c.status === "hidden" ? "new" : "hidden")} data-testid={`community-hide-${c.id}`}><EyeOff className="h-3.5 w-3.5" /> {c.status === "hidden" ? "Unhide" : "Hide"}</button>
            <button className="btn-ghost" onClick={() => act.mutate(c.status === "flagged" ? "new" : "flagged")} data-testid={`community-flag-${c.id}`}><Flag className="h-3.5 w-3.5" /> {c.status === "flagged" ? "Unflag" : "Flag"}</button>
          </div>
        )}
      </div>
      {c.post && (
        <div className="col-span-2 hidden rounded-lg border border-[#ececee] bg-[#ffffff] p-3 lg:col-span-1 lg:block">
          <div className="eyebrow mb-1 text-[9px]">On post</div>
          <p className="line-clamp-3 text-xs text-[#52525b]">{c.post.caption}</p>
        </div>
      )}
    </motion.li>
  );
}

export default function Community() {
  const [status, setStatus] = useState("new");
  const [type, setType] = useState("");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState([]);
  const { canEdit } = useWorkspace();
  const refreshKeys = useRefresh();
  const params = new URLSearchParams({ status, type, q }).toString();
  const { data, isLoading } = useQuery({ queryKey: ["comments", params], queryFn: () => api.get(`/comments?${params}`).then((r) => r.data) });
  const refresh = () => refreshKeys("comments", "overview");
  const bulk = useMutation({
    mutationFn: (s) => api.post("/comments/bulk", { ids: sel, status: s }),
    onSuccess: (r) => { toast.success(`${r.data.updated} updated`); setSel([]); refresh(); },
  });
  const toggle = (id) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  return (
    <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8" data-testid="community-page">
      <PageHeader eyebrow="Social" title="Comment moderation" description="A queue of comments and mentions. Hide, flag, resolve, or reply. Conversation threads live in Reply threads." />
      <div className="lumen-card overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-[#ececee] px-5 py-3">
          <div className="flex flex-wrap gap-1">{STATUS_TABS.map(([k, l]) => <button key={k} className="chip" data-active={status === k} onClick={() => setStatus(k)} data-testid={`community-tab-${k || "all"}`}>{l}</button>)}</div>
          <select value={type} onChange={(e) => setType(e.target.value)} className="field w-48 py-1.5 text-xs" data-testid="community-type-filter">
            <option value="">Comments & mentions</option><option value="comment">Comments</option><option value="mention">Mentions</option>
          </select>
          <button type="button" className="btn-ghost text-[12px]" onClick={async () => {
            try { const { data } = await api.post("/mentions/sync"); toast.success(data.added ? `${data.added} new mentions` : "Mentions are up to date"); refresh(); }
            catch (e) { toast.error(errorMessage(e, "Could not refresh mentions")); }
          }} data-testid="community-refresh-mentions">Refresh mentions</button>
          <div className="relative ml-auto w-56"><Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#a1a1aa]" /><input value={q} onChange={(e) => setQ(e.target.value)} className="field pl-8 text-xs" placeholder="Search text" data-testid="community-search-input" /></div>
        </div>
        <AnimatePresence>
          {sel.length > 0 && (
            <motion.div initial={{ height: 0 }} animate={{ height: "auto" }} exit={{ height: 0 }} className="flex items-center gap-2 overflow-hidden bg-[#6e56cf] px-5 py-2 text-xs text-[#ffffff]" data-testid="community-bulk-bar">
              {sel.length} selected
              {["resolved", "hidden", "flagged"].map((s) => <button key={s} onClick={() => bulk.mutate(s)} className="rounded-md px-2 py-1 capitalize hover:bg-white/10" data-testid={`community-bulk-${s}`}>Mark {s}</button>)}
              <button onClick={() => setSel([])} className="ml-auto rounded-md px-2 py-1 hover:bg-white/10">Clear</button>
            </motion.div>
          )}
        </AnimatePresence>
        {isLoading ? <LoadingRows className="p-5" /> : !data?.length ? <div className="p-6"><EmptyState title="Nothing here" body="No comments or mentions match these filters." /></div> : (
          <ul><AnimatePresence initial={false}>{data.map((c) => <CommentRow key={c.id} c={c} selected={sel.includes(c.id)} toggle={() => toggle(c.id)} canEdit={canEdit} refresh={refresh} />)}</AnimatePresence></ul>
        )}
      </div>
    </div>
  );
}
