import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion, Reorder, useDragControls } from "framer-motion";
import { AlertCircle, AlertTriangle, Bold, CalendarClock, Check, Copy, GripVertical, Hash, ImagePlus, Italic, Layers, LayoutList, ClipboardCheck, Loader2, Maximize2, Minimize2, PenSquare, Quote, RotateCcw, RotateCw, Save, Send, Sparkles, Trash2, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage, streamAI, validationErrors } from "@/lib/api";
import { fmtDateTime, fromLocalInput, LIMITS, PLATFORM_META, toLocalInput, tz } from "@/lib/constants";
import { applyToSelection, FORMATTERS } from "@/lib/format";
import { useChannels, useMedia, usePlatforms, usePosts, useRefresh, refreshPosts } from "@/lib/queries";
import { EmptyState, LoadingRows, MediaThumb, PlatformGlyph, SampleBadge, StatusPill } from "@/components/common";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DateTimePicker } from "@/components/common/DateTimePicker";
import { CharGauge, PostPreview } from "@/components/common/PostPreview";
import StudioMedia from "@/components/studio/StudioMedia";
import TikTokPostingSettings, { TikTokConsent, tiktokPublishErrors } from "@/components/studio/TikTokPostingSettings";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAssistantContext, useWorkspace } from "@/context/WorkspaceContext";
import { cn } from "@/lib/utils";

