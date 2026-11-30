import { NavLink } from "react-router-dom";
import { motion } from "framer-motion";
import {
  BookOpen, ListChecks, CalendarDays, ClipboardCheck, CreditCard, Flame, Feather, FolderOpen, Home, Inbox, LayoutList, MessagesSquare, Mic2, PenSquare, Radio, Recycle, Rss, Settings,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useBilling, UsageMeter } from "@/pages/Billing";
import { cn } from "@/lib/utils";

export const NAV = [
  { group: "Overview", items: [{ to: "/home", label: "Home", icon: Home, id: "overview" }] },
  { group: "Social Studio", items: [
    { to: "/inbox", label: "Unified Inbox", icon: Inbox, id: "inbox", badge: "unread" },
    { to: "/community", label: "Community", icon: MessagesSquare, id: "community", badge: "new_comments" },
    { to: "/channels", label: "Channels", icon: Radio, id: "channels" },
    { to: "/feed", label: "Social Feed", icon: Rss, id: "feed" },
  ] },
  { group: "Content", items: [
    { to: "/weekly", label: "Weekly drafts", icon: ListChecks, id: "weekly" },
    { to: "/writer", label: "AI Writer", icon: Feather, id: "writer" },
    { to: "/voice", label: "Brand Voice", icon: Mic2, id: "voice" },
    { to: "/repurpose", label: "Repurpose", icon: Recycle, id: "repurpose" },
    { to: "/viral", label: "Viral Library", icon: Flame, id: "viral" },
    { to: "/library", label: "Content Library", icon: FolderOpen, id: "library" },
  ] },
  { group: "Publishing", items: [
    { to: "/calendar", label: "Calendar", icon: CalendarDays, id: "calendar" },
    { to: "/studio", label: "Publishing Studio", icon: PenSquare, id: "studio" },
    { to: "/approvals", label: "Approvals", icon: ClipboardCheck, id: "approvals", badge: "pending" },
    { to: "/queue", label: "Queue", icon: LayoutList, id: "queue", badge: "scheduled" },
  ] },
];

export function Sidebar({ onNavigate }) {
  const { data } = useQuery({ queryKey: ["overview"], queryFn: () => api.get("/overview").then((r) => r.data) });
  const counts = data?.counts || {};
  const { data: billing } = useBilling();
  return (
    <nav className="flex h-full flex-col px-3 py-5" data-testid="sidebar-nav">
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto">
      <div className="flex items-center gap-2 px-3">
        <span className="flex h-7 w-7 items-center justify-center bg-[#7A2430] font-serif text-sm italic text-[#F4F1EA]">P</span>
        <span className="font-serif text-xl tracking-tight text-[#171614]">Postry</span>
      </div>
      {NAV.map((g) => (
        <div key={g.group}>
          <div className="eyebrow mb-1.5 px-3 text-[10px]">{g.group}</div>
          <ul className="space-y-0.5">
            {g.items.map((it) => (
              <li key={it.to}>
                <NavLink to={it.to} onClick={onNavigate} data-testid={`sidebar-nav-${it.id}`}
                  className={({ isActive }) => cn("group relative flex items-center gap-2.5 rounded-md px-3 py-[7px] text-[13px] transition-colors duration-150",
                    isActive ? "font-medium text-[#171614]" : "text-[#6B6560] hover:bg-[#E9E2D6] hover:text-[#171614]")}>
                  {({ isActive }) => (
                    <>
                      {isActive && <motion.span layoutId="nav-active" className="absolute inset-y-1 left-0 w-[2px] bg-[#7A2430]" transition={{ type: "spring", stiffness: 500, damping: 38 }} />}
                      <it.icon className="relative h-4 w-4" strokeWidth={1.6} />
                      <span className="relative flex-1">{it.label}</span>
                      {it.badge && counts[it.badge] > 0 && (
                        <span className="relative font-mono text-[11px] tabular-nums text-[#7A2430]">{counts[it.badge]}</span>
                      )}
                    </>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
      </div>
      <div className="mx-3 shrink-0 border-t border-[#E4DCD0] pt-4" data-testid="sidebar-cta-card">
        {billing?.plan === "free" ? (<>
          <p className="text-[13px] leading-snug text-[#171614]">Free plan. The meter is the only limit.</p>
          <div className="mt-3"><UsageMeter billing={billing} compact /></div>
          <NavLink to="/billing" onClick={onNavigate} className="btn-primary mt-3 w-full justify-center" data-testid="sidebar-cta-upgrade">See plans</NavLink>
        </>) : (<>
          <p className="text-[13px] leading-snug text-[#171614]">A brief is enough to start the next post.</p>
          <NavLink to="/writer" onClick={onNavigate} className="btn-primary mt-3 w-full justify-center" data-testid="sidebar-cta-write">Write a post</NavLink>
        </>)}
      </div>
      <div className="mt-auto space-y-0.5 border-t border-[#E4DCD0] pt-4">
        <NavLink to="/settings" onClick={onNavigate} data-testid="workspace-settings-button" className="flex items-center gap-2.5 rounded-md px-3 py-[7px] text-[13px] text-[#6B6560] hover:bg-[#E9E2D6] hover:text-[#171614]">
          <Settings className="h-4 w-4" strokeWidth={1.6} /> Workspace settings
        </NavLink>
        <NavLink to="/billing" onClick={onNavigate} data-testid="sidebar-nav-billing" className="flex items-center gap-2.5 rounded-md px-3 py-[7px] text-[13px] text-[#6B6560] hover:bg-[#E9E2D6] hover:text-[#171614]">
          <CreditCard className="h-4 w-4" strokeWidth={1.6} /> Plan & billing{billing && <span className="ml-auto font-mono text-[10px] uppercase tracking-wider text-[#7A2430]">{billing.name}</span>}
        </NavLink>
        <NavLink to="/licenses" onClick={onNavigate} data-testid="sidebar-nav-licenses" className="flex items-center gap-2.5 rounded-md px-3 py-[7px] text-[13px] text-[#6B6560] hover:bg-[#E9E2D6] hover:text-[#171614]">
          <BookOpen className="h-4 w-4" strokeWidth={1.6} /> Licenses
        </NavLink>
      </div>
    </nav>
  );
}
