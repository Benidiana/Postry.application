import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { ArrowRight, Copy, Loader2, Recycle } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { PLATFORM_META } from "@/lib/constants";
import { useChannels, usePosts, useRefresh } from "@/lib/queries";
import { PageHeader, PlatformChip, PlatformGlyph } from "@/components/common";
import { CharGauge } from "@/components/common/PostPreview";
import { useWorkspace } from "@/context/WorkspaceContext";

const TARGETS = ["linkedin", "x", "instagram", "threads", "bluesky", "facebook"];

export default function Repurpose() {
  const nav = useNavigate();
  const refresh = useRefresh();
  const { canEdit } = useWorkspace();
  const { data: channels = [] } = useChannels();
  const { data: posts = [] } = usePosts("status=published,draft,scheduled");
  const [source, setSource] = useState("");
  const [targets, setTargets] = useState(["linkedin", "x", "instagram"]);
  const [results, setResults] = useState(null);

  const run = useMutation({
    mutationFn: () => api.post("/ai/repurpose", { source, targets }).then((r) => r.data.results),
    onSuccess: setResults, onError: (e) => toast.error(errorMessage(e)),
  });
  const toDraft = async (platform, text) => {
    try {
      const { data } = await api.post("/posts", { caption: text, channel_ids: channels.filter((c) => c.platform === platform).map((c) => c.id), source: "repurpose" });
      refresh("posts", "overview");
      nav(`/studio?post=${data.id}`);
    } catch (e) { toast.error(errorMessage(e)); }
  };
  const toggle = (t) => setTargets((s) => (s.includes(t) ? s.filter((x) => x !== t) : [...s, t]));

  return (
    <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8" data-testid="repurpose-page">
      <PageHeader eyebrow="Content" title="Repurpose" description="One idea, every platform. Paste an article, transcript or newsletter — or start from an existing post." />
      <div className="grid gap-8 lg:grid-cols-[1fr_1.2fr]">
        <div className="space-y-4">
          <select className="field text-xs" onChange={(e) => { const p = posts.find((x) => x.id === e.target.value); if (p) setSource(p.caption); }} defaultValue="" data-testid="repurpose-existing-select">
            <option value="" disabled>Start from an existing post…</option>
            {posts.map((p) => <option key={p.id} value={p.id}>{p.caption.slice(0, 80)}</option>)}
          </select>
          <textarea value={source} onChange={(e) => setSource(e.target.value)} rows={14} className="field resize-none font-serif text-[15px] leading-relaxed" placeholder="Paste source content…" data-testid="repurpose-source-input" />
          <div>
            <div className="eyebrow mb-2 text-[10px]">Adapt for</div>
            <div className="flex flex-wrap gap-1.5">{TARGETS.map((t) => <PlatformChip key={t} platform={t} active={targets.includes(t)} onClick={() => toggle(t)} testId={`repurpose-target-${t}`} />)}</div>
          </div>
          <button className="btn-ai py-2.5" disabled={!source.trim() || !targets.length || run.isPending || !canEdit} onClick={() => run.mutate()} data-testid="repurpose-run-button">
            {run.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Recycle className="h-3.5 w-3.5" />} Repurpose into {targets.length} post{targets.length === 1 ? "" : "s"}
          </button>
        </div>
        <div className="space-y-4" data-testid="repurpose-results">
          {!results && !run.isPending && <div className="rounded-xl border border-dashed border-[#e4e4e7] p-8 text-sm text-[#71717a]">Adapted versions appear here, each sized and shaped for its platform. Edit freely before sending to the Studio.</div>}
          {run.isPending && targets.map((t) => <div key={t} className="h-32 animate-pulse rounded-xl bg-[#f4f4f5]" />)}
          {results && Object.entries(results).map(([p, text], i) => (
            <motion.div key={p} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.07 }} className="lumen-card p-4" data-testid={`repurpose-result-${p}`}>
              <div className="mb-2 flex items-center gap-2"><PlatformGlyph platform={p} size={20} /><span className="text-[13px] font-semibold">{PLATFORM_META[p].name}</span><span className="ml-auto"><CharGauge count={text.length} platform={p} /></span></div>
              <textarea value={text} onChange={(e) => setResults((r) => ({ ...r, [p]: e.target.value }))} rows={Math.min(10, Math.max(3, text.split("\n").length + 1))} className="w-full resize-none bg-transparent text-[13px] leading-relaxed outline-none" data-testid={`repurpose-result-text-${p}`} />
              <div className="flex gap-1 border-t border-[#f4f4f5] pt-2">
                <button className="btn-ghost" onClick={() => { navigator.clipboard.writeText(text); toast.success("Copied"); }}><Copy className="h-3.5 w-3.5" /> Copy</button>
                <button className="btn-ghost ml-auto text-[#4c3f91]" onClick={() => toDraft(p, text)} disabled={!canEdit} data-testid={`repurpose-to-studio-${p}`}>Open in Studio <ArrowRight className="h-3.5 w-3.5" /></button>
              </div>
            </motion.div>
          ))}
        </div>
      </div>
    </div>
  );
}
