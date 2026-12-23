import { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  BookOpen, Bot, ChevronDown, ListChecks, CalendarDays, ClipboardCheck, CreditCard, Flame, Feather, FolderOpen, Home, Inbox, LayoutList, MessagesSquare, Mic2, PenSquare, Radio, Recycle, Rss, Settings, Shield, Sparkles,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useBilling, UsageMeter } from "@/pages/Billing";
import { cn } from "@/lib/utils";
import PostryLogo from "@/components/brand/PostryLogo";
import { useWorkspace } from "@/context/WorkspaceContext";

export const NAV = [
  { group: "Home", items: [
    { to: "/home", label: "Home", icon: Home, id: "overview" },
  ] },
  { group: "Create", accent: "#6e56cf", items: [
    { to: "/studio", label: "Publishing Studio", icon: PenSquare, id: "studio" },
    { to: "/writer", label: "AI Writer", icon: Feather, id: "writer" },
    { to: "/weekly", label: "Writer weekly drafts", icon: ListChecks, id: "weekly" },
    { to: "/repurpose", label: "Repurpose", icon: Recycle, id: "repurpose" },
  ] },
  { group: "Plan", accent: "#0a66c2", items: [
    { to: "/calendar", label: "Calendar", icon: CalendarDays, id: "calendar" },
    { to: "/queue", label: "Queue", icon: LayoutList, id: "queue", badge: "scheduled" },
    { to: "/approvals", label: "Approvals", icon: ClipboardCheck, id: "approvals", badge: "pending" },
  ] },
  { group: "Engage", accent: "#e1306c", items: [
    { to: "/inbox", label: "Reply threads", icon: Inbox, id: "inbox", badge: "unread" },
    { to: "/community", label: "Comment moderation", icon: MessagesSquare, id: "community", badge: "new_comments" },
    { to: "/feed", label: "Social Feed", icon: Rss, id: "feed" },
  ] },
  { group: "Automate", accent: "#543fb3", items: [
    { to: "/agent", label: "Postry Agent", icon: Sparkles, id: "agent" },
    { to: "/accounts", label: "Account automation", icon: Bot, id: "accounts" },
  ] },
  { group: "Library", accent: "#0285ff", items: [
    { to: "/viral", label: "Viral references", icon: Flame, id: "viral" },
    { to: "/voice", label: "Brand Voice", icon: Mic2, id: "voice" },
    { to: "/library", label: "Content Library", icon: FolderOpen, id: "library" },
  ] },
  { group: "Settings", accent: "#6b7078", items: [
    { to: "/channels", label: "Social connections", icon: Radio, id: "channels" },
    { to: "/settings", label: "Workspace settings", icon: Settings, id: "settings" },
    { to: "/billing", label: "Plan & billing", icon: CreditCard, id: "billing" },
    { to: "/licenses", label: "Licenses", icon: BookOpen, id: "licenses" },
  ] },
];

const ALL = Object.fromEntries(NAV.flatMap((g) => g.items.map((it) => [it.id, it])));
// Grouped by job — same existing features, original labels and routes.
// Home stays on top; only the group you are in opens by default.
const FOLDS = NAV.slice(1).map((g) => ({ id: g.group.toLowerCase(), label: g.group, accent: g.accent, items: g.items }));

function Item({ it, counts, onNavigate, collapsed }) {
  const badge = it.badge && counts[it.badge] > 0 ? counts[it.badge] : null;
  return (
    <NavLink to={it.to} onClick={onNavigate} title={collapsed ? it.label : undefined} data-testid={`sidebar-nav-${it.id}`}
      className={({ isActive }) => cn(
        "flex items-center gap-2.5 rounded-lg py-[7px] text-[13px] transition-colors duration-150",
        collapsed ? "justify-center px-0" : "px-2.5",
        isActive ? "bg-white/10 font-semibold text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,.08)]" : "text-[#c9c4dd] hover:bg-white/[.06] hover:text-white",
      )}>
      {({ isActive }) => (
        <>
          <it.icon className={cn("h-4 w-4 shrink-0", isActive ? "text-white" : "text-[#9d94c4]")} strokeWidth={1.7} />
          {!collapsed && <span className="min-w-0 flex-1 truncate">{it.label}</span>}
          {!collapsed && badge != null && <span className="rounded-full bg-[#ff5c7a] px-1.5 py-px text-[10px] font-bold tabular-nums text-white">{badge}</span>}
        </>
      )}
    </NavLink>
  );
}

