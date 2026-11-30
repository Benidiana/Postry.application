import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { Check, Loader2, PenLine, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { fmtDateTime } from "@/lib/constants";
import { refreshPosts, useChannels, usePosts, useRefresh } from "@/lib/queries";
import { EmptyState, LoadingRows, PageHeader, PlatformGlyph, SampleBadge, StatusPill } from "@/components/common";
import { useWorkspace } from "@/context/WorkspaceContext";

export default function Approvals() {
  const nav = useNavigate();
  const refresh = useRefresh();
  const { isOwner, canEdit, me } = useWorkspace();
  const { data: channels = [] } = useChannels();
  const { data: posts, isLoading } = usePosts("status=pending_approval");
  const [comment, setComment] = useState({});
  const done = () => refreshPosts(refresh);

  const approve = useMutation({
    mutationFn: (id) => api.post(`/posts/${id}/approve`).then((r) => r.data),
    onSuccess: (p) => { toast.success(p.status === "scheduled" ? "Approved and scheduled" : "Approved"); done(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const changes = useMutation({
    mutationFn: ({ id, text }) => api.post(`/posts/${id}/request-changes`, { comment: text }).then((r) => r.data),
    onSuccess: () => { toast.success("Sent back for changes"); setComment({}); done(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const withdraw = async (id) => {
    try { await api.post(`/posts/${id}/unschedule`); toast.success("Withdrawn"); done(); }
    catch (e) { toast.error(errorMessage(e)); }
  };

  const queue = [...(posts || [])].sort((a, b) => (a.approval?.requested_at || "").localeCompare(b.approval?.requested_at || ""));

  return (
    <div className="mx-auto max-w-4xl px-5 py-8 sm:px-8" data-testid="approvals-page">
      <PageHeader eyebrow="Publishing" title="Approvals" description="Editors submit posts here. An owner approves them onto the queue, or sends them back with a note. Owners still publish directly." />
      {!me?.approvals_required && (
        <div className="mb-6 rounded-2xl border border-[#e6e4df] bg-white/80 px-4 py-3 text-sm text-[#57534E]" data-testid="approvals-off-note">
          Approvals are off, so scheduled posts go live without a review. {isOwner ? <Link to="/settings" className="text-[#2f3d6b] underline-offset-2 hover:underline">Turn them on in Settings</Link> : "An owner can turn them on in Settings."}
        </div>
      )}
      {isLoading ? <LoadingRows /> : !queue.length ? (
        <EmptyState title="Nothing waiting" body={me?.approvals_required ? "When an editor schedules or publishes, the post lands here first." : "Turn approvals on, then ask an editor to submit a post."} />
      ) : (
        <ol className="space-y-4" data-testid="approvals-list">
          {queue.map((p) => {
            const chs = p.channel_ids.map((id) => channels.find((c) => c.id === id)).filter(Boolean);
            const mine = p.approval?.requested_by === me?.user_id;
            return (
              <li key={p.id} className="rounded-2xl border border-[#e6e4df] bg-[#ffffff] p-5" data-testid={`approval-item-${p.id}`}>
                <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-[#78716C]">
                  <StatusPill status="pending_approval" />
                  <SampleBadge show={p.is_sample} />
                  <span>{p.approval?.intent === "publish" ? "Publish now" : `Schedule ${fmtDateTime(p.scheduled_at)}`}</span>
                  <span className="ml-auto">{p.approval?.requested_by_name || "Someone"} · {fmtDateTime(p.approval?.requested_at)}</span>
                </div>
                <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-[#292524]">{p.caption || "Untitled"}</p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {chs.map((c) => <span key={c.id} className="chip py-0.5"><PlatformGlyph platform={c.platform} size={14} />{c.display_name}</span>)}
                </div>
                <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-[#f1efe9] pt-3">
                  {isOwner && (
                    <>
                      <button className="btn-primary rounded-full" disabled={approve.isPending} onClick={() => approve.mutate(p.id)} data-testid={`approval-approve-${p.id}`}>
                        {approve.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Approve
                      </button>
                      <input value={comment[p.id] || ""} onChange={(e) => setComment((c) => ({ ...c, [p.id]: e.target.value }))} placeholder="What should change?" className="field min-w-[200px] flex-1 py-1.5 text-xs" data-testid={`approval-comment-${p.id}`} />
                      <button className="btn-secondary rounded-full" disabled={changes.isPending || !(comment[p.id] || "").trim()} onClick={() => changes.mutate({ id: p.id, text: comment[p.id] })} data-testid={`approval-changes-${p.id}`}>Request changes</button>
                    </>
                  )}
                  {canEdit && mine && !isOwner && (
                    <button className="btn-ghost" onClick={() => withdraw(p.id)} data-testid={`approval-withdraw-${p.id}`}><Undo2 className="h-3.5 w-3.5" /> Withdraw</button>
                  )}
                  <button className="btn-ghost ml-auto" onClick={() => nav(`/studio?post=${p.id}`)} data-testid={`approval-open-${p.id}`}><PenLine className="h-3.5 w-3.5" /> Open</button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
