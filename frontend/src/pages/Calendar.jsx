import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { addDays, addMonths, endOfMonth, endOfWeek, format, isSameDay, isSameMonth, isToday, startOfMonth, startOfWeek } from "date-fns";
import { Check, ChevronLeft, ChevronRight, FileText } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { fmtDateTime, tz } from "@/lib/constants";
import { useChannels, usePosts, useRefresh, refreshPosts } from "@/lib/queries";
import { PlatformGlyph, SampleBadge, StatusPill } from "@/components/common";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { useWorkspace } from "@/context/WorkspaceContext";
import { cn } from "@/lib/utils";

const ROWS = [
  { key: "am", hour: 9, minute: 0, label: "9:00", match: (h) => h < 14 },
  { key: "pm", hour: 17, minute: 30, label: "17:30", match: (h) => h >= 14 },
];
const DOT = { draft: "#a1a1aa", pending_approval: "#6f6e69", scheduled: "#3f8f56", publishing: "#6f6e69", published: "#3f8f56", failed: "#1b1b1a" };
const TONE = { draft: "#6f6e69", pending_approval: "#1b1b1a", scheduled: "#3f8f56", publishing: "#6f6e69", published: "#3f8f56", failed: "#1b1b1a" };
const LABEL = { draft: "Draft", pending_approval: "Pending", scheduled: "Scheduled", publishing: "Publishing", published: "Published", failed: "Failed" };

