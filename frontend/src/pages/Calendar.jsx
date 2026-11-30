import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { addDays, addMonths, endOfMonth, endOfWeek, format, isSameDay, isSameMonth, isToday, startOfDay, startOfMonth, startOfWeek } from "date-fns";
import { ChevronLeft, ChevronRight, FileText, Plus } from "lucide-react";
import { motion } from "framer-motion";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { fmtDateTime, tz } from "@/lib/constants";
import { useChannels, usePosts, useRefresh, refreshPosts } from "@/lib/queries";
import { PlatformGlyph, SampleBadge, StatusPill } from "@/components/common";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { useWorkspace } from "@/context/WorkspaceContext";
import { cn } from "@/lib/utils";

const HOURS = Array.from({ length: 18 }, (_, i) => i + 6);
const DOT = { draft: "#a1a1aa", pending_approval: "#71717a", scheduled: "#6e56cf", publishing: "#71717a", published: "#1f6b45", failed: "#18181b" };

function PostPill({ post, channels, compact, canDrag }) {
  const nav = useNavigate();
  const chs = post.channel_ids.map((id) => channels.find((c) => c.id === id)).filter(Boolean);
  const draggable = canDrag && ["scheduled", "draft", "failed", "pending_approval"].includes(post.status);
  return (
    <HoverCard openDelay={250} closeDelay={50}>
      <HoverCardTrigger asChild>
        <button draggable={draggable} onDragStart={(e) => e.dataTransfer.setData("text/post", post.id)} onClick={() => nav(`/studio?post=${post.id}`)}
          className={cn("group flex w-full items-center gap-1.5 rounded-md border-l-2 bg-[#f7f7f8] px-1.5 py-[5px] text-left text-[11px] transition-colors duration-150 hover:bg-[#efeff1]", draggable && "cursor-grab active:cursor-grabbing", post.status === "published" && "opacity-60")}
          style={{ borderLeftColor: DOT[post.status] || "#a1a1aa" }}
          data-testid={`calendar-post-${post.id}`}>
          <span className="sr-only">{post.status}</span>
          {!compact && <span className="font-mono text-[10px] text-[#a1a1aa]">{post.scheduled_at ? format(new Date(post.scheduled_at), "HH:mm") : ""}</span>}
          <span className="flex -space-x-1">{chs.slice(0, 3).map((c) => <PlatformGlyph key={c.id} platform={c.platform} size={12} />)}</span>
          <span className="min-w-0 flex-1 truncate text-[#18181b]">{post.caption || "Untitled"}</span>
        </button>
      </HoverCardTrigger>
      <HoverCardContent side="right" className="w-80 rounded-xl border-[#ececee] bg-white p-3 shadow-[0_16px_40px_-24px_rgba(24,24,27,.35)]" data-testid="calendar-hover-preview">
        <div className="mb-2 flex items-center gap-2"><StatusPill status={post.status} /><SampleBadge show={post.is_sample} /><span className="ml-auto font-mono text-[10px] text-[#a1a1aa]">{fmtDateTime(post.scheduled_at)}</span></div>
        <p className="line-clamp-6 whitespace-pre-wrap text-[13px] leading-relaxed">{post.caption}</p>
        <div className="mt-2 flex flex-wrap gap-1">{chs.map((c) => <span key={c.id} className="chip py-0.5"><PlatformGlyph platform={c.platform} size={12} />{c.display_name}</span>)}</div>
        {post.status === "failed" && <p className="mt-2 text-[11px] text-[#18181b]">{post.deliveries?.find((d) => d.error)?.error}</p>}
      </HoverCardContent>
    </HoverCard>
  );
}

function DropCell({ date, onDrop, className, children, testId, canEdit }) {
  const [over, setOver] = useState(false);
  return (
    <div data-testid={testId} className={cn(className, over && "bg-[#f5f3ff]")}
      onDragOver={(e) => { if (canEdit) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const id = e.dataTransfer.getData("text/post"); if (id) onDrop(id, date); }}>
      {children}
    </div>
  );
}

