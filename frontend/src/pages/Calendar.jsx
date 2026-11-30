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
const DOT = { draft: "#A8A29E", pending_approval: "#A15C2A", scheduled: "#7A2430", publishing: "#A15C2A", published: "#2F6B45", failed: "#B4412F" };

function PostPill({ post, channels, compact, canDrag }) {
  const nav = useNavigate();
  const chs = post.channel_ids.map((id) => channels.find((c) => c.id === id)).filter(Boolean);
  const draggable = canDrag && ["scheduled", "draft", "failed", "pending_approval"].includes(post.status);
  return (
    <HoverCard openDelay={250} closeDelay={50}>
      <HoverCardTrigger asChild>
        <button draggable={draggable} onDragStart={(e) => e.dataTransfer.setData("text/post", post.id)} onClick={() => nav(`/studio?post=${post.id}`)}
          className={cn("group flex w-full items-center gap-1.5 border-l-2 bg-white px-1.5 py-1 text-left text-[11px] transition-transform duration-150 hover:-translate-y-px", draggable && "cursor-grab active:cursor-grabbing", post.status === "published" && "opacity-70")}
          style={{ borderLeftColor: DOT[post.status] || "#A8A29E" }}
          data-testid={`calendar-post-${post.id}`}>
          <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: DOT[post.status] }} />
          {!compact && <span className="font-mono text-[10px] text-[#A8A29E]">{post.scheduled_at ? format(new Date(post.scheduled_at), "HH:mm") : ""}</span>}
          <span className="flex -space-x-1">{chs.slice(0, 3).map((c) => <PlatformGlyph key={c.id} platform={c.platform} size={12} />)}</span>
          <span className="min-w-0 flex-1 truncate text-[#292524]">{post.caption || "Untitled"}</span>
        </button>
      </HoverCardTrigger>
      <HoverCardContent side="right" className="w-72 border-[#EBE3DA] bg-[#FFFDFB]/95 backdrop-blur-xl" data-testid="calendar-hover-preview">
        <div className="mb-2 flex items-center gap-2"><StatusPill status={post.status} /><SampleBadge show={post.is_sample} /><span className="ml-auto font-mono text-[10px] text-[#A8A29E]">{fmtDateTime(post.scheduled_at)}</span></div>
        <p className="line-clamp-6 whitespace-pre-wrap text-[13px] leading-relaxed">{post.caption}</p>
        <div className="mt-2 flex flex-wrap gap-1">{chs.map((c) => <span key={c.id} className="chip py-0.5"><PlatformGlyph platform={c.platform} size={12} />{c.display_name}</span>)}</div>
        {post.status === "failed" && <p className="mt-2 text-[11px] text-[#B4412F]">{post.deliveries?.find((d) => d.error)?.error}</p>}
      </HoverCardContent>
    </HoverCard>
  );
}