function PostPill({ post, channels, canDrag }) {
  const nav = useNavigate();
  const chs = post.channel_ids.map((id) => channels.find((c) => c.id === id)).filter(Boolean);
  const draggable = canDrag && ["scheduled", "draft", "failed", "pending_approval"].includes(post.status);
  return (
    <HoverCard openDelay={250} closeDelay={50}>
      <HoverCardTrigger asChild>
        <button draggable={draggable} onDragStart={(e) => e.dataTransfer.setData("text/post", post.id)} onClick={() => nav(`/studio?post=${post.id}`)}
          className={cn("flex w-full items-start gap-2 rounded-2xl border border-[#e3e5ea] bg-white px-3 py-2.5 text-left transition-colors duration-150 hover:border-[#d5d8e0]", draggable && "cursor-grab active:cursor-grabbing")}
          data-testid={`calendar-post-${post.id}`}>
          <span className="sr-only">{post.status}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium text-[#18181b]">{post.caption || "Untitled"}</span>
            <span className="mt-1 block text-[11px] text-[#71717a]">{LABEL[post.status] || post.status}</span>
          </span>
          <span className="flex shrink-0 -space-x-1 pt-0.5">{chs.slice(0, 2).map((c) => <PlatformGlyph key={c.id} platform={c.platform} size={14} />)}</span>
        </button>
      </HoverCardTrigger>
      <HoverCardContent side="left" className="w-80 rounded-2xl border-[#e3e5ea] bg-white p-3 shadow-[0_16px_40px_-24px_rgba(24,24,27,.35)]" data-testid="calendar-hover-preview">
        <div className="mb-2 flex items-center gap-2"><StatusPill status={post.status} /><SampleBadge show={post.is_sample} /><span className="ml-auto font-mono text-[10px] text-[#a1a1aa]">{fmtDateTime(post.scheduled_at)}</span></div>
        <p className="line-clamp-6 whitespace-pre-wrap text-[13px] leading-relaxed">{post.caption}</p>
        <div className="mt-2 flex flex-wrap gap-1">{chs.map((c) => <span key={c.id} className="chip py-0.5"><PlatformGlyph platform={c.platform} size={12} />{c.display_name}</span>)}</div>
        {post.status === "failed" && <p className="mt-2 text-[11px] text-[#18181b]">{post.deliveries?.find((d) => d.error)?.error}</p>}
      </HoverCardContent>
    </HoverCard>
  );
}

function SlotCard({ post, channels, canDrag, compact }) {
  const nav = useNavigate();
  const chs = post.channel_ids.map((id) => channels.find((c) => c.id === id)).filter(Boolean);
  const draggable = canDrag && ["scheduled", "draft", "failed", "pending_approval"].includes(post.status);
  const tone = TONE[post.status] || "#71717a";
  const when = post.scheduled_at ? format(new Date(post.scheduled_at), "H:mm") : "";
  const showCheck = post.status === "scheduled" || post.status === "published" || post.status === "pending_approval";
  const title = (post.caption || "Untitled").split("\n")[0];
  return (
    <HoverCard openDelay={250} closeDelay={50}>
      <HoverCardTrigger asChild>
        <button draggable={draggable} onDragStart={(e) => e.dataTransfer.setData("text/post", post.id)} onClick={() => nav(`/studio?post=${post.id}`)}
          className={cn(
            "flex h-full w-full flex-col rounded-2xl border border-[#e3e2de] bg-white text-left shadow-[0_1px_2px_rgba(27,27,26,.04)] transition-colors duration-150 hover:border-[#d9d8d2]",
            compact ? "min-h-[3.25rem] justify-between gap-1 px-2 py-1.5" : "max-h-[128px] px-3 py-2.5",
            draggable && "cursor-grab active:cursor-grabbing",
            post.status === "published" && "opacity-80",
          )}
          data-testid={`calendar-post-${post.id}`}>
          <span className="sr-only">{post.status}</span>
          <span className={cn("flex shrink-0 items-center justify-between gap-1 tabular-nums leading-none text-[#8b909a]", compact ? "text-[10px]" : "text-[12px]")}>
            <span>{when}</span>
            <span className="flex shrink-0 -space-x-1">{chs.slice(0, 1).map((c) => <PlatformGlyph key={c.id} platform={c.platform} size={compact ? 12 : 14} />)}</span>
          </span>
          {!compact && (
            <span className="mt-1.5 line-clamp-2 min-h-0 flex-1 text-[13px] font-medium leading-snug tracking-[-0.01em] text-[#18181b]">{title}</span>
          )}
          <span className={cn("flex shrink-0 items-center gap-1 font-medium leading-none", compact ? "text-[10px]" : "mt-auto pt-2 text-[12px]")} style={{ color: tone }}>
            {showCheck && <Check className={cn("shrink-0", compact ? "h-3 w-3" : "h-3.5 w-3.5")} strokeWidth={2.5} />}
            <span className="truncate">{LABEL[post.status] || post.status}</span>
          </span>
        </button>
      </HoverCardTrigger>
      <HoverCardContent side="right" className="w-80 rounded-2xl border-[#e3e5ea] bg-white p-3 shadow-[0_16px_40px_-24px_rgba(24,24,27,.35)]" data-testid="calendar-hover-preview">
        <div className="mb-2 flex items-center gap-2"><StatusPill status={post.status} /><SampleBadge show={post.is_sample} /><span className="ml-auto font-mono text-[10px] text-[#a1a1aa]">{fmtDateTime(post.scheduled_at)}</span></div>
        <p className="line-clamp-6 whitespace-pre-wrap text-[13px] leading-relaxed">{post.caption}</p>
        <div className="mt-2 flex flex-wrap gap-1">{chs.map((c) => <span key={c.id} className="chip py-0.5"><PlatformGlyph platform={c.platform} size={12} />{c.display_name}</span>)}</div>
        {post.status === "failed" && <p className="mt-2 text-[11px] text-[#18181b]">{post.deliveries?.find((d) => d.error)?.error}</p>}
      </HoverCardContent>
    </HoverCard>
  );
}

function SlotBoard({ days, testId, compact, monthOf, focus, canEdit, channels, inRow, atTime, drop, quickAdd, onMore, keyOf }) {
  return (
    <div className={cn("flex min-h-0 flex-col overflow-hidden", compact && "min-h-0 flex-1")} data-testid={testId}>
      <div className="grid shrink-0 gap-1 px-0.5 pb-1" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>
        {days.map((d) => {
          const outside = monthOf && !isSameMonth(d, monthOf);
          const marked = isToday(d) || (focus && isSameDay(d, focus));
          return (
            <DropCell key={keyOf(d)} date={d} onDrop={drop} canEdit={canEdit} testId={`calendar-day-${keyOf(d)}`} className={cn("flex min-w-0 items-center gap-1.5 rounded-full px-1", outside && "opacity-40")}>
              <span className={cn("text-[#8b909a]", compact ? "text-[10px]" : "text-[12px]")}>{format(d, "EEE")}</span>
              <span className={cn("font-semibold tabular-nums", compact ? "text-[11px]" : "text-[13px]", marked ? "text-[#1b1b1a]" : outside ? "text-[#b4b8c0]" : "text-[#18181b]")}>{format(d, "d")}</span>
            </DropCell>
          );
        })}
      </div>
      <div className={cn("grid gap-1.5 overflow-hidden", compact && "min-h-0 flex-1")} style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`, gridTemplateRows: compact ? `repeat(${ROWS.length}, minmax(3.25rem, 1fr))` : `repeat(${ROWS.length}, 128px)` }}>
        {ROWS.map((row) => days.map((d) => {
          const items = inRow(d, row);
          const slot = atTime(d, row.hour, row.minute);
          const future = slot > new Date();
          const outside = monthOf && !isSameMonth(d, monthOf);
          return (
            <DropCell key={`${row.key}-${keyOf(d)}`} date={slot} onDrop={(id, dt) => drop(id, dt, false)} canEdit={canEdit} testId={`calendar-slot-${format(slot, "yyyy-MM-dd-HH")}`}
              className={cn("h-full min-h-0 rounded-2xl", outside && "opacity-40")}>
              {items.length ? (
                <div className="flex h-full min-h-0 flex-col gap-0.5">
                  <div className="min-h-0 flex-1"><SlotCard post={items[0]} channels={channels} canDrag={canEdit} compact={compact} /></div>
                  {items.length > 1 && <button className="shrink-0 rounded-full px-1.5 text-left text-[10px] leading-none text-[#71717a] hover:text-[#18181b]" onClick={() => onMore(d)}>+{items.length - 1}</button>}
                </div>
              ) : (
                <button type="button" onClick={() => future && canEdit && quickAdd(slot)} data-testid={`calendar-quick-add-${keyOf(d)}-${row.hour}`}
                  className={cn("h-full w-full rounded-2xl border border-dashed border-[#c8cbd4] text-left tabular-nums leading-none text-[#8b909a] transition-colors duration-150 hover:border-[#1b1b1a] hover:text-[#1b1b1a]", compact ? "min-h-[3.25rem] px-2 py-1.5 text-[10px]" : "max-h-[128px] px-3 py-2.5 text-[12px]")}>
                  {row.label}
                </button>
              )}
            </DropCell>
          );
        }))}
      </div>
    </div>
  );
}

function DropCell({ date, onDrop, className, children, testId, canEdit }) {
  const [over, setOver] = useState(false);
  return (
    <div data-testid={testId} className={cn(className, over && "bg-[#ecebe6]")}
      onDragOver={(e) => { if (canEdit) { e.preventDefault(); e.stopPropagation(); setOver(true); } }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); const id = e.dataTransfer.getData("text/post"); if (id) onDrop(id, date); }}>
      {children}
    </div>
  );
}

export default function CalendarPage() {
  const nav = useNavigate();
  const refresh = useRefresh();
  const { canEdit } = useWorkspace();
  const [view, setView] = useState("week");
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
  const weekStart = startOfWeek(cursor, { weekStartsOn: 1 });
  const title = view === "month" ? format(cursor, "MMMM yyyy") : view === "week" ? `Week of ${format(weekStart, "MMM d")}` : format(cursor, "EEEE, MMMM d");
  const atTime = (d, h, m = 0) => { const x = new Date(d); x.setHours(h, m, 0, 0); return x; };
  const quickAdd = (d) => nav(`/studio?date=${encodeURIComponent(d.toISOString())}`);

  const monthDays = useMemo(() => {
    const start = startOfWeek(startOfMonth(cursor), { weekStartsOn: 1 });
    const end = endOfWeek(endOfMonth(cursor), { weekStartsOn: 1 });
    const out = [];
    for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
    return out;
  }, [cursor]);
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const monthWeeks = [];
  for (let i = 0; i < monthDays.length; i += 7) monthWeeks.push(monthDays.slice(i, i + 7));
  const keyOf = (d) => format(d, "yyyy-MM-dd");
  const inRow = (d, row) => onDay(d).filter((p) => row.match(new Date(p.scheduled_at).getHours()));
  const counted = view === "month" ? monthDays.filter((d) => isSameMonth(d, cursor)) : weekDays;
  const filledSlots = counted.reduce((n, d) => n + ROWS.filter((row) => inRow(d, row).length).length, 0);
  const openDay = (d) => { setCursor(d); setView("day"); };

  return (
    <div className="flex h-full min-h-0 overflow-hidden" data-testid="calendar-page">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 py-3">
          <div>
            <h1 className="text-[22px] font-semibold tracking-[-0.03em] text-[#18181b]" data-testid="calendar-title">{title}</h1>
            <p className="text-[13px] text-[#71717a]">{filledSlots} of {counted.length * ROWS.length} slots</p>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-0.5">
              <button className="btn-ghost h-8 w-8 justify-center" onClick={() => step(-1)} data-testid="calendar-prev"><ChevronLeft className="h-4 w-4" /></button>
              <button className="btn-ghost" onClick={() => setCursor(new Date())} data-testid="calendar-today">Today</button>
              <button className="btn-ghost h-8 w-8 justify-center" onClick={() => step(1)} data-testid="calendar-next"><ChevronRight className="h-4 w-4" /></button>
            </div>
            <div className="flex rounded-full bg-[#e7e6e1] p-0.5">
              {["month", "week", "day"].map((v) => (
                <button key={v} onClick={() => setView(v)} data-testid={`calendar-view-toggle-${v}`}
                  className={cn("rounded-full px-3 py-1 text-[12px] font-medium capitalize transition-colors duration-150", view === v ? "bg-[#6e56cf] text-white" : "text-[#71717a] hover:text-[#18181b]")}>
                  {v}
                </button>
              ))}
            </div>
            <select value={platform} onChange={(e) => setPlatform(e.target.value)} className="field w-36 rounded-full py-1.5 text-xs" data-testid="calendar-platform-filter">
              <option value="">All platforms</option>{[...new Set(channels.map((c) => c.platform))].map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <span className="hidden font-mono text-[10px] text-[#a1a1aa] lg:inline">{tz}</span>
            <button className="btn-secondary" onClick={() => setShowDrafts((s) => !s)} data-testid="calendar-drafts-toggle"><FileText className="h-3.5 w-3.5" /> Drafts ({drafts.length})</button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-hidden px-4 pb-4">
          <div className={cn("rounded-[28px] border border-[#e3e2de] bg-white p-3", view === "month" ? "flex h-full min-h-0 flex-col" : "h-fit")}>
            {view === "month" ? (
              <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden" data-testid="calendar-month-grid">
                {monthWeeks.map((week) => (
                  <SlotBoard key={keyOf(week[0])} days={week} compact monthOf={cursor} canEdit={canEdit} channels={channels} inRow={inRow} atTime={atTime} drop={drop} quickAdd={quickAdd} onMore={openDay} keyOf={keyOf} />
                ))}
              </div>
            ) : (
              <SlotBoard days={weekDays} testId={`calendar-${view}-grid`} focus={view === "day" ? cursor : null} canEdit={canEdit} channels={channels} inRow={inRow} atTime={atTime} drop={drop} quickAdd={quickAdd} onMore={openDay} keyOf={keyOf} />
            )}
          </div>
        </div>

      </div>
      {showDrafts && (
        <aside className="hidden w-[280px] shrink-0 overflow-y-auto border-l border-[#e3e2de] p-4 lg:block" data-testid="calendar-drafts-drawer">
          <div className="mb-1 text-[13px] font-semibold text-[#18181b]">Drafts</div>
          <p className="mb-3 text-[12px] text-[#71717a]">Drag a draft onto a day or an open slot.</p>
          <div className="space-y-2">{drafts.map((p) => <PostPill key={p.id} post={p} channels={channels} canDrag={canEdit} />)}
            {!drafts.length && <p className="text-xs text-[#71717a]">No drafts.</p>}</div>
          <div className="mt-6 space-y-1.5 border-t border-[#e3e5ea] pt-4 text-[11px] text-[#71717a]">
            {Object.entries(DOT).map(([k, c]) => <div key={k} className="flex items-center gap-2 capitalize"><span className="h-1.5 w-1.5 rounded-full" style={{ background: c }} />{k.replace("_", " ")}</div>)}
          </div>
        </aside>
      )}
    </div>
  );
}