export default function CalendarPage() {
  const nav = useNavigate();
  const refresh = useRefresh();
  const { canEdit } = useWorkspace();
  const [view, setView] = useState("month");
  const [cursor, setCursor] = useState(new Date());
  const [platform, setPlatform] = useState("");
  const [showDrafts, setShowDrafts] = useState(true);
  const [applied, setApplied] = useState([]);
  const { data: posts = [] } = usePosts("status=draft,scheduled,publishing,published,failed,pending_approval");
  const { data: channels = [] } = useChannels();

  const filtered = useMemo(() => posts.filter((p) => !platform || p.channel_ids.some((id) => channels.find((c) => c.id === id)?.platform === platform)), [posts, platform, channels]);
  const dated = filtered.filter((p) => p.scheduled_at && p.status !== "draft");
  const drafts = filtered.filter((p) => p.status === "draft");
  const onDay = (d) => dated.filter((p) => isSameDay(new Date(p.scheduled_at), d)).sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));

  const drop = async (id, date, keepTime = true) => {
    const post = posts.find((p) => p.id === id);
    if (!post) return;
    const target = new Date(date);
    if (keepTime) {
      const base = post.scheduled_at ? new Date(post.scheduled_at) : new Date(new Date().setHours(9, 0, 0, 0));
      target.setHours(base.getHours(), base.getMinutes(), 0, 0);
    }
    if (target < new Date()) return toast.error("Pick a time in the future");
    try {
      if (post.status === "scheduled") await api.patch(`/posts/${id}`, { scheduled_at: target.toISOString() });
      else await api.post(`/posts/${id}/schedule`, { scheduled_at: target.toISOString(), timezone: tz });
      toast.success(`Moved to ${fmtDateTime(target.toISOString())}`);
    } catch (e) { toast.error(errorMessage(e)); }
    refreshPosts(refresh);
  };

  const step = (dir) => setCursor((c) => (view === "month" ? addMonths(c, dir) : addDays(c, dir * (view === "week" ? 7 : 1))));
  const title = view === "month" ? format(cursor, "MMMM yyyy") : view === "week" ? `${format(startOfWeek(cursor, { weekStartsOn: 1 }), "MMM d")} – ${format(endOfWeek(cursor, { weekStartsOn: 1 }), "MMM d, yyyy")}` : format(cursor, "EEEE, MMMM d");
  const quickAdd = (d) => nav(`/studio?date=${encodeURIComponent(d.toISOString())}`);

  const monthDays = useMemo(() => {
    const start = startOfWeek(startOfMonth(cursor), { weekStartsOn: 1 });
    const end = endOfWeek(endOfMonth(cursor), { weekStartsOn: 1 });
    const out = [];
    for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
    return out;
  }, [cursor]);
  const weekDays = view === "week" ? Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(cursor, { weekStartsOn: 1 }), i)) : [startOfDay(cursor)];
  const boardDays = monthDays.filter((d) => isSameMonth(d, cursor));
  const keyOf = (d) => format(d, "yyyy-MM-dd");
  const toggleApplied = (d) => setApplied((prev) => (prev.includes(keyOf(d)) ? prev.filter((k) => k !== keyOf(d)) : [...prev, keyOf(d)]));

  return (
    <div className="flex h-full min-h-0 overflow-hidden" data-testid="calendar-page">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[#dfe1e6] px-5 py-3">
          <h1 className="text-[22px] font-semibold tracking-[-0.03em] text-[#18181b]" data-testid="calendar-title">{title}</h1>
          <div className="flex items-center">
            <button className="btn-ghost h-8 w-8 justify-center" onClick={() => step(-1)} data-testid="calendar-prev"><ChevronLeft className="h-4 w-4" /></button>
            <button className="btn-ghost" onClick={() => setCursor(new Date())} data-testid="calendar-today">Today</button>
            <button className="btn-ghost h-8 w-8 justify-center" onClick={() => step(1)} data-testid="calendar-next"><ChevronRight className="h-4 w-4" /></button>
          </div>
          <div className="relative flex rounded-full border border-[#ececee] bg-[#fafafa] p-0.5">
            {["month", "week", "day"].map((v) => (
              <button key={v} onClick={() => setView(v)} className="relative px-3 py-1 text-[12px] font-medium capitalize" data-testid={`calendar-view-toggle-${v}`}>
                {view === v && <motion.span layoutId="cal-view" className="absolute inset-0 rounded-full bg-[#6e56cf]" transition={{ type: "spring", stiffness: 480, damping: 36 }} />}
                <span className={cn("relative", view === v ? "text-white" : "text-[#71717a]")}>{v}</span>
              </button>
            ))}
          </div>
          <select value={platform} onChange={(e) => setPlatform(e.target.value)} className="field w-36 py-1.5 text-xs" data-testid="calendar-platform-filter">
            <option value="">All platforms</option>{[...new Set(channels.map((c) => c.platform))].map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <span className="hidden font-mono text-[10px] text-[#a1a1aa] lg:inline">{tz}</span>
          <button className="btn-secondary ml-auto" onClick={() => setShowDrafts((s) => !s)} data-testid="calendar-drafts-toggle"><FileText className="h-3.5 w-3.5" /> Drafts ({drafts.length})</button>
        </div>

        {view === "month" ? (
          <div className="grid min-h-0 flex-1 grid-cols-7 overflow-hidden" style={{ gridTemplateRows: `22px repeat(${monthDays.length / 7}, minmax(0, 1fr))` }} data-testid="calendar-month-grid">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="border-b border-r border-[#e3e5ea] px-2 py-1 text-[11px] font-medium text-[#8b909a]">{d}</div>)}
            {monthDays.map((d) => {
              const on = applied.includes(keyOf(d));
              return (
              <DropCell key={d.toISOString()} date={d} onDrop={drop} canEdit={canEdit} testId={`calendar-day-${format(d, "yyyy-MM-dd")}`}
                className={cn("group min-h-0 overflow-hidden border-b border-r border-[#e3e5ea] bg-[#f7f8fa] p-1 transition-colors duration-200 hover:bg-[#e8ebf1]", !isSameMonth(d, cursor) && "bg-[#eef0f3]", on && "bg-[#ece8fb] shadow-[inset_0_0_0_1.5px_#6e56cf]")}>
                <div className="mb-0.5 flex items-center justify-between gap-1">
                  <span className="flex min-w-0 items-center gap-1">
                    <span className={cn("text-[11px] tabular-nums", isToday(d) ? "font-semibold text-[#18181b]" : isSameMonth(d, cursor) ? "text-[#18181b]" : "text-[#b4b8c0]")}>{format(d, "d")}</span>
                    {on && (
                      <motion.span initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 520, damping: 24 }} className="truncate rounded-full bg-[#6e56cf] px-1.5 text-[9px] font-medium leading-4 text-white" data-testid={`calendar-applied-${keyOf(d)}`}>
                        Applied
                      </motion.span>
                    )}
                  </span>
                  {canEdit && d >= startOfDay(new Date()) && <button onClick={() => quickAdd(new Date(d.setHours(9, 0, 0, 0)))} className="opacity-0 transition-opacity group-hover:opacity-100" data-testid={`calendar-quick-add-${format(d, "yyyy-MM-dd")}`}><Plus className="h-3 w-3 text-[#a1a1aa]" /></button>}
                </div>
                <div className="space-y-0.5 overflow-hidden">
                  {onDay(d).slice(0, 1).map((p) => <PostPill key={p.id} post={p} channels={channels} compact canDrag={canEdit} />)}
                  {onDay(d).length > 1 && <button className="px-1 text-[10px] text-[#71717a]" onClick={() => { setCursor(d); setView("day"); }}>+{onDay(d).length - 1}</button>}
                </div>
              </DropCell>
              );
            })}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden" data-testid={`calendar-${view}-grid`}>
            <div className="grid shrink-0 border-b border-[#e3e5ea]" style={{ gridTemplateColumns: `52px repeat(${weekDays.length}, 1fr)` }}>
              <div />
              {weekDays.map((d) => (
                <div key={d.toISOString()} className="border-l border-[#e3e5ea] px-2 py-1.5 text-[12px]">
                  <span className="text-[#8b909a]">{format(d, "EEE")}</span>{" "}
                  <span className={cn("tabular-nums", isToday(d) && "font-semibold")}>{format(d, "d")}</span>
                </div>
              ))}
            </div>
            <div className="grid min-h-0 flex-1 overflow-hidden" style={{ gridTemplateRows: `repeat(${HOURS.length}, minmax(0, 1fr))` }}>
            {HOURS.map((h) => (
              <div key={h} className="grid min-h-0" style={{ gridTemplateColumns: `52px repeat(${weekDays.length}, 1fr)` }}>
                <div className="pr-2 text-right text-[10px] tabular-nums text-[#a1a1aa]">{String(h).padStart(2, "0")}</div>
                {weekDays.map((d) => {
                  const slot = new Date(d); slot.setHours(h, 0, 0, 0);
                  const items = dated.filter((p) => { const t = new Date(p.scheduled_at); return isSameDay(t, d) && t.getHours() === h; });
                  return (
                    <DropCell key={slot.toISOString()} date={slot} onDrop={(id, dt) => drop(id, dt, false)} canEdit={canEdit} testId={`calendar-slot-${format(slot, "yyyy-MM-dd-HH")}`}
                      className="group min-h-0 overflow-hidden border-b border-l border-[#e3e5ea] bg-[#f7f8fa] p-0.5 transition-colors duration-150 hover:bg-[#e7eaf0]">
                      {items.slice(0, 1).map((p) => <PostPill key={p.id} post={p} channels={channels} canDrag={canEdit} />)}
                      {!items.length && canEdit && slot > new Date() && <button onClick={() => quickAdd(slot)} className="hidden h-full w-full items-center justify-center text-[#a1a1aa] group-hover:flex"><Plus className="h-3 w-3" /></button>}
                    </DropCell>
                  );
                })}
              </div>
            ))}
            </div>
          </div>
        )}
        <div className="shrink-0 border-t border-[#dfe1e6] bg-[#f3f4f7] px-4 py-2" data-testid="calendar-date-chat">
          <p className="text-[13px] font-medium text-[#18181b]">Apply for which dates?</p>
          <div className="mt-1.5 flex flex-wrap gap-1" data-testid="calendar-date-board">
            {boardDays.map((d) => {
              const on = applied.includes(keyOf(d));
              return (
                <button key={keyOf(d)} type="button" onClick={() => toggleApplied(d)} data-testid={`calendar-apply-${keyOf(d)}`}
                  className={cn("h-7 min-w-7 rounded-md px-1 text-[12px] tabular-nums transition-colors duration-150", on ? "bg-[#6e56cf] text-white" : "bg-white text-[#18181b] hover:bg-[#e7eaf0]")}>
                  {format(d, "d")}
                </button>
              );
            })}
          </div>
        </div>
      </div>
      {showDrafts && (
        <aside className="hidden w-[280px] shrink-0 overflow-y-auto border-l border-[#ececee] bg-white p-4 lg:block" data-testid="calendar-drafts-drawer">
          <div className="eyebrow mb-1">Unscheduled drafts</div>
          <p className="mb-3 text-[11px] text-[#a1a1aa]">Drag onto a day or time slot to schedule.</p>
          <div className="space-y-1.5">{drafts.map((p) => <PostPill key={p.id} post={p} channels={channels} canDrag={canEdit} />)}
            {!drafts.length && <p className="text-xs text-[#71717a]">No drafts.</p>}</div>
          <div className="mt-6 space-y-1.5 border-t border-[#ececee] pt-4 text-[11px] text-[#71717a]">
            {Object.entries(DOT).map(([k, c]) => <div key={k} className="flex items-center gap-2 capitalize"><span className="h-1.5 w-1.5 rounded-full" style={{ background: c }} />{k}</div>)}
          </div>
        </aside>
      )}
    </div>
  );
}
