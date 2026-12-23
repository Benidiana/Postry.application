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
  { group: "Overview", items: [
    { to: "/home", label: "Home", icon: Home, id: "overview" },
    { to: "/accounts", label: "Account automation", icon: Bot, id: "accounts" },
    { to: "/agent", label: "Postry Agent", icon: Sparkles, id: "agent" },
  ] },
  { group: "Social", items: [
    { to: "/inbox", label: "Reply threads", icon: Inbox, id: "inbox", badge: "unread" },
    { to: "/community", label: "Comment moderation", icon: MessagesSquare, id: "community", badge: "new_comments" },
    { to: "/channels", label: "Social connections", icon: Radio, id: "channels" },
    { to: "/feed", label: "Social Feed", icon: Rss, id: "feed" },
  ] },
  { group: "Content", items: [
    { to: "/weekly", label: "Writer weekly drafts", icon: ListChecks, id: "weekly" },
    { to: "/writer", label: "AI Writer", icon: Feather, id: "writer" },
    { to: "/voice", label: "Brand Voice", icon: Mic2, id: "voice" },
    { to: "/repurpose", label: "Repurpose", icon: Recycle, id: "repurpose" },
    { to: "/viral", label: "Viral references", icon: Flame, id: "viral" },
    { to: "/library", label: "Content Library", icon: FolderOpen, id: "library" },
  ] },
  { group: "Publishing", items: [
    { to: "/calendar", label: "Calendar", icon: CalendarDays, id: "calendar" },
    { to: "/studio", label: "Publishing Studio", icon: PenSquare, id: "studio" },
    { to: "/approvals", label: "Approvals", icon: ClipboardCheck, id: "approvals", badge: "pending" },
    { to: "/queue", label: "Queue", icon: LayoutList, id: "queue", badge: "scheduled" },
  ] },
  { group: "Workspace", items: [
    { to: "/settings", label: "Workspace settings", icon: Settings, id: "settings" },
    { to: "/billing", label: "Plan & billing", icon: CreditCard, id: "billing" },
    { to: "/licenses", label: "Licenses", icon: BookOpen, id: "licenses" },
  ] },
];

const ALL = Object.fromEntries(NAV.flatMap((g) => g.items.map((it) => [it.id, it])));
const PRIMARY = ["overview", "agent", "accounts", "viral", "inbox", "calendar"].map((id) => ALL[id]);
const FOLDS = [
  { id: "publishing", label: "Publishing", items: ["studio", "approvals", "queue"].map((id) => ALL[id]) },
  { id: "social", label: "Social", items: ["community", "channels", "feed"].map((id) => ALL[id]) },
  { id: "content", label: "Content", items: ["writer", "weekly", "voice", "repurpose", "library"].map((id) => ALL[id]) },
];

