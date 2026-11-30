import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Reorder, useDragControls } from "framer-motion";
import { AlertTriangle, CalendarClock, Copy, GripVertical, PenSquare, RotateCw, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { fmtDateTime, fromLocalInput, toLocalInput, tz } from "@/lib/constants";
import { useChannels, usePosts, useRefresh, refreshPosts } from "@/lib/queries";
import { EmptyState, LoadingRows, PageHeader, PlatformGlyph, SampleBadge, StatusPill } from "@/components/common";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DateTimePicker } from "@/components/common/DateTimePicker";
import { useWorkspace } from "@/context/WorkspaceContext";

function Reschedule({ post, onDone }) {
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

function Row({ post, channels, canEdit, onDone, slot }) {
  const nav = useNavigate();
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
          <button className="btn-ghost" onClick={() => nav(`/studio?post=${post.id}`)} data-testid={`queue-edit-${post.id}`}><PenSquare className="h-3.5 w-3.5" /></button>
          <Reschedule post={post} onDone={onDone} />
          <button className="btn-ghost" onClick={() => act("duplicate", "Duplicated as draft")} data-testid={`queue-duplicate-${post.id}`}><Copy className="h-3.5 w-3.5" /></button>
          <button className="btn-ghost" onClick={() => act("unschedule", "Moved to drafts")} data-testid={`queue-unschedule-${post.id}`}><Undo2 className="h-3.5 w-3.5" /></button>
        </div>
      )}
    </Reorder.Item>
  );
}

export default function Queue() {
  const { canEdit } = useWorkspace();
  const refresh = useRefresh();
  const { data: channels = [] } = useChannels();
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
    <div className="mx-auto max-w-5xl px-5 py-8 sm:px-8" data-testid="queue-page">
      <PageHeader eyebrow="Publishing" title="Queue" description={`Upcoming publications in order. Drag to reorder — posts swap into the existing time slots. Times shown in ${tz}.`} />
      {pending.length > 0 && (
        <Link to="/approvals" className="mb-6 flex items-center justify-between rounded-xl border border-[#e4e4e7] bg-[#f4f4f5] px-4 py-3 text-sm text-[#8A4A24]" data-testid="queue-pending-banner">
          <span>{pending.length} post{pending.length === 1 ? "" : "s"} waiting for approval</span>
          <span className="text-xs underline-offset-2 hover:underline">Review</span>
        </Link>
      )}
      {failed.length > 0 && (
        <section className="mb-8" data-testid="queue-failed-section">
          <div className="eyebrow mb-2 text-[#18181b]">Needs attention</div>
          <div className="overflow-hidden rounded-xl border border-[#e4e4e7]">
            {failed.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center gap-3 border-b border-[#F8E1DC] bg-[#f4f4f5]/40 px-4 py-3 last:border-0" data-testid={`queue-failed-${p.id}`}>
                <AlertTriangle className="h-4 w-4 text-[#18181b]" />
                <div className="min-w-0 flex-1"><p className="truncate text-[13px]">{p.caption}</p><p className="truncate text-[11px] text-[#3f3f46]">{p.deliveries?.find((d) => d.error)?.error}</p></div>
                <StatusPill status="failed" />
                {canEdit && <><button className="btn-secondary" onClick={() => retry(p)} data-testid={`queue-retry-${p.id}`}><RotateCw className="h-3.5 w-3.5" /> Retry</button><Reschedule post={p} onDone={done} /></>}
              </div>
            ))}
          </div>
        </section>
      )}
      <div className="eyebrow mb-2">Up next · {order.length}</div>
      {isLoading ? <LoadingRows /> : !order.length ? <EmptyState title="The queue is empty" body="Schedule posts from the Publishing Studio or drag drafts onto the calendar." /> : (
        <Reorder.Group axis="y" values={order} onReorder={setOrder} onPointerUp={commit} className="overflow-hidden rounded-xl border border-[#ececee]" data-testid="queue-list">
          {order.map((p, i) => <Row key={p.id} post={p} channels={channels} canEdit={canEdit} onDone={done} slot={slots[i]} />)}
        </Reorder.Group>
      )}
      <p className="mt-3 text-[11px] text-[#a1a1aa]">Scheduled posts are published by a background job with up to 3 retries. Each channel is delivered at most once.</p>
      <p className="mt-1 text-[11px] text-[#a1a1aa]">{fmtDateTime(new Date().toISOString())} · now</p>
    </div>
  );
}
