import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Loader2, PenLine, RefreshCw, X } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { fmtDateTime, PLATFORM_META, tz } from "@/lib/constants";
import { useChannels, usePosts, useRefresh, refreshPosts } from "@/lib/queries";
import { EmptyState, LoadingRows, PageHeader, PlatformChip } from "@/components/common";
import { useWorkspace } from "@/context/WorkspaceContext";

const PLATFORMS = ["linkedin", "x", "threads", "bluesky"];

const isWeeklyDraft = (post) => post.review === "pending" && (
  post.source === "weekly" || (post.source === "automation" && post.automation === "weekly_drafts")
);

const draftWhen = (post) => post.suggested_at || post.created_at || "";

export default function Weekly() {
  const nav = useNavigate();
  const refresh = useRefresh();
  const { canEdit } = useWorkspace();
  const [platform, setPlatform] = useState("linkedin");
  const [focus, setFocus] = useState("");
  const { data: channels = [] } = useChannels();
  const { data: drafts, isLoading } = usePosts("status=draft");
  const queue = (drafts || []).filter(isWeeklyDraft).sort((a, b) => draftWhen(a).localeCompare(draftWhen(b)));
  const done = () => refreshPosts(refresh);

  const generate = useMutation({
    mutationFn: () => api.post("/ai/weekly", { platform, focus, count: 5 }).then((r) => r.data),
    onSuccess: (d) => { toast.success(`${d.created} drafts ready for review`); done(); }, onError: (e) => toast.error(errorMessage(e)),
  });
  const keep = async (p) => {
    if (p.source === "automation") {
      try {
        await api.post(`/accounts/automations/posts/${p.id}/approve`);
        toast.success("Kept this weekly draft");
      } catch (e) { toast.error(errorMessage(e)); }
      done();
      return;
    }
    if (!p.channel_ids.length) return toast.error(`Connect a ${PLATFORM_META[platform].name} channel first`, { action: { label: "Channels", onClick: () => nav("/channels") } });
    const when = new Date(p.suggested_at) > new Date() ? p.suggested_at : new Date(Date.now() + 3600e3).toISOString();
    try {
      const updated = (await api.post(`/posts/${p.id}/schedule`, { scheduled_at: when, timezone: tz })).data;
      toast.success(updated.status === "pending_approval" ? "Submitted for approval" : `Scheduled for ${fmtDateTime(when)}`);
    }
    catch (e) { toast.error(errorMessage(e)); }
    done();
  };
  const skip = async (p) => {
    if (p.source === "automation") await api.post(`/accounts/automations/posts/${p.id}/reject`);
    else await api.post(`/ai/weekly/${p.id}/skip`);
    done();
  };

  return (
    <div className="mx-auto max-w-4xl px-5 py-8 sm:px-8" data-testid="weekly-page">
      <PageHeader eyebrow="Content" title="Weekly drafts" description="A week of posts written in your voice. Keep schedules it at the suggested time, Edit opens it in the Studio, Skip removes it." />
      <div className="mb-8 flex flex-wrap items-center gap-2 rounded-2xl border border-[#ececee] bg-white/80 p-3">
        {PLATFORMS.map((p) => <PlatformChip key={p} platform={p} active={platform === p} onClick={() => setPlatform(p)} testId={`weekly-platform-${p}`} />)}
        <input value={focus} onChange={(e) => setFocus(e.target.value)} placeholder="Optional focus, e.g. our July workshop" className="field min-w-[200px] flex-1 py-1.5 text-xs" data-testid="weekly-focus-input" />
        <button className="btn-primary rounded-full" disabled={!canEdit || generate.isPending} onClick={() => generate.mutate()} data-testid="weekly-generate-button">
          {generate.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} {generate.isPending ? "Writing your week…" : "Write next week"}
        </button>
      </div>
      {isLoading ? <LoadingRows /> : !queue.length ? (
        <EmptyState title="Nothing to review" body="Generate a week of drafts. They're based on your Brand Voice and avoid repeating what you've already posted." />
      ) : (
        <ol className="space-y-4" data-testid="weekly-review-list">
          <AnimatePresence initial={false}>
            {queue.map((p) => {
              const chs = channels.filter((c) => p.channel_ids.includes(c.id));
              const when = draftWhen(p);
              return (
                <motion.li key={p.id} layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 40, transition: { duration: 0.2 } }}
                  className="grid gap-5 rounded-2xl border border-[#ececee] bg-[#ffffff] p-5 sm:grid-cols-[120px_1fr]" data-testid={`weekly-item-${p.id}`}>
                  <div className="text-xs text-[#71717a]">
                    <div className="font-mono text-[13px] text-[#18181b]">{when ? new Date(when).toLocaleDateString(undefined, { weekday: "long" }) : "This week"}</div>
                    {when ? <div className="font-mono">{new Date(when).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}</div> : null}
                    {p.angle && <div className="mt-2 text-[11px] text-[#1b1b1a]">{p.angle}</div>}
                    <div className="mt-2 text-[11px]">{chs.map((c) => c.display_name).join(", ") || "No channel"}</div>
                  </div>
                  <div>
                    <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-[#18181b]">{p.caption}</p>
                    {canEdit && (
                      <div className="mt-4 flex gap-2 border-t border-[#f4f4f5] pt-3">
                        <button className="btn-primary rounded-full" onClick={() => keep(p)} data-testid={`weekly-keep-${p.id}`}><Check className="h-3.5 w-3.5" /> Keep</button>
                        <button className="btn-secondary rounded-full" onClick={() => nav(`/studio?post=${p.id}`)} data-testid={`weekly-edit-${p.id}`}><PenLine className="h-3.5 w-3.5" /> Edit</button>
                        <button className="btn-ghost ml-auto" onClick={() => skip(p)} data-testid={`weekly-skip-${p.id}`}><X className="h-3.5 w-3.5" /> Skip</button>
                      </div>
                    )}
                  </div>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ol>
      )}
    </div>
  );
}