function Item({ it, counts, onNavigate, collapsed }) {
  const badge = it.badge && counts[it.badge] > 0 ? counts[it.badge] : null;
  return (
    <NavLink to={it.to} onClick={onNavigate} title={collapsed ? it.label : undefined} data-testid={`sidebar-nav-${it.id}`}
      className={({ isActive }) => cn(
        "flex items-center gap-2.5 rounded-lg py-[7px] text-[13px] transition-colors duration-150",
        collapsed ? "justify-center px-0" : "px-2.5",
        isActive ? "bg-white font-medium text-[#1b1b1a]" : "text-[#3f3f46] hover:bg-[#ecebe6]",
      )}>
      {({ isActive }) => (
        <>
          <it.icon className={cn("h-4 w-4 shrink-0", isActive ? "text-[#6e56cf]" : "text-[#6f6e69]")} strokeWidth={1.7} />
          {!collapsed && <span className="min-w-0 flex-1 truncate">{it.label}</span>}
          {!collapsed && badge != null && <span className={cn("font-mono text-[11px] tabular-nums", isActive ? "text-[#1b1b1a]" : "text-[#8a8984]")}>{badge}</span>}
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
        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-[7px] text-left text-[13px] text-[#6f6e69] transition-colors duration-150 hover:bg-[#ecebe6] hover:text-[#1b1b1a]">
        <span className="flex-1">{group.label}</span>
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
    const hit = [...FOLDS, { id: "workspace", items: [{ to: "/settings" }, { to: "/billing" }, { to: "/licenses" }, { to: "/admin" }] }]
      .find((g) => g.items.some((it) => loc.pathname === it.to));
    if (hit) setOpen((prev) => (prev[hit.id] ? prev : { ...prev, [hit.id]: true }));
  }, [loc.pathname]);

  const toggle = (id) => setOpen((prev) => ({ ...prev, [id]: !prev[id] }));
  const here = (to) => loc.pathname === to;

  return (
    <nav className={cn("flex h-full flex-col py-4", collapsed ? "px-2" : "px-3")} data-testid="sidebar-nav" data-collapsed={collapsed ? "true" : "false"}>
      <div className={cn("mb-3 flex items-center px-1", collapsed ? "justify-center" : "justify-between gap-2")}>
        <a href="/home" className="text-[#6e56cf]" aria-label="Postry home" onClick={onNavigate}>
          {collapsed ? <PostryLogo variant="icon" tone="light" size={28} decorative /> : <PostryLogo variant="lockup" tone="light" size={28} decorative />}
        </a>
        {onToggleCollapsed && !collapsed && (
          <button type="button" className="btn-ghost hidden h-8 w-8 justify-center lg:inline-flex" onClick={onToggleCollapsed} aria-label="Collapse sidebar" data-testid="sidebar-collapse">
            ‹
          </button>
        )}
      </div>
      {onToggleCollapsed && collapsed && (
        <button type="button" className="btn-ghost mb-2 hidden h-8 w-full justify-center lg:inline-flex" onClick={onToggleCollapsed} aria-label="Expand sidebar" data-testid="sidebar-expand">
          ›
        </button>
      )}
      <NavLink to="/studio" onClick={onNavigate} className={cn("btn-primary mb-3 h-10 justify-center text-[14px]", collapsed ? "w-10 px-0" : "w-full")} data-testid="sidebar-compose" title="New post">
        <PenSquare className="h-4 w-4" /> {!collapsed && "New post"}
      </NavLink>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ul className="space-y-0.5">
          {PRIMARY.map((it) => <li key={it.to}><Item it={it} counts={counts} onNavigate={onNavigate} collapsed={collapsed} /></li>)}
        </ul>
        {FOLDS.map((g) => (
          <Fold key={g.id} group={g} counts={counts} onNavigate={onNavigate} open={!!open[g.id]} onToggle={() => toggle(g.id)} collapsed={collapsed} />
        ))}
        {billing && !collapsed && (
          <div className="mx-1 mt-4 px-1.5" data-testid="sidebar-cta-card">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[#a1a1aa]">{isAdmin || billing.is_admin ? "Admin · unlimited" : `${billing.name} plan`}</p>
            <div className="mt-2"><UsageMeter billing={billing} compact /></div>
            {isAdmin || billing.is_admin ? (
              <NavLink to="/admin" onClick={onNavigate} className="btn-ghost mt-2 w-full justify-center text-[12px]" data-testid="sidebar-cta-admin">Open admin</NavLink>
            ) : billing.plan === "starter" || billing.plan === "free" ? (
              <>
                <p className="mt-2 text-[12px] leading-snug text-[#71717a]">Starter $18 · Pro $49 · Team $99.</p>
                <NavLink to="/billing" onClick={onNavigate} className="btn-secondary mt-2 w-full justify-center" data-testid="sidebar-cta-upgrade">Upgrade</NavLink>
              </>
            ) : (
              <NavLink to="/billing" onClick={onNavigate} className="btn-ghost mt-2 w-full justify-center text-[12px]" data-testid="sidebar-cta-billing">Manage plan</NavLink>
            )}
          </div>
        )}
        <div className="mt-3">
          {!collapsed && (
          <button type="button" aria-expanded={!!open.workspace} onClick={() => toggle("workspace")} data-testid="sidebar-fold-workspace"
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-[7px] text-left text-[13px] text-[#6f6e69] transition-colors duration-150 hover:bg-[#ecebe6] hover:text-[#1b1b1a]">
            <span className="flex-1">Workspace</span>
            <ChevronDown className={cn("h-3.5 w-3.5 transition-transform duration-200", open.workspace && "rotate-180")} />
          </button>
          )}
          <AnimatePresence initial={false}>
            {(collapsed || open.workspace) && (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }} className={cn("overflow-hidden", collapsed ? "" : "pl-2")}>
                <NavLink to="/settings" onClick={onNavigate} title={collapsed ? "Workspace settings" : undefined} data-testid="workspace-settings-button" className={cn("flex items-center gap-2.5 rounded-lg py-[7px] text-[13px]", collapsed ? "justify-center px-0" : "px-2.5", here("/settings") ? "bg-white font-medium text-[#1b1b1a] [&_svg]:text-[#6e56cf]" : "text-[#3f3f46] hover:bg-[#ecebe6]")}>
                  <Settings className="h-4 w-4" strokeWidth={1.6} /> {!collapsed && "Workspace settings"}
                </NavLink>
                <NavLink to="/billing" onClick={onNavigate} title={collapsed ? "Plan & billing" : undefined} data-testid="sidebar-nav-billing" className={cn("flex items-center gap-2.5 rounded-lg py-[7px] text-[13px]", collapsed ? "justify-center px-0" : "px-2.5", here("/billing") ? "bg-white font-medium text-[#1b1b1a] [&_svg]:text-[#6e56cf]" : "text-[#3f3f46] hover:bg-[#ecebe6]")}>
                  <CreditCard className="h-4 w-4" strokeWidth={1.6} /> {!collapsed && <>Plan & billing{billing && <span className="ml-auto text-[10px] font-semibold uppercase tracking-wider text-[#6f6e69]">{billing.name}</span>}</>}
                </NavLink>
                <NavLink to="/licenses" onClick={onNavigate} title={collapsed ? "Licenses" : undefined} data-testid="sidebar-nav-licenses" className={cn("flex items-center gap-2.5 rounded-lg py-[7px] text-[13px]", collapsed ? "justify-center px-0" : "px-2.5", here("/licenses") ? "bg-white font-medium text-[#1b1b1a] [&_svg]:text-[#6e56cf]" : "text-[#3f3f46] hover:bg-[#ecebe6]")}>
                  <BookOpen className="h-4 w-4" strokeWidth={1.6} /> {!collapsed && "Licenses"}
                </NavLink>
                {isAdmin ? (
                  <NavLink to="/admin" onClick={onNavigate} title={collapsed ? "Admin" : undefined} data-testid="sidebar-nav-admin" className={cn("flex items-center gap-2.5 rounded-lg py-[7px] text-[13px]", collapsed ? "justify-center px-0" : "px-2.5", here("/admin") ? "bg-white font-medium text-[#1b1b1a] [&_svg]:text-[#6e56cf]" : "text-[#3f3f46] hover:bg-[#ecebe6]")}>
                    <Shield className="h-4 w-4" strokeWidth={1.6} /> {!collapsed && "Admin"}
                  </NavLink>
                ) : null}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </nav>
  );
}
