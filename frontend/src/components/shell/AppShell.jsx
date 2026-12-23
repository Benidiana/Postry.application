import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { UserButton } from "@clerk/react";
import { ChevronsUpDown, Menu, MessageSquare, Plus, Search, Check } from "lucide-react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sidebar } from "@/components/shell/Sidebar";
import PostryLogo from "@/components/brand/PostryLogo";
import { cn } from "@/lib/utils";
import { NotificationsPopover } from "@/components/shell/NotificationsPopover";
import { CommandPalette } from "@/components/shell/CommandPalette";
import { AssistantDrawer } from "@/components/shell/AssistantDrawer";
import { useAssistant, useWorkspace } from "@/context/WorkspaceContext";
import { useAuthMode } from "@/context/AuthMode";
import { useBilling } from "@/pages/Billing";
import { unpaidAccessRedirect } from "@/lib/onboarding";
import "@/workspace.css";

function WorkspaceSwitcher() {
  const { workspaces, current, switchWorkspace, role } = useWorkspace();
  const nav = useNavigate();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="btn-ghost min-w-0 max-w-[220px]" data-testid="workspace-switcher-trigger">
          <span className="truncate text-[13.5px] font-semibold text-[#17181c]">{current?.name || "Workspace"}</span>
          <span className="hidden rounded-md bg-[#f1edfd] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#6b7078] sm:inline">{role}</span>
          <ChevronsUpDown className="h-3.5 w-3.5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60 rounded-2xl border-[#e4e1ee] bg-white shadow-xl">
        <DropdownMenuLabel className="text-xs text-[#71717a]">Workspaces</DropdownMenuLabel>
        {workspaces.map((w) => (
          <DropdownMenuItem key={w.id} onSelect={() => { switchWorkspace(w.id); nav("/home"); }} data-testid={`workspace-option-${w.id}`}>
            <span className="flex-1 truncate">{w.name}</span>{w.id === current?.id && <Check className="h-3.5 w-3.5" />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => nav("/settings?new=1")} data-testid="workspace-create-option"><Plus className="mr-2 h-3.5 w-3.5" />New workspace</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function AccountMenu() {
  const { dev, role, setRole } = useAuthMode();
  const qc = useQueryClient();
  if (!dev) return <UserButton />;
  const pick = (next) => { setRole(next); qc.clear(); };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex h-8 w-8 items-center justify-center rounded-full bg-[#6e56cf] text-sm font-semibold text-white" data-testid="dev-account-menu" aria-label="Local session">
        A
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52 rounded-2xl border-[#e4e1ee] bg-white shadow-xl">
        <DropdownMenuLabel className="text-xs text-[#71717a]">Local session</DropdownMenuLabel>
        {["owner", "editor", "viewer"].map((r) => (
          <DropdownMenuItem key={r} onSelect={() => pick(r)} data-testid={`dev-role-${r}`}>
            <span className="flex-1 capitalize">Act as {r}</span>
            {role === r && <Check className="h-3.5 w-3.5" />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <a href="/welcome.html" data-testid="dev-marketing-link">Marketing site</a>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UpgradeDialog() {
  const [msg, setMsg] = useState("");
  const nav = useNavigate();
  const { isAdmin } = useWorkspace();
  useEffect(() => {
    const on = (e) => {
      if (isAdmin) return;
      setMsg(e.detail || "You've reached your plan's limit.");
      setTimeout(() => toast.dismiss(), 60);
    };
    window.addEventListener("postry:upgrade", on);
    return () => window.removeEventListener("postry:upgrade", on);
  }, [isAdmin]);
  return (
    <Dialog open={!!msg} onOpenChange={() => setMsg("")}>
      <DialogContent className="max-w-md rounded-[18px] border-[#e4e1ee] bg-white" data-testid="upgrade-dialog">
        <DialogHeader><DialogTitle className="text-2xl font-semibold tracking-tight font-normal">Keep the momentum.</DialogTitle><DialogDescription>{msg}</DialogDescription></DialogHeader>
        <p className="text-sm text-[#52525b]">Pro: 1,000 AI credits + 40 images / mo ($49). Team: 5,000 AI credits + unlimited seats ($99).</p>
        <div className="flex justify-end gap-2"><button className="btn-ghost" onClick={() => setMsg("")}>Not now</button>
          <button className="btn-primary" onClick={() => { setMsg(""); nav("/billing"); }} data-testid="upgrade-dialog-cta">See plans</button></div>
      </DialogContent>
    </Dialog>
  );
}

export default function AppShell() {
  const [mobileNav, setMobileNav] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("postry.sidebar-collapsed") === "1");
  const toggleCollapsed = () => setCollapsed((v) => {
    localStorage.setItem("postry.sidebar-collapsed", v ? "0" : "1");
    return !v;
  });
  const { setOpen } = useAssistant();
  const { loading, error, isAdmin } = useWorkspace();
  const { dev } = useAuthMode();
  const { data: billing } = useBilling();
  const loc = useLocation();
  const navTo = useNavigate();
  const redirectTo = (!dev && !isAdmin && billing)
    ? unpaidAccessRedirect(billing, { pathname: loc.pathname, search: loc.search })
    : "";
  const holdWorkspace = !dev && !isAdmin && (!billing || Boolean(redirectTo));
  const qc = useQueryClient();
  useEffect(() => {
    const on = () => qc.invalidateQueries({ queryKey: ["billing"] });
    window.addEventListener("postry:ai-used", on);
    return () => window.removeEventListener("postry:ai-used", on);
  }, [qc]);
  useEffect(() => {
    if (dev || loading || !billing || !redirectTo) return;
    navTo(redirectTo, { replace: true });
  }, [billing, dev, loading, navTo, redirectTo]);
  useEffect(() => {
    document.body.classList.add("ws");
    return () => document.body.classList.remove("ws");
  }, []);

  return (
    <div className="relative flex h-screen overflow-hidden bg-[#f3f2f7]" data-testid="app-shell-root">
      <aside className={cn("relative z-10 hidden shrink-0 bg-[#1d1830] lg:block", collapsed ? "w-[72px]" : "w-[260px]")}><Sidebar collapsed={collapsed} onToggleCollapsed={toggleCollapsed} /></aside>
      <Sheet open={mobileNav} onOpenChange={setMobileNav}>
        <SheetContent side="left" className="w-[260px] border-0 bg-[#1d1830] p-0"><Sidebar onNavigate={() => setMobileNav(false)} /></SheetContent>
      </Sheet>
      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <header className="flex h-[52px] shrink-0 items-center gap-2 border-b border-[#e4e1ee] bg-[#f8f7fb] px-3 sm:px-5">
          <button className="btn-ghost h-9 w-9 justify-center lg:hidden" onClick={() => setMobileNav(true)} data-testid="mobile-nav-toggle"><Menu className="h-4 w-4" /></button>
          <a href="/home" className="text-[#6e56cf] lg:hidden" aria-label="Postry home"><PostryLogo variant="icon" tone="light" size={24} decorative /></a>
          <WorkspaceSwitcher />
          <a href="/welcome.html" className="btn-ghost hidden sm:inline-flex" data-testid="open-marketing-link">Marketing site</a>
          <button onClick={() => setCmdOpen(true)} data-testid="cmd-k-search-trigger"
            className="ml-auto hidden h-9 w-[300px] items-center gap-2 rounded-xl border border-[#e4e1ee] bg-white px-3.5 text-[13px] text-[#9aa0aa] shadow-[0_1px_2px_rgba(29,24,48,.04)] transition-colors duration-150 hover:border-[#cfc8e8] md:flex">
            <Search className="h-3.5 w-3.5" /> Search or jump to… <span className="ml-auto rounded border border-[#e4e1ee] bg-[#f8f7fb] px-1.5 py-0.5 text-[10px] font-medium text-[#6b7078]">⌘K</span>
          </button>
          <button className="btn-ghost h-9 w-9 justify-center md:hidden ml-auto" onClick={() => setCmdOpen(true)} data-testid="cmd-k-mobile"><Search className="h-4 w-4" /></button>
          <button className="btn-ai shrink-0" onClick={() => setOpen((o) => !o)} data-testid="ai-assistant-toggle-button"><MessageSquare className="h-3.5 w-3.5" /><span className="hidden sm:inline">Ask Postry</span></button>
          <NotificationsPopover />
          <span className="flex shrink-0"><AccountMenu /></span>
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto" data-testid="main-content">
          {error ? <div className="p-8 text-sm text-[#17181c]">Couldn't load your workspace. Refresh to retry.</div> : loading || holdWorkspace ? (
            <div className="flex h-full flex-col items-center justify-center gap-4 p-8" data-testid="workspace-loading">
              <PostryLogo variant="icon" tone="light" size={36} decorative />
              <div className="h-2 w-40 animate-pulse rounded bg-[#e4e1ee]" />
            </div>
          ) : (
            <motion.div key={loc.pathname} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }} className="h-full min-h-0">
              <Outlet />
            </motion.div>
          )}
        </main>
      </div>
      <CommandPalette open={cmdOpen} setOpen={setCmdOpen} />
      <UpgradeDialog />
      <AssistantDrawer />
    </div>
  );
}