function DropCell({ date, onDrop, className, children, testId, canEdit }) {
  const [over, setOver] = useState(false);
  return (
    <div data-testid={testId} className={cn(className, over && "bg-[#F8F1EC]/70")}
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

  return (
    <div className="flex h-full" data-testid="calendar-page">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-3 border-b border-[#E4DCD0] px-5 py-4">
          <h1 className="font-serif text-3xl tracking-[-0.03em] sm:text-4xl" data-testid="calendar-title">{title}</h1>
          <div className="flex">
            <button className="btn-ghost h-8 w-8 justify-center" onClick={() => step(-1)} data-testid="calendar-prev"><ChevronLeft className="h-4 w-4" /></button>
            <button className="btn-ghost" onClick={() => setCursor(new Date())} data-testid="calendar-today">Today</button>
            <button className="btn-ghost h-8 w-8 justify-center" onClick={() => step(1)} data-testid="calendar-next"><ChevronRight className="h-4 w-4" /></button>
          </div>
          <div className="relative flex rounded-full border border-[#E4DCD0] bg-white p-0.5">
            {["month", "week", "day"].map((v) => (
              <button key={v} onClick={() => setView(v)} className="relative px-3 py-1 text-xs capitalize" data-testid={`calendar-view-toggle-${v}`}>
                {view === v && <motion.span layoutId="cal-view" className="absolute inset-0 rounded-full bg-[#171614]" transition={{ type: "spring", stiffness: 450, damping: 35 }} />}
                <span className={cn("relative", view === v ? "text-white" : "text-[#57534E]")}>{v}</span>
              </button>
            ))}
          </div>
          <select value={platform} onChange={(e) => setPlatform(e.target.value)} className="field w-36 py-1.5 text-xs" data-testid="calendar-platform-filter">
            <option value="">All platforms</option>{[...new Set(channels.map((c) => c.platform))].map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <span className="hidden font-mono text-[10px] text-[#A8A29E] lg:inline">{tz}</span>
          <button className="btn-secondary ml-auto" onClick={() => setShowDrafts((s) => !s)} data-testid="calendar-drafts-toggle"><FileText className="h-3.5 w-3.5" /> Drafts ({drafts.length})</button>
        </div>

        {view === "month" ? (
          <div className="grid flex-1 grid-cols-7 grid-rows-[auto] overflow-y-auto" data-testid="calendar-month-grid">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="border-b border-r border-[#EBE3DA] px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#A8A29E]">{d}</div>)}
            {monthDays.map((d) => (
              <DropCell key={d.toISOString()} date={d} onDrop={drop} canEdit={canEdit} testId={`calendar-day-${format(d, "yyyy-MM-dd")}`}
                className={cn("group min-h-[112px] border-b border-r border-[#EBE3DA] p-1.5 transition-colors", !isSameMonth(d, cursor) && "bg-[#F7F3EE]/50")}>
                <div className="mb-1 flex items-center justify-between">
                  <span className={cn("flex h-6 w-6 items-center justify-center rounded-full font-mono text-[11px]", isToday(d) ? "bg-[#1C1917] text-white" : isSameMonth(d, cursor) ? "text-[#44403C]" : "text-[#C4BBB0]")}>{format(d, "d")}</span>
                  {canEdit && d >= startOfDay(new Date()) && <button onClick={() => quickAdd(new Date(d.setHours(9, 0, 0, 0)))} className="opacity-0 transition-opacity group-hover:opacity-100" data-testid={`calendar-quick-add-${format(d, "yyyy-MM-dd")}`}><Plus className="h-3.5 w-3.5 text-[#A8A29E]" /></button>}
                </div>
                <div className="space-y-1">{onDay(d).slice(0, 4).map((p) => <PostPill key={p.id} post={p} channels={channels} compact canDrag={canEdit} />)}
                  {onDay(d).length > 4 && <button className="px-1 text-[10px] text-[#78716C]" onClick={() => { setCursor(d); setView("day"); }}>+{onDay(d).length - 4} more</button>}</div>
              </DropCell>
            ))}
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto" data-testid={`calendar-${view}-grid`}>
            <div className="sticky top-0 z-10 grid border-b border-[#EBE3DA] bg-[#F4F1EA]/95 backdrop-blur" style={{ gridTemplateColumns: `56px repeat(${weekDays.length}, 1fr)` }}>
              <div />
              {weekDays.map((d) => <div key={d.toISOString()} className="border-l border-[#EBE3DA] px-2 py-2 text-xs"><span className="text-[#A8A29E]">{format(d, "EEE")}</span> <span className={cn("font-mono", isToday(d) && "rounded bg-[#1C1917] px-1 text-white")}>{format(d, "d")}</span></div>)}
            </div>
            {HOURS.map((h) => (
              <div key={h} className="grid" style={{ gridTemplateColumns: `56px repeat(${weekDays.length}, 1fr)` }}>
                <div className="pr-2 pt-1 text-right font-mono text-[10px] text-[#A8A29E]">{String(h).padStart(2, "0")}:00</div>
                {weekDays.map((d) => {
                  const slot = new Date(d); slot.setHours(h, 0, 0, 0);
                  const items = dated.filter((p) => { const t = new Date(p.scheduled_at); return isSameDay(t, d) && t.getHours() === h; });
                  return (
                    <DropCell key={slot.toISOString()} date={slot} onDrop={(id, dt) => drop(id, dt, false)} canEdit={canEdit} testId={`calendar-slot-${format(slot, "yyyy-MM-dd-HH")}`}
                      className="group min-h-[52px] space-y-1 border-b border-l border-[#F0EAE3] p-1">
                      {items.map((p) => <PostPill key={p.id} post={p} channels={channels} canDrag={canEdit} />)}
                      {!items.length && canEdit && slot > new Date() && <button onClick={() => quickAdd(slot)} className="hidden h-full w-full items-center justify-center text-[#C4BBB0] group-hover:flex"><Plus className="h-3.5 w-3.5" /></button>}
                    </DropCell>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </div>
      {showDrafts && (
        <aside className="hidden w-64 shrink-0 overflow-y-auto border-l border-[#EBE3DA] bg-[#F7F3EE]/50 p-4 lg:block" data-testid="calendar-drafts-drawer">
          <div className="eyebrow mb-1">Unscheduled drafts</div>
          <p className="mb-3 text-[11px] text-[#A8A29E]">Drag onto a day or time slot to schedule.</p>
          <div className="space-y-1.5">{drafts.map((p) => <PostPill key={p.id} post={p} channels={channels} canDrag={canEdit} />)}
            {!drafts.length && <p className="text-xs text-[#78716C]">No drafts.</p>}</div>
          <div className="mt-6 space-y-1.5 border-t border-[#EBE3DA] pt-4 text-[11px] text-[#78716C]">
            {Object.entries(DOT).map(([k, c]) => <div key={k} className="flex items-center gap-2 capitalize"><span className="h-1.5 w-1.5 rounded-full" style={{ background: c }} />{k}</div>)}
          </div>
        </aside>
      )}
    </div>
  );
}