function MediaPicker({ open, setOpen, selected, onPick }) {
  const { data: media = [] } = useMedia();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-3xl border-[#ececee] bg-[#ffffff]" data-testid="studio-media-picker">
        <DialogHeader><DialogTitle className="text-lg font-semibold tracking-tight font-normal">Add from library</DialogTitle></DialogHeader>
        {!media.length ? <p className="text-sm text-[#71717a]">Your library is empty. Upload files in Content Library.</p> : (
          <div className="grid max-h-[60vh] grid-cols-3 gap-3 overflow-y-auto sm:grid-cols-4">
            {media.map((m) => (
              <button key={m.id} onClick={() => onPick(m.id)} className={cn("relative overflow-hidden rounded-lg border-2", selected.includes(m.id) ? "border-[#71717a]" : "border-transparent")} data-testid={`studio-pick-media-${m.id}`}>
                <MediaThumb media={m} className="aspect-square w-full" />
              </button>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

const blank = {
  caption: "", platform_captions: {}, channel_ids: [], media_ids: [], scheduled_at: null, status: "draft", youtube_privacy: "public",
  tiktok_post_mode: "", tiktok_privacy: "", tiktok_allow_comment: false, tiktok_allow_duet: false, tiktok_allow_stitch: false,
  tiktok_disclose_commercial: false, tiktok_brand_organic: false, tiktok_brand_content: false,
};
// Improve lives here, inside Publishing Studio — there is no standalone
// AI Writer page. Same refine actions the old page offered, applied to the
// caption being written, in place.
const IMPROVE_ACTIONS = [["polish", "Polish", Check], ["rewrite", "Rewrite", RotateCcw], ["shorten", "Shorten", Minimize2], ["expand", "Expand", Maximize2], ["hook", "Stronger hook", Quote]];
const YOUTUBE_TEXT_NOTE = "YouTube text & photo posts can't be auto-published via YouTube's API yet — copy to YouTube Studio, or attach a video/Short to publish directly";


// The queue lives here, inside Publishing Studio — no standalone Queue page.
// Same posts/endpoints as the old page: scheduled/publishing in order
// (drag to reorder, time slots kept), failed needing attention, pending
// approvals banner. Edit loads the post into the Studio above.
function QueueReschedule({ post, onDone }) {
  const [v, setV] = useState(toLocalInput(post.scheduled_at));
  const [open, setOpen] = useState(false);
  const save = async () => {
    try {
      if (post.status === "scheduled") await api.patch(`/posts/${post.id}`, { scheduled_at: fromLocalInput(v) });
      else await api.post(`/posts/${post.id}/schedule`, { scheduled_at: fromLocalInput(v), timezone: tz });
      toast.success("Rescheduled"); setOpen(false); onDone();
    } catch (e) { toast.error(errorMessage(e)); }
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className="btn-ghost" data-testid={`queue-reschedule-${post.id}`}><CalendarClock className="h-3.5 w-3.5" /> {post.status === "failed" ? "Retry at…" : "Reschedule"}</PopoverTrigger>
      <PopoverContent align="end" className="w-auto border-[#ececee] bg-[#ffffff] p-2">
        <DateTimePicker inline value={v} onChange={setV} testId={`queue-reschedule-input-${post.id}`} />
        <button className="btn-primary w-full justify-center" onClick={save} data-testid={`queue-reschedule-save-${post.id}`}>Save</button>
      </PopoverContent>
    </Popover>
  );
}
function QueueRow({ post, channels, canEdit, onDone, onEdit, slot }) {
  const controls = useDragControls();
  const chs = post.channel_ids.map((id) => channels.find((c) => c.id === id)).filter(Boolean);
  const act = async (path, msg) => { try { await api.post(`/posts/${post.id}/${path}`); toast.success(msg); onDone(); } catch (e) { toast.error(errorMessage(e)); } };
  return (
    <Reorder.Item value={post} dragListener={false} dragControls={controls} className="flex items-center gap-4 border-b border-[#ececee] bg-[#ffffff] px-4 py-3.5" data-testid={`queue-item-${post.id}`}
      whileDrag={{ scale: 1.01, boxShadow: "0 12px 30px rgba(28,25,23,.1)" }}>
      {canEdit && <button onPointerDown={(e) => controls.start(e)} className="cursor-grab touch-none text-[#a1a1aa] hover:text-[#71717a] active:cursor-grabbing" data-testid={`queue-drag-${post.id}`}><GripVertical className="h-4 w-4" /></button>}
      <div className="w-28 shrink-0">
        <div className="font-mono text-[13px] text-[#18181b]">{new Date(slot).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}</div>
        <div className="text-[11px] text-[#a1a1aa]">{new Date(slot).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}</div>
      </div>
      <div className="flex -space-x-1">{chs.map((c) => <PlatformGlyph key={c.id} platform={c.platform} size={22} className="ring-2 ring-white" />)}</div>
      <p className="min-w-0 flex-1 truncate text-[13px] text-[#18181b]">{post.caption}</p>
      <SampleBadge show={post.is_sample} />
      {canEdit && (
        <div className="hidden gap-1 md:flex">
          <button className="btn-ghost" onClick={() => onEdit(post.id)} data-testid={`queue-edit-${post.id}`}><PenSquare className="h-3.5 w-3.5" /></button>
          <QueueReschedule post={post} onDone={onDone} />
          <button className="btn-ghost" onClick={() => act("duplicate", "Duplicated as draft")} data-testid={`queue-duplicate-${post.id}`}><Copy className="h-3.5 w-3.5" /></button>
          <button className="btn-ghost" onClick={() => act("unschedule", "Moved to drafts")} data-testid={`queue-unschedule-${post.id}`}><Undo2 className="h-3.5 w-3.5" /></button>
        </div>
      )}
    </Reorder.Item>
  );
}
function StudioQueue({ channels, canEdit, onEdit, onReviewApprovals }) {
  const nav = useNavigate();
  const refresh = useRefresh();
  const { data: scheduled, isLoading } = usePosts("status=scheduled,publishing");
  const { data: failed = [] } = usePosts("status=failed");
  const { data: pending = [] } = usePosts("status=pending_approval");
  const [order, setOrder] = useState([]);
  useEffect(() => { if (scheduled) setOrder(scheduled); }, [scheduled]);
  const slots = (scheduled || []).map((p) => p.scheduled_at).sort();
  const done = () => refreshPosts(refresh);
  const commit = async () => {
    const ids = order.map((p) => p.id);
    if (ids.join() === (scheduled || []).map((p) => p.id).join()) return;
    try { await api.post("/queue/reorder", { ids }); toast.success("Queue reordered — time slots kept"); } catch (e) { toast.error(errorMessage(e)); }
    done();
  };
  const retry = async (p) => {
    try {
      await api.post(`/posts/${p.id}/schedule`, { scheduled_at: new Date(Date.now() + 120000).toISOString(), timezone: tz });
      toast.success("Retry scheduled in 2 minutes");
    } catch (e) { toast.error(errorMessage(e)); }
    done();
  };
  return (
    <section className="mb-8" data-testid="studio-queue-panel">
      <p className="mb-4 text-sm text-[#71717a]">Upcoming publications in order. Drag to reorder — posts swap into the existing time slots. Times shown in {tz}.</p>
      {pending.length > 0 && (
        <button onClick={onReviewApprovals} className="mb-6 flex w-full items-center justify-between rounded-xl border border-[#e4e4e7] bg-[#f4f4f5] px-4 py-3 text-left text-sm text-[#8A4A24]" data-testid="queue-pending-banner">
          <span>{pending.length} post{pending.length === 1 ? "" : "s"} waiting for approval</span>
          <span className="text-xs underline-offset-2 hover:underline">Review</span>
        </button>
      )}
      {failed.length > 0 && (
        <div className="mb-8" data-testid="queue-failed-section">
          <div className="eyebrow mb-2 text-[#18181b]">Needs attention</div>
          <div className="overflow-hidden rounded-xl border border-[#e4e4e7]">
            {failed.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center gap-3 border-b border-[#F8E1DC] bg-[#f4f4f5]/40 px-4 py-3 last:border-0" data-testid={`queue-failed-${p.id}`}>
                <AlertTriangle className="h-4 w-4 text-[#18181b]" />
                <div className="min-w-0 flex-1"><p className="truncate text-[13px]">{p.caption}</p><p className="truncate text-[11px] text-[#3f3f46]">{p.deliveries?.find((d) => d.error)?.error}</p></div>
                <StatusPill status="failed" />
                {canEdit && <><button className="btn-secondary" onClick={() => retry(p)} data-testid={`queue-retry-${p.id}`}><RotateCw className="h-3.5 w-3.5" /> Retry</button><QueueReschedule post={p} onDone={done} /></>}
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="eyebrow mb-2">Up next · {order.length}</div>
      {isLoading ? <LoadingRows /> : !order.length ? <EmptyState title="The queue is empty" body="Schedule a post above, or drag drafts onto the calendar." /> : (
        <Reorder.Group axis="y" values={order} onReorder={setOrder} onPointerUp={commit} className="overflow-hidden rounded-xl border border-[#ececee]" data-testid="queue-list">
          {order.map((p, i) => <QueueRow key={p.id} post={p} channels={channels} canEdit={canEdit} onDone={done} onEdit={onEdit} slot={slots[i]} />)}
        </Reorder.Group>
      )}
      <p className="mt-3 text-[11px] text-[#a1a1aa]">Scheduled posts are published by a background job with up to 3 retries. Each channel is delivered at most once.</p>
    </section>
  );
}

// Approvals lives here, inside Publishing Studio — no standalone page.
// One tick toggle (owner): on = editors submit posts for approval before
// they schedule/publish; off = posts go out directly. Pending posts are
// reviewed in this same panel: approve, request changes, withdraw, open.
function StudioApprovals({ channels, canEdit, isOwner, me, onEdit }) {
  const refresh = useRefresh();
  const { data: posts, isLoading } = usePosts("status=pending_approval");
  const [comment, setComment] = useState({});
  const done = () => refreshPosts(refresh);
  const toggle = useMutation({
    mutationFn: (on) => api.patch("/workspace", { approvals_required: on }).then((r) => r.data),
    onSuccess: (_, on) => { toast.success(on ? "Editors now submit posts for approval" : "Approvals turned off"); refresh("me", "overview", "workspace"); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const approve = useMutation({
    mutationFn: (id) => api.post(`/posts/${id}/approve`).then((r) => r.data),
    onSuccess: (post) => { toast.success(post.status === "scheduled" ? "Approved and scheduled" : "Approved"); done(); },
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
  const on = !!me?.approvals_required;
  return (
    <section className="mb-8" data-testid="studio-approvals-panel">
      <label className="mb-4 flex cursor-pointer items-center gap-3 rounded-xl border border-[#ececee] bg-white px-4 py-3" data-testid="studio-approvals-toggle-row">
        <input type="checkbox" checked={on} disabled={!isOwner || toggle.isPending}
          onChange={(e) => toggle.mutate(e.target.checked)} data-testid="studio-approvals-toggle"
          className="h-4 w-4 accent-[#6e56cf]" />
        <span className="text-sm text-[#18181b]"><span className="font-medium">Require approval</span> — {on ? "editors submit posts for an owner to approve before they go live. Owners still publish directly." : "off: posts publish as soon as they're scheduled."}</span>
        {!isOwner && <span className="ml-auto text-xs text-[#71717a]">Owner only</span>}
      </label>
      {isLoading ? <LoadingRows /> : !queue.length ? (
        <EmptyState title="Nothing waiting" body={on ? "When an editor schedules or publishes, the post lands here first." : "Tick Require approval, then ask an editor to submit a post."} />
      ) : (
        <ol className="space-y-4" data-testid="approvals-list">
          {queue.map((post) => {
            const chs = post.channel_ids.map((id) => channels.find((c) => c.id === id)).filter(Boolean);
            const mine = post.approval?.requested_by === me?.user_id;
            return (
              <li key={post.id} className="rounded-2xl border border-[#ececee] bg-[#ffffff] p-5" data-testid={`approval-item-${post.id}`}>
                <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-[#71717a]">
                  <StatusPill status="pending_approval" />
                  <SampleBadge show={post.is_sample} />
                  <span>{post.approval?.intent === "publish" ? "Publish now" : `Schedule ${fmtDateTime(post.scheduled_at)}`}</span>
                  <span className="ml-auto">{post.approval?.requested_by_name || "Someone"} · {fmtDateTime(post.approval?.requested_at)}</span>
                </div>
                <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-[#18181b]">{post.caption || "Untitled"}</p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {chs.map((c) => <span key={c.id} className="chip py-0.5"><PlatformGlyph platform={c.platform} size={14} />{c.display_name}</span>)}
                </div>
                <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-[#f4f4f5] pt-3">
                  {isOwner && (
                    <>
                      <button className="btn-primary" disabled={approve.isPending} onClick={() => approve.mutate(post.id)} data-testid={`approval-approve-${post.id}`}>
                        {approve.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Approve
                      </button>
                      <input value={comment[post.id] || ""} onChange={(e) => setComment((c) => ({ ...c, [post.id]: e.target.value }))} placeholder="What should change?" className="field min-w-[200px] flex-1 py-1.5 text-xs" data-testid={`approval-comment-${post.id}`} />
                      <button className="btn-secondary" disabled={changes.isPending || !(comment[post.id] || "").trim()} onClick={() => changes.mutate({ id: post.id, text: comment[post.id] })} data-testid={`approval-changes-${post.id}`}>Request changes</button>
                    </>
                  )}
                  {canEdit && mine && !isOwner && (
                    <button className="btn-ghost" onClick={() => withdraw(post.id)} data-testid={`approval-withdraw-${post.id}`}><Undo2 className="h-3.5 w-3.5" /> Withdraw</button>
                  )}
                  <button className="btn-ghost ml-auto" onClick={() => onEdit(post.id)} data-testid={`approval-open-${post.id}`}><PenSquare className="h-3.5 w-3.5" /> Open</button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

export default function Studio() {
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const refresh = useRefresh();
  const qc = useQueryClient();
  const { canEdit, isOwner, me } = useWorkspace();
  const needsReview = !!me?.approvals_required && !isOwner;
  const postId = params.get("post");
  const { data: channels = [] } = useChannels();
  const { data: platforms = [] } = usePlatforms();
  const { data: media = [] } = useMedia();
  const { data: existing, isLoading } = useQuery({ queryKey: ["post", postId], queryFn: () => api.get(`/posts/${postId}`).then((r) => r.data), enabled: !!postId });
  const [post, setPost] = useState(blank);
  const [tab, setTab] = useState("all");
  const [when, setWhen] = useState(toLocalInput(params.get("date")));
  const [errors, setErrors] = useState([]);
  const [picker, setPicker] = useState(false);
  const [tags, setTags] = useState(null);
  const [improveOpen, setImproveOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(params.get("queue") === "1");
  const [approvalsOpen, setApprovalsOpen] = useState(params.get("approvals") === "1");
  const [improving, setImproving] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [variants, setVariants] = useState(null);
  const [textHistory, setTextHistory] = useState([]);
  const [tiktokStatus, setTiktokStatus] = useState(null);
  const ref = useRef(null);

  useEffect(() => {
    if (existing) { setPost(existing); if (existing.scheduled_at) setWhen(toLocalInput(existing.scheduled_at)); }
    else if (!postId) setPost({ ...blank, media_ids: params.get("media") ? [params.get("media")] : [] });
  }, [existing, postId]); // eslint-disable-line react-hooks/exhaustive-deps

  const locked = ["published", "publishing"].includes(post.status) || !canEdit;
  const selectedChannels = channels.filter((c) => post.channel_ids.includes(c.id));
  const selPlatforms = [...new Set(selectedChannels.map((c) => c.platform))];
  const attached = post.media_ids.map((id) => media.find((m) => m.id === id)).filter(Boolean);
  const tiktokChannel = selectedChannels.find((c) => c.platform === "tiktok" && !c.is_sample && c.status === "connected");
  const { data: creator, isLoading: creatorLoading, error: creatorQueryError } = useQuery({
    queryKey: ["tiktok-creator", tiktokChannel?.id],
    queryFn: () => api.get(`/channels/${tiktokChannel.id}/tiktok/creator-info`).then((r) => r.data),
    enabled: !!tiktokChannel,
    retry: false,
  });
  const creatorError = creatorQueryError ? errorMessage(creatorQueryError, "Could not load TikTok creator info.") : "";
  const activeText = tab === "all" ? post.caption : post.platform_captions[tab] ?? post.caption;
  const previewPlatform = tab === "all" ? selPlatforms[0] || "linkedin" : tab;
  const setText = (t) => setPost((p) => (tab === "all" ? { ...p, caption: t } : { ...p, platform_captions: { ...p.platform_captions, [tab]: t } }));
  useAssistantContext("Publishing Studio", activeText, setText);

  const localErrors = (() => {
    const out = [];
    if (!post.channel_ids.length) out.push("Select at least one channel.");
    selPlatforms.forEach((p) => {
      const text = post.platform_captions[p] ?? post.caption;
      const meta = platforms.find((x) => x.key === p);
      if (text.length > LIMITS[p]) out.push(`${PLATFORM_META[p].name}: ${text.length}/${LIMITS[p]} characters.`);
      if (p === "youtube" && !attached.some((m) => m.kind === "video")) out.push(YOUTUBE_TEXT_NOTE);
      else {
        if (meta?.media_required && !attached.length) out.push(`${PLATFORM_META[p].name} needs an image or video.`);
        if (meta?.video_only && attached.length && !attached.some((m) => m.kind === "video")) out.push(`${PLATFORM_META[p].name} needs a video.`);
      }
    });
    if (!post.caption.trim() && !attached.length) out.push("Write a caption.");
    if (tiktokChannel) out.push(...tiktokPublishErrors({ post, attached, creator, loading: creatorLoading, error: creatorError }));
    return out;
  })();

  const body = () => ({
    caption: post.caption, platform_captions: post.platform_captions, channel_ids: post.channel_ids, media_ids: post.media_ids,
    youtube_privacy: post.youtube_privacy || "public",
    tiktok_post_mode: post.tiktok_post_mode || "", tiktok_privacy: post.tiktok_privacy || "",
    tiktok_allow_comment: !!post.tiktok_allow_comment, tiktok_allow_duet: !!post.tiktok_allow_duet, tiktok_allow_stitch: !!post.tiktok_allow_stitch,
    tiktok_disclose_commercial: !!post.tiktok_disclose_commercial, tiktok_brand_organic: !!post.tiktok_brand_organic, tiktok_brand_content: !!post.tiktok_brand_content,
  });
  const youtubeSelected = selPlatforms.includes("youtube");
  const youtubeNeedsVideo = youtubeSelected && !attached.some((m) => m.kind === "video");
  const copyYoutube = async () => {
    const text = post.platform_captions.youtube ?? post.caption;
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Copied. Paste it into YouTube Studio.");
    } catch {
      toast.error("Couldn’t copy");
    }
  };
  const persist = async () => {
    if (post.id) return (await api.patch(`/posts/${post.id}`, body())).data;
    const created = (await api.post("/posts", { ...body(), source: "studio" })).data;
    setParams({ post: created.id }, { replace: true });
    return created;
  };
  const onFail = (e) => { setErrors(validationErrors(e)); toast.error(errorMessage(e)); };
  const after = (p, msg) => { setPost(p); setErrors([]); refreshPosts(refresh); refresh("post"); toast.success(msg); };

  const saveM = useMutation({ mutationFn: persist, onSuccess: (p) => after(p, "Draft saved"), onError: onFail });
  const scheduleM = useMutation({
    mutationFn: async () => { const p = await persist(); return (await api.post(`/posts/${p.id}/schedule`, { scheduled_at: fromLocalInput(when), timezone: tz })).data; },
    onSuccess: (p) => after(p, p.status === "pending_approval" ? "Sent for approval" : `Scheduled for ${fmtDateTime(p.scheduled_at)}`), onError: onFail,
  });
  const publishM = useMutation({
    mutationFn: async () => { const p = await persist(); return (await api.post(`/posts/${p.id}/publish`)).data; },
    onSuccess: async (p) => {
      const delivery = (p.deliveries || []).find((d) => d.publish_id || d.tiktok_status);
      if (delivery) setTiktokStatus(delivery);
      after(p, p.status === "pending_approval" ? "Sent for approval" : p.status === "published" ? (delivery?.note || "Published") : "Publishing finished with errors — see details");
      if (p.id && delivery?.publish_id && !["PUBLISH_COMPLETE", "SEND_TO_USER_INBOX", "FAILED"].includes(delivery.tiktok_status)) {
        for (let i = 0; i < 12; i += 1) {
          await new Promise((r) => setTimeout(r, 2000));
          try {
            const next = (await api.get(`/posts/${p.id}/tiktok/status`)).data;
            const latest = (next.deliveries || []).find((d) => d.publish_id === delivery.publish_id) || next.deliveries?.[0];
            if (latest) setTiktokStatus(latest);
            setPost(next);
            if (["PUBLISH_COMPLETE", "SEND_TO_USER_INBOX", "FAILED"].includes(latest?.tiktok_status)) break;
          } catch {
            break;
          }
        }
      }
    },
    onError: onFail,
  });
  const unscheduleM = useMutation({ mutationFn: () => api.post(`/posts/${post.id}/unschedule`).then((r) => r.data), onSuccess: (p) => after(p, "Moved back to drafts"), onError: onFail });
  const deleteM = useMutation({ mutationFn: () => api.delete(`/posts/${post.id}`), onSuccess: () => { refreshPosts(refresh); toast.success("Post archived"); nav("/studio?queue=1"); }, onError: onFail });
  const tagsM = useMutation({ mutationFn: () => api.post("/ai/hashtags", { text: activeText, platform: previewPlatform }).then((r) => r.data.hashtags), onSuccess: setTags, onError: (e) => toast.error(errorMessage(e)) });
  const variantsM = useMutation({ mutationFn: () => api.post("/ai/variants", { text: activeText, brief: "", platform: previewPlatform, count: 3 }).then((r) => r.data.variants), onSuccess: setVariants, onError: (e) => toast.error(errorMessage(e)) });
  const improve = async (action) => {
    if (improving || !activeText.trim()) return;
    const prev = activeText;
    setTextHistory((h) => [...h.slice(-19), prev]);
    setImproving(true);
    try {
      const out = await streamAI("/ai/write/stream", { action, brief: "", text: prev, instruction, platform: previewPlatform, tone: "On-brand", format: "Single post", use_voice: true }, (full) => setText(full));
      setText(out.trim());
      if (action === "custom") setInstruction("");
      toast.success("Improved — Undo brings your original back");
    } catch (e) {
      toast.error(e.message);
      setText(prev);
    }
    setImproving(false);
  };
  const undoImprove = () => { if (!textHistory.length) return; setText(textHistory[textHistory.length - 1]); setTextHistory((h) => h.slice(0, -1)); };
  const busy = saveM.isPending || scheduleM.isPending || publishM.isPending;
  const scheduleLabel = needsReview && post.status !== "scheduled"
    ? (post.status === "pending_approval" ? "Update submission" : "Submit for approval")
    : (post.status === "scheduled" ? "Reschedule" : "Schedule");
  const publishLabel = needsReview ? "Submit to publish" : "Publish now";

  const toggleChannel = (id) => setPost((p) => ({ ...p, channel_ids: p.channel_ids.includes(id) ? p.channel_ids.filter((x) => x !== id) : [...p.channel_ids, id] }));
  const fmt = (k) => { const n = applyToSelection(ref.current, activeText, FORMATTERS[k]); n === null ? toast("Select text to format") : setText(n); };
  const allErrors = [...new Set([...localErrors, ...errors])].filter((e) => !(youtubeNeedsVideo && e === YOUTUBE_TEXT_NOTE));

  if (postId && isLoading) return <div className="p-8"><div className="h-64 animate-pulse rounded-xl bg-[#f4f4f5]" /></div>;
  return (
    <div className="grid h-full lg:grid-cols-[minmax(0,1fr)_400px]" data-testid="studio-page">
      <div className="overflow-y-auto px-5 py-8 sm:px-10">
        <div className="mb-6 flex flex-wrap items-center gap-3">
          <div><div className="eyebrow mb-1">Publishing</div><h1 className="page-title">{post.id ? "Edit post" : "New post"}</h1></div>
          {post.id && <><StatusPill status={post.status} testId="studio-status" /><SampleBadge show={post.is_sample} /></>}
          <button className="btn-ghost ml-auto" onClick={() => setQueueOpen((o) => !o)} aria-expanded={queueOpen} data-testid="studio-queue-toggle"><LayoutList className="h-3.5 w-3.5" /> Queue</button>
          <button className="btn-ghost" onClick={() => setApprovalsOpen((o) => !o)} aria-expanded={approvalsOpen} data-testid="studio-approvals-button"><ClipboardCheck className="h-3.5 w-3.5" /> Approvals</button>
          {post.id && <button className="btn-ghost" onClick={() => { setParams({}); setPost(blank); }} data-testid="studio-new-button">New post</button>}
        </div>

        {queueOpen && <StudioQueue channels={channels} canEdit={canEdit} onReviewApprovals={() => { setQueueOpen(false); setApprovalsOpen(true); }} onEdit={(id) => { setParams({ post: id }); setQueueOpen(false); }} />}
        {approvalsOpen && <StudioApprovals channels={channels} canEdit={canEdit} isOwner={isOwner} me={me} onEdit={(id) => { setParams({ post: id }); setApprovalsOpen(false); }} />}

        <section className="mb-6">
          <div className="eyebrow mb-2 text-[10px]">Publish to</div>
          {!channels.length ? <p className="text-sm text-[#71717a]">No channels yet. <button className="text-[#1b1b1a] underline" onClick={() => nav("/channels")}>Connect one</button>.</p> : (
            <div className="flex flex-wrap gap-2">
              {channels.map((c) => (
                <button key={c.id} disabled={locked} onClick={() => toggleChannel(c.id)} data-active={post.channel_ids.includes(c.id)} className="chip py-1.5" data-testid={`studio-channel-${c.id}`}>
                  <PlatformGlyph platform={c.platform} size={16} />{c.display_name}{c.status === "paused" && " (paused)"}
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="lumen-card overflow-hidden">
          <div className="flex items-center gap-1 overflow-x-auto border-b border-[#ececee] px-3 pt-2">
            {["all", ...selPlatforms].map((t) => (
              <button key={t} onClick={() => setTab(t)} className={cn("relative flex items-center gap-1.5 px-3 pb-2 pt-1 text-xs", tab === t ? "text-[#18181b]" : "text-[#a1a1aa]")} data-testid={`studio-tab-${t}`}>
                {t === "all" ? "Shared caption" : <><PlatformGlyph platform={t} size={13} />{PLATFORM_META[t].name}{post.platform_captions[t] !== undefined && <span className="h-1 w-1 rounded-full bg-[#71717a]" />}</>}
                {tab === t && <motion.span layoutId="studio-tab" className="absolute inset-x-2 bottom-0 h-[2px] bg-[#6e56cf]" />}
              </button>
            ))}
          </div>
          <textarea ref={ref} value={activeText} onChange={(e) => setText(e.target.value)} disabled={locked} readOnly={improving} rows={9} data-testid="studio-caption-input"
            placeholder={tab === "all" ? "Write once, then tailor per platform in the tabs above…" : `Custom caption for ${PLATFORM_META[tab].name}`}
            className="w-full resize-none bg-transparent px-5 py-4 font-serif text-[17px] leading-[1.65] outline-none placeholder:text-[#a1a1aa]" />
          {tags && (
            <div className="flex flex-wrap gap-1.5 px-5 pb-3" data-testid="studio-hashtag-list">
              {tags.map((t, i) => <button key={`${t}-${i}`} className="chip" onClick={() => setText(`${activeText.trimEnd()} ${t}`)}>{t}</button>)}
              <button className="btn-ghost" onClick={() => setTags(null)}><X className="h-3 w-3" /></button>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-1 border-t border-[#f4f4f5] px-3 py-2">
            <button className="btn-ghost h-8 w-8 justify-center" onClick={() => fmt("bold")} disabled={locked} data-testid="studio-format-bold"><Bold className="h-3.5 w-3.5" /></button>
            <button className="btn-ghost h-8 w-8 justify-center" onClick={() => fmt("italic")} disabled={locked} data-testid="studio-format-italic"><Italic className="h-3.5 w-3.5" /></button>
            <button className="btn-ghost" onClick={() => setPicker(true)} disabled={locked} data-testid="studio-media-library-button"><ImagePlus className="h-3.5 w-3.5" /> Media</button>
            <button className="btn-ghost text-[#4c3f91]" onClick={() => tagsM.mutate()} disabled={locked || !activeText.trim() || tagsM.isPending} data-testid="studio-hashtags-button">
              {tagsM.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Hash className="h-3.5 w-3.5" />} Hashtags</button>
            <button className="btn-ghost text-[#4c3f91]" onClick={() => setImproveOpen((o) => !o)} disabled={locked} data-testid="studio-improve-toggle" aria-expanded={improveOpen}>
              {improving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />} Improve</button>
            {tab !== "all" && post.platform_captions[tab] !== undefined && (
              <button className="btn-ghost" onClick={() => setPost((p) => { const pc = { ...p.platform_captions }; delete pc[tab]; return { ...p, platform_captions: pc }; })} data-testid="studio-reset-platform-caption">Use shared</button>
            )}
            <span className="ml-auto"><CharGauge count={activeText.length} platform={previewPlatform} /></span>
          </div>
          {improveOpen && (
            <div className="border-t border-[#f4f4f5] px-3 py-2.5" data-testid="studio-improve-panel">
              <div className="flex flex-wrap items-center gap-1">
                {IMPROVE_ACTIONS.map(([a, l, I]) => (
                  <button key={a} className="btn-ghost" disabled={locked || improving || !activeText.trim()} onClick={() => improve(a)} data-testid={`studio-improve-${a}`}><I className="h-3.5 w-3.5" />{l}</button>
                ))}
                <button className="btn-ghost" disabled={locked || improving || variantsM.isPending || !activeText.trim()} onClick={() => variantsM.mutate()} data-testid="studio-improve-variants">
                  {variantsM.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Layers className="h-3.5 w-3.5" />} Versions</button>
                <button className="btn-ghost ml-auto" disabled={improving || !textHistory.length} onClick={undoImprove} data-testid="studio-improve-undo"><RotateCcw className="h-3.5 w-3.5" /> Undo</button>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="Tell AI what to change… e.g. ‘end with a question’" className="field max-w-sm flex-1 py-1.5 text-xs" data-testid="studio-improve-instruction"
                  onKeyDown={(e) => e.key === "Enter" && instruction.trim() && activeText.trim() && improve("custom")} />
                <button className="btn-ghost" disabled={locked || improving || !instruction.trim() || !activeText.trim()} onClick={() => improve("custom")} data-testid="studio-improve-apply">Apply</button>
                {improving && <span className="text-xs text-[#71717a]" data-testid="studio-improving">Improving your text…</span>}
              </div>
              {variants && (
                <div className="mt-2 grid gap-2 md:grid-cols-3" data-testid="studio-improve-variants-list">
                  {variants.map((v, i) => (
                    <button key={i} onClick={() => { setTextHistory((h) => [...h.slice(-19), activeText]); setText(v.text); setVariants(null); }} className="rounded-lg border border-[#ececee] bg-white p-3 text-left transition-shadow hover:shadow-md" data-testid={`studio-improve-variant-${i}`}>
                      <span className="eyebrow text-[9px]">{v.angle}</span><p className="mt-1 line-clamp-5 text-xs text-[#3f3f46]">{v.text}</p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="border-t border-[#f4f4f5] p-3">
            <StudioMedia
              attached={attached}
              locked={locked}
              onOpenLibrary={() => setPicker(true)}
              onRemove={(id) => setPost((p) => ({ ...p, media_ids: p.media_ids.filter((x) => x !== id) }))}
              onAttach={(items, replaceId) => {
                qc.setQueryData(["media", ""], (old = []) => {
                  const ids = new Set(items.map((m) => m.id));
                  return [...items, ...old.filter((m) => !ids.has(m.id))];
                });
                refresh("media");
                const ids = items.map((m) => m.id);
                setPost((p) => {
                  const next = replaceId ? p.media_ids.map((id) => (id === replaceId ? ids[0] : id)) : [...p.media_ids, ...ids];
                  return { ...p, media_ids: [...new Set(next)].slice(0, 10) };
                });
              }}
            />
          </div>
        </section>

        {tiktokChannel && (
          <TikTokPostingSettings
            post={post}
            setPost={setPost}
            creator={creator}
            loading={creatorLoading}
            error={creatorError}
            locked={locked}
            attached={attached}
          />
        )}
        {selectedChannels.some((c) => c.platform === "tiktok" && c.is_sample) && !tiktokChannel && (
          <p className="mt-4 text-xs text-[#71717a]" data-testid="studio-tiktok-sample-note">Sample TikTok channels stay inside Postry. Connect a live TikTok account to use Direct Post and Drafts.</p>
        )}

        {youtubeSelected && !locked && (
          <section className="mt-4 space-y-3" data-testid="studio-youtube-options">
            <label className="block text-[12px] text-[#71717a]">YouTube visibility
              <select className="field mt-1 max-w-xs" value={post.youtube_privacy || "public"} onChange={(e) => setPost((p) => ({ ...p, youtube_privacy: e.target.value }))} data-testid="studio-youtube-privacy">
                <option value="public">Public</option>
                <option value="unlisted">Unlisted</option>
                <option value="private">Private</option>
              </select>
            </label>
            {youtubeNeedsVideo && (
              <div className="rounded-lg border border-[#e4e4e7] bg-[#f4f4f5]/70 p-3 text-xs leading-5 text-[#3f3f46]" data-testid="studio-youtube-text-note">
                <p>{YOUTUBE_TEXT_NOTE}</p>
                <button type="button" className="btn-ghost mt-2" onClick={copyYoutube} data-testid="studio-youtube-copy">
                  <Copy className="h-3.5 w-3.5" /> Copy for YouTube Studio
                </button>
              </div>
            )}
          </section>
        )}

        <AnimatePresence>
          {allErrors.length > 0 && !locked && (
            <motion.ul initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="mt-4 space-y-1 rounded-lg border border-[#e4e4e7] bg-[#f4f4f5]/70 p-3 text-xs text-[#8A4A24]" data-testid="studio-validation-errors">
              {allErrors.map((e) => <li key={e} className="flex items-center gap-2"><AlertCircle className="h-3.5 w-3.5 shrink-0" />{e}</li>)}
            </motion.ul>
          )}
        </AnimatePresence>

        {post.deliveries?.length > 0 && (
          <section className="mt-6" data-testid="studio-deliveries">
            <div className="eyebrow mb-2 text-[10px]">Delivery</div>
            {post.deliveries.map((d) => { const c = channels.find((x) => x.id === d.channel_id); return (
              <div key={d.channel_id} className="flex items-center gap-3 border-b border-[#f4f4f5] py-2 text-xs">
                {c && <PlatformGlyph platform={c.platform} size={16} />}<span className="font-medium">{c?.display_name || "Removed channel"}</span><StatusPill status={d.status === "pending" ? "scheduled" : d.status} />
                <span className="truncate text-[#71717a]">{d.error || (d.note && d.note.startsWith("http") ? <a className="underline" href={d.note} target="_blank" rel="noreferrer">{d.note}</a> : d.note) || ""}{d.publish_id ? ` · ${d.publish_id}` : ""}{d.tiktok_status ? ` · ${d.tiktok_status}` : ""}</span><span className="ml-auto font-mono text-[10px] text-[#a1a1aa]">{d.attempts} attempt{d.attempts === 1 ? "" : "s"}</span>
              </div>); })}
          </section>
        )}

        {post.status === "pending_approval" && (
          <p className="mt-6 rounded-lg border border-[#e4e4e7] bg-[#f4f4f5] px-4 py-3 text-sm text-[#8A4A24]" data-testid="studio-pending-note">
            Waiting for an owner to approve this {post.approval?.intent === "publish" ? "publish" : "schedule"}.
            {isOwner && <button className="ml-1 underline" onClick={() => setApprovalsOpen(true)}>Review it</button>}
          </p>
        )}
        {post.status === "draft" && post.approval?.status === "changes_requested" && (
          <p className="mt-6 rounded-lg border border-[#e4e4e7] bg-[#f4f4f5] px-4 py-3 text-sm text-[#8A4A24]" data-testid="studio-changes-note">
            {post.approval.decided_by_name || "An owner"} asked for changes: {post.approval.comment}
          </p>
        )}
        {(tiktokStatus || publishM.isPending) && tiktokChannel && (
          <section className="mt-4 rounded-lg border border-[#e4e4e7] bg-[#f4f4f5]/70 p-3 text-xs text-[#3f3f46]" data-testid="studio-tiktok-progress">
            {publishM.isPending ? "Uploading the video to TikTok…" : (tiktokStatus.note || tiktokStatus.tiktok_status || "TikTok status updated.")}
            {tiktokStatus?.publish_id && <div className="mt-1 font-mono text-[10px] text-[#71717a]">publish_id {tiktokStatus.publish_id}</div>}
            {tiktokStatus?.tiktok_status && <div className="mt-1">Status: {tiktokStatus.tiktok_status}{tiktokStatus.uploaded_bytes ? ` · ${tiktokStatus.uploaded_bytes} bytes received` : ""}</div>}
          </section>
        )}
        {!locked && (
          <section className="mt-8 space-y-3 border-t border-[#ececee] pt-6">
            <div className="flex flex-wrap items-end gap-3">
            <div><label className="eyebrow mb-1 block text-[10px]">Schedule for ({tz})</label>
              <DateTimePicker value={when} onChange={setWhen} testId="studio-schedule-input" /></div>
            <button className="btn-primary" disabled={busy || localErrors.length > 0} onClick={() => scheduleM.mutate()} data-testid="composer-schedule-button">
              {scheduleM.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CalendarClock className="h-3.5 w-3.5" />} {scheduleLabel}</button>
            <button className="btn-ghost" disabled={busy || (!post.caption?.trim() && !(post.media_ids || []).length)} onClick={() => saveM.mutate()} data-testid="studio-save-draft-button"><Save className="h-3.5 w-3.5" /> Save draft</button>
            {["scheduled", "failed", "pending_approval"].includes(post.status) && <button className="btn-ghost" onClick={() => unscheduleM.mutate()} data-testid="studio-unschedule-button">{post.status === "pending_approval" ? "Withdraw" : "Move to drafts"}</button>}
            {post.id && <button className="btn-ghost ml-auto text-[#18181b]" onClick={() => deleteM.mutate()} data-testid="studio-delete-button"><Trash2 className="h-3.5 w-3.5" /> Archive</button>}
            </div>
            {tiktokChannel && <TikTokConsent branded={!!post.tiktok_brand_content} />}
            <button className="btn-secondary" disabled={busy || localErrors.length > 0} onClick={() => publishM.mutate()} data-testid="studio-publish-now-button">
              {publishM.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} {publishLabel}</button>
          </section>
        )}
        {post.status === "published" && <p className="mt-6 text-sm text-[#1f6b45]" data-testid="studio-published-note">Published {fmtDateTime(post.published_at || post.scheduled_at)}. Published posts are read-only.</p>}
      </div>

      <aside className="hidden space-y-4 overflow-y-auto border-l border-[#ececee] bg-[#fafafa]/50 p-5 lg:block" data-testid="studio-preview-panel">
        <div className="eyebrow">Preview</div>
        {(selPlatforms.length ? selPlatforms : ["linkedin"]).map((p) => {
          const ch = selectedChannels.find((c) => c.platform === p);
          return <div key={p}><PostPreview platform={p} text={post.platform_captions[p] ?? post.caption} media={attached} author={{ name: ch?.display_name || "Your brand", handle: ch?.handle || "@yourbrand" }} /></div>;
        })}
      </aside>
      <MediaPicker open={picker} setOpen={setPicker} selected={post.media_ids}
        onPick={(id) => setPost((p) => ({ ...p, media_ids: p.media_ids.includes(id) ? p.media_ids.filter((x) => x !== id) : [...p.media_ids, id].slice(0, 10) }))} />
    </div>
  );
}
