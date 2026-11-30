import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { AlertTriangle, ArrowUpRight, ClipboardCheck, Feather, Inbox, MessagesSquare, PenSquare } from "lucide-react";
import { api } from "@/lib/api";
import { fmtAgo, fmtDateTime } from "@/lib/constants";
import { Avatar, ErrorState, LoadingRows, PageHeader, PlatformGlyph, SampleBadge, StatusPill } from "@/components/common";
import { useWorkspace } from "@/context/WorkspaceContext";
import { OnboardingChecklist } from "@/components/common/Onboarding";

const Section = ({ title, to, children, className = "", testId }) => (
  <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }} className={`lumen-card min-w-0 p-5 ${className}`} data-testid={testId}>
    <div className="mb-4 flex items-center justify-between">
      <h2 className="text-[13px] font-semibold text-[#1C1917]">{title}</h2>
      {to && <Link to={to} className="btn-ghost text-[11px]">Open <ArrowUpRight className="h-3 w-3" /></Link>}
    </div>
    {children}
  </motion.section>
);

const channelName = (channels, id) => channels.find((c) => c.id === id);

export default function Home() {
  const { me } = useWorkspace();
  const nav = useNavigate();
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["overview"], queryFn: () => api.get("/overview").then((r) => r.data) });
  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  if (error) return <div className="p-8"><ErrorState error={error} onRetry={refetch} /></div>;
  if (isLoading) return <div className="p-8"><LoadingRows rows={6} /></div>;
  const { channels, upcoming, recent, issues, unread, counts, engagement } = data;

  return (
    <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
      <PageHeader eyebrow={new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })} title={`${greet}, ${me?.name?.split(" ")[0] || ""}.`}>
        <button className="btn-secondary" onClick={() => nav("/writer")} data-testid="home-write-button"><Feather className="h-3.5 w-3.5" /> Write with AI</button>
        <button className="btn-primary" onClick={() => nav("/studio")} data-testid="home-new-post-button"><PenSquare className="h-3.5 w-3.5" /> New post</button>
      </PageHeader>

      <OnboardingChecklist />
      <div className="mb-6 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-[#e6e4df] bg-[#e6e4df] sm:grid-cols-3 lg:grid-cols-5" data-testid="home-counts">
        {[["Unread messages", counts.unread, "/inbox", Inbox], ["Comments to review", counts.new_comments, "/community", MessagesSquare], ["Awaiting approval", counts.pending || 0, "/approvals", ClipboardCheck], ["Scheduled", counts.scheduled, "/queue", PenSquare], ["Drafts", counts.drafts, "/studio", Feather]].map(([l, v, to, I]) => (
          <Link key={l} to={to} className="group flex items-center gap-3 bg-[#ffffff] px-5 py-4 transition-colors hover:bg-white" data-testid={`home-count-${l.toLowerCase().replace(/ /g, "-")}`}>
            <I className="h-4 w-4 text-[#6b675f]" strokeWidth={1.6} />
            <div><div className="text-lg font-semibold tracking-tight leading-none">{v}</div><div className="mt-1 text-[11px] text-[#78716C]">{l}</div></div>
          </Link>
        ))}
      </div>

      {issues.length > 0 && (
        <div className="mb-6 space-y-2" data-testid="home-issues">
          {issues.map((i) => (
            <Link key={i.id} to={i.type === "post" ? "/queue" : "/channels"} className="flex items-center gap-3 rounded-lg border border-[#F4CFC7] bg-[#FCEDEA]/60 px-4 py-2.5 text-[13px] text-[#8A3324] transition-colors hover:bg-[#FCEDEA]">
              <AlertTriangle className="h-4 w-4" /><span className="font-medium">{i.title}</span><span className="truncate text-[#A8513F]">{i.detail}</span><ArrowUpRight className="ml-auto h-3.5 w-3.5" />
            </Link>
          ))}
        </div>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Section title="Up next" to="/calendar" testId="home-upcoming">
          {!upcoming.length ? <p className="text-sm text-[#78716C]">Nothing scheduled. <Link to="/studio" className="text-[#2f3d6b] underline-offset-2 hover:underline">Plan a post</Link>.</p> : (
            <ol className="relative space-y-4 border-l border-[#e6e4df] pl-5">
              {upcoming.map((p) => (
                <li key={p.id} className="relative">
                  <span className="absolute -left-[25px] top-1.5 h-2 w-2 rounded-full border border-[#6b675f] bg-[#ffffff]" />
                  <button onClick={() => nav(`/studio?post=${p.id}`)} className="w-full text-left" data-testid={`home-upcoming-${p.id}`}>
                    <div className="flex items-center gap-2 font-mono text-[11px] text-[#A8A29E]">{fmtDateTime(p.scheduled_at)}
                      <span className="flex -space-x-1">{p.channel_ids.map((c) => { const ch = channelName(channels, c); return ch && <PlatformGlyph key={c} platform={ch.platform} size={16} className="ring-2 ring-white" />; })}</span>
                      <SampleBadge show={p.is_sample} />
                    </div>
                    <p className="mt-1 line-clamp-2 text-sm text-[#1C1917] transition-colors hover:text-[#2f3d6b]">{p.caption}</p>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </Section>

        <Section title="Waiting for a reply" to="/inbox" testId="home-unread">
          {!unread.length ? <p className="text-sm text-[#78716C]">Inbox zero. Nicely done.</p> : unread.map((c) => (
            <Link key={c.id} to={`/inbox?c=${c.id}`} className="-mx-2 flex items-start gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-[#f1efe9]/60">
              <Avatar name={c.contact.name} src={c.contact.avatar_url} size={30} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[13px] font-medium">{c.contact.name}<PlatformGlyph platform={c.platform} size={13} />{c.priority === "high" && <span className="h-1.5 w-1.5 rounded-full bg-[#B4412F]" />}</div>
                <p className="truncate text-xs text-[#78716C]">{c.last_message}</p>
              </div>
              <span className="font-mono text-[10px] text-[#A8A29E]">{fmtAgo(c.last_at)}</span>
            </Link>
          ))}
        </Section>

        <Section title="Recently published" to="/feed" testId="home-recent">
          {!recent.length ? <p className="text-sm text-[#78716C]">No published posts yet.</p> : (
            <ul className="divide-y divide-[#f1efe9]">
              {recent.map((p) => (
                <li key={p.id} className="flex items-center gap-3 py-2.5">
                  <StatusPill status="published" />
                  <p className="flex-1 truncate text-[13px]">{p.caption}</p>
                  {p.engagement && <span className="font-mono text-[11px] text-[#78716C]">{p.engagement.likes} ♥</span>}
                </li>
              ))}
            </ul>
          )}
          {engagement && (
            <div className="mt-4 flex gap-6 border-t border-[#f1efe9] pt-4 text-[11px] text-[#78716C]" data-testid="home-engagement">
              {Object.entries(engagement).map(([k, v]) => <span key={k}><span className="text-[15px] font-semibold text-[#1C1917]">{v}</span> {k}</span>)}
              <span className="ml-auto self-end">from platform data on published posts</span>
            </div>
          )}
        </Section>

        <Section title="Channels" to="/channels" testId="home-channels">
          {!channels.length ? <p className="text-sm text-[#78716C]">No channels yet. <Link to="/channels" className="text-[#2f3d6b]">Connect one</Link>.</p> : (
            <ul className="space-y-2">
              {channels.map((c) => (
                <li key={c.id} className="flex items-center gap-3 text-[13px]">
                  <PlatformGlyph platform={c.platform} size={22} /><span className="flex-1 truncate">{c.display_name} <span className="text-[#A8A29E]">{c.handle}</span></span><StatusPill status={c.status} />
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </div>
  );
}
