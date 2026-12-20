import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, Bold, CalendarClock, Copy, Hash, ImagePlus, Italic, Loader2, Save, Send, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage, validationErrors } from "@/lib/api";
import { fmtDateTime, fromLocalInput, LIMITS, PLATFORM_META, toLocalInput, tz } from "@/lib/constants";
import { applyToSelection, FORMATTERS } from "@/lib/format";
import { useChannels, useMedia, usePlatforms, useRefresh, refreshPosts } from "@/lib/queries";
import { MediaThumb, PlatformGlyph, SampleBadge, StatusPill } from "@/components/common";
import { DateTimePicker } from "@/components/common/DateTimePicker";
import { CharGauge, PostPreview } from "@/components/common/PostPreview";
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

const blank = { caption: "", platform_captions: {}, channel_ids: [], media_ids: [], scheduled_at: null, status: "draft", youtube_privacy: "public" };
const YOUTUBE_TEXT_NOTE = "YouTube text & photo posts can't be auto-published via YouTube's API yet — copy to YouTube Studio, or attach a video/Short to publish directly";

export default function Studio() {
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const refresh = useRefresh();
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
  const ref = useRef(null);

  useEffect(() => {
    if (existing) { setPost(existing); if (existing.scheduled_at) setWhen(toLocalInput(existing.scheduled_at)); }
    else if (!postId) setPost({ ...blank, media_ids: params.get("media") ? [params.get("media")] : [] });
  }, [existing, postId]); // eslint-disable-line react-hooks/exhaustive-deps

  const locked = ["published", "publishing"].includes(post.status) || !canEdit;
  const selectedChannels = channels.filter((c) => post.channel_ids.includes(c.id));
  const selPlatforms = [...new Set(selectedChannels.map((c) => c.platform))];
  const attached = media.filter((m) => post.media_ids.includes(m.id));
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
    return out;
  })();

  const body = () => ({ caption: post.caption, platform_captions: post.platform_captions, channel_ids: post.channel_ids, media_ids: post.media_ids, youtube_privacy: post.youtube_privacy || "public" });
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
    onSuccess: (p) => after(p, p.status === "pending_approval" ? "Sent for approval" : p.status === "published" ? "Published" : "Publishing finished with errors — see details"), onError: onFail,
  });
  const unscheduleM = useMutation({ mutationFn: () => api.post(`/posts/${post.id}/unschedule`).then((r) => r.data), onSuccess: (p) => after(p, "Moved back to drafts"), onError: onFail });
  const deleteM = useMutation({ mutationFn: () => api.delete(`/posts/${post.id}`), onSuccess: () => { refreshPosts(refresh); toast.success("Post archived"); nav("/queue"); }, onError: onFail });
  const tagsM = useMutation({ mutationFn: () => api.post("/ai/hashtags", { text: activeText, platform: previewPlatform }).then((r) => r.data.hashtags), onSuccess: setTags, onError: (e) => toast.error(errorMessage(e)) });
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
          {post.id && <button className="btn-ghost ml-auto" onClick={() => { setParams({}); setPost(blank); }} data-testid="studio-new-button">New post</button>}
        </div>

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
          <textarea ref={ref} value={activeText} onChange={(e) => setText(e.target.value)} disabled={locked} rows={9} data-testid="studio-caption-input"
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
            <button className="btn-ghost" onClick={() => setPicker(true)} disabled={locked} data-testid="studio-add-media-button"><ImagePlus className="h-3.5 w-3.5" /> Media</button>
            <button className="btn-ghost text-[#4c3f91]" onClick={() => tagsM.mutate()} disabled={locked || !activeText.trim() || tagsM.isPending} data-testid="studio-hashtags-button">
              {tagsM.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Hash className="h-3.5 w-3.5" />} Hashtags</button>
            <button className="btn-ghost text-[#4c3f91]" onClick={() => nav("/writer")} data-testid="studio-open-writer">AI Writer</button>
            {tab !== "all" && post.platform_captions[tab] !== undefined && (
              <button className="btn-ghost" onClick={() => setPost((p) => { const pc = { ...p.platform_captions }; delete pc[tab]; return { ...p, platform_captions: pc }; })} data-testid="studio-reset-platform-caption">Use shared</button>
            )}
            <span className="ml-auto"><CharGauge count={activeText.length} platform={previewPlatform} /></span>
          </div>
          {attached.length > 0 && (
            <div className="flex gap-2 border-t border-[#f4f4f5] p-3">
              {attached.map((m) => (
                <div key={m.id} className="group relative h-20 w-20 overflow-hidden rounded-lg">
                  <MediaThumb media={m} className="h-full w-full" />
                  {!locked && <button onClick={() => setPost((p) => ({ ...p, media_ids: p.media_ids.filter((x) => x !== m.id) }))} className="absolute right-1 top-1 rounded-full bg-black/60 p-0.5 text-white opacity-0 group-hover:opacity-100" data-testid={`studio-remove-media-${m.id}`}><X className="h-3 w-3" /></button>}
                </div>
              ))}
            </div>
          )}
        </section>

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
                <span className="truncate text-[#71717a]">{d.error || (d.note && d.note.startsWith("http") ? <a className="underline" href={d.note} target="_blank" rel="noreferrer">{d.note}</a> : d.note) || ""}</span><span className="ml-auto font-mono text-[10px] text-[#a1a1aa]">{d.attempts} attempt{d.attempts === 1 ? "" : "s"}</span>
              </div>); })}
          </section>
        )}

        {post.status === "pending_approval" && (
          <p className="mt-6 rounded-lg border border-[#e4e4e7] bg-[#f4f4f5] px-4 py-3 text-sm text-[#8A4A24]" data-testid="studio-pending-note">
            Waiting for an owner to approve this {post.approval?.intent === "publish" ? "publish" : "schedule"}.
            {isOwner && <button className="ml-1 underline" onClick={() => nav("/approvals")}>Review it</button>}
          </p>
        )}
        {post.status === "draft" && post.approval?.status === "changes_requested" && (
          <p className="mt-6 rounded-lg border border-[#e4e4e7] bg-[#f4f4f5] px-4 py-3 text-sm text-[#8A4A24]" data-testid="studio-changes-note">
            {post.approval.decided_by_name || "An owner"} asked for changes: {post.approval.comment}
          </p>
        )}
        {!locked && (
          <section className="mt-8 flex flex-wrap items-end gap-3 border-t border-[#ececee] pt-6">
            <div><label className="eyebrow mb-1 block text-[10px]">Schedule for ({tz})</label>
              <DateTimePicker value={when} onChange={setWhen} testId="studio-schedule-input" /></div>
            <button className="btn-primary" disabled={busy || localErrors.length > 0} onClick={() => scheduleM.mutate()} data-testid="composer-schedule-button">
              {scheduleM.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CalendarClock className="h-3.5 w-3.5" />} {scheduleLabel}</button>
            <button className="btn-secondary" disabled={busy || localErrors.length > 0} onClick={() => publishM.mutate()} data-testid="studio-publish-now-button">
              {publishM.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} {publishLabel}</button>
            <button className="btn-ghost" disabled={busy} onClick={() => saveM.mutate()} data-testid="studio-save-draft-button"><Save className="h-3.5 w-3.5" /> Save draft</button>
            {["scheduled", "failed", "pending_approval"].includes(post.status) && <button className="btn-ghost" onClick={() => unscheduleM.mutate()} data-testid="studio-unschedule-button">{post.status === "pending_approval" ? "Withdraw" : "Move to drafts"}</button>}
            {post.id && <button className="btn-ghost ml-auto text-[#18181b]" onClick={() => deleteM.mutate()} data-testid="studio-delete-button"><Trash2 className="h-3.5 w-3.5" /> Archive</button>}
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