function Fold({ group, counts, onNavigate, open, onToggle, collapsed }) {
  const reduce = useReducedMotion();
  return (
    <div className="mt-1">
      {!collapsed && (
      <button type="button" aria-expanded={open} onClick={onToggle} data-testid={`sidebar-fold-${group.id}`}
        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-[7px] text-left text-[13px] text-[#a79ec7] transition-colors duration-150 hover:bg-white/[.06] hover:text-white">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: group.accent }} aria-hidden="true" /><span className="flex-1 text-[11px] font-semibold uppercase tracking-wider">{group.label}</span>
        <ChevronDown className={cn("h-3.5 w-3.5 transition-transform duration-200", open && "rotate-180")} />
      </button>
      )}
      <AnimatePresence initial={false}>
        {(collapsed || open) && (
          <motion.ul
            initial={reduce ? false : { height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={reduce ? undefined : { height: 0, opacity: 0 }}
            transition={{ duration: reduce ? 0 : 0.2, ease: [0.2, 0, 0, 1] }}
            className="overflow-hidden"
          >
            {group.items.map((it) => (
              <li key={it.to} className={collapsed ? "" : "pl-2"}><Item it={it} counts={counts} onNavigate={onNavigate} collapsed={collapsed} /></li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}

export function Sidebar({ onNavigate, collapsed = false, onToggleCollapsed }) {
  const loc = useLocation();
  const { data } = useQuery({ queryKey: ["overview"], queryFn: () => api.get("/overview").then((r) => r.data) });
  const counts = data?.counts || {};
  const { data: billing } = useBilling();
  const { isAdmin } = useWorkspace();
  const [open, setOpen] = useState({});

  useEffect(() => {
    const hit = FOLDS.find((g) => g.items.some((it) => loc.pathname === it.to));
    if (hit) setOpen({ [hit.id]: true });
  }, [loc.pathname]);

  const toggle = (id) => setOpen((prev) => ({ ...prev, [id]: !prev[id] }));
  const here = (to) => loc.pathname === to;

  return (
    <nav className={cn("flex h-full flex-col bg-[#1d1830] py-4 text-white", collapsed ? "px-2" : "px-3")} data-testid="sidebar-nav" data-collapsed={collapsed ? "true" : "false"}>
      <div className={cn("mb-3 flex items-center px-1", collapsed ? "justify-center" : "justify-between gap-2")}>
        <a href="/home" className="text-white" aria-label="Postry home" onClick={onNavigate}>
          {collapsed ? <PostryLogo variant="icon" tone="dark" size={28} decorative /> : <PostryLogo variant="lockup" tone="dark" size={28} decorative />}
        </a>
        {onToggleCollapsed && !collapsed && (
          <button type="button" className="btn-ghost hidden h-8 w-8 justify-center text-[#a79ec7] hover:bg-white/[.06] hover:text-white lg:inline-flex" onClick={onToggleCollapsed} aria-label="Collapse sidebar" data-testid="sidebar-collapse">
            ‹
          </button>
        )}
      </div>
      {onToggleCollapsed && collapsed && (
        <button type="button" className="btn-ghost mb-2 hidden h-8 w-full justify-center text-[#a79ec7] hover:bg-white/[.06] hover:text-white lg:inline-flex" onClick={onToggleCollapsed} aria-label="Expand sidebar" data-testid="sidebar-expand">
          ›
        </button>
      )}
      <NavLink to="/studio" onClick={onNavigate} className={cn("btn-primary mb-4 h-11 justify-center rounded-xl bg-[#6e56cf] text-[14px] font-semibold shadow-[0_10px_24px_-12px_rgba(110,86,207,.9)] hover:bg-[#7d66d8]", collapsed ? "w-10 px-0" : "w-full")} data-testid="sidebar-compose" title="New post">
        <PenSquare className="h-4 w-4" /> {!collapsed && "New post"}
      </NavLink>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ul className="space-y-0.5" aria-label="Postry">
          <li><Item it={ALL.overview} counts={counts} onNavigate={onNavigate} collapsed={collapsed} /></li>
        </ul>
        {FOLDS.map((g) => (
          <Fold key={g.id} group={g} counts={counts} onNavigate={onNavigate} open={!!open[g.id]} onToggle={() => toggle(g.id)} collapsed={collapsed} />
        ))}
        {billing && !collapsed && (
          <div className="mx-1 mt-4 border-t border-white/10 px-1.5 pt-4" data-testid="sidebar-cta-card">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[#a79ec7]">{isAdmin || billing.is_admin ? "Admin · unlimited" : `${billing.name} plan`}</p>
            <div className="mt-2"><UsageMeter billing={billing} compact /></div>
            {isAdmin || billing.is_admin ? (
              <NavLink to="/admin" onClick={onNavigate} className="btn-ghost mt-2 w-full justify-center text-[12px] text-[#c9c4dd] hover:bg-white/[.06] hover:text-white" data-testid="sidebar-cta-admin">Open admin</NavLink>
            ) : billing.plan === "starter" || billing.plan === "free" ? (
              <>
                <p className="mt-2 text-[12px] leading-snug text-[#a79ec7]">Starter $18 · Pro $49 · Team $99.</p>
                <NavLink to="/billing" onClick={onNavigate} className="btn-secondary mt-2 w-full justify-center border-white/15 bg-white/[.06] text-white hover:bg-white/10" data-testid="sidebar-cta-upgrade">Upgrade</NavLink>
              </>
            ) : (
              <NavLink to="/billing" onClick={onNavigate} className="btn-ghost mt-2 w-full justify-center text-[12px] text-[#c9c4dd] hover:bg-white/[.06] hover:text-white" data-testid="sidebar-cta-billing">Manage plan</NavLink>
            )}
          </div>
        )}
        {isAdmin && (
          <div className="mt-3">
            <NavLink to="/admin" onClick={onNavigate} title={collapsed ? "Admin" : undefined} data-testid="sidebar-nav-admin" className={cn("flex items-center gap-2.5 rounded-lg py-[7px] text-[13px]", collapsed ? "justify-center px-0" : "px-2.5", here("/admin") ? "bg-white/10 font-semibold text-white" : "text-[#c9c4dd] hover:bg-white/[.06] hover:text-white")}>
              <Shield className="h-4 w-4" strokeWidth={1.6} /> {!collapsed && "Admin"}
            </NavLink>
          </div>
        )}
      </div>
    </nav>
  );
}
