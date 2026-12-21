import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { FileText, Plus } from "lucide-react";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { api } from "@/lib/api";
import { NAV } from "@/components/shell/Sidebar";
import { useAssistant, useWorkspace } from "@/context/WorkspaceContext";

export function CommandPalette({ open, setOpen }) {
  const nav = useNavigate();
  const { setOpen: setAssistant } = useAssistant();
  const { isAdmin } = useWorkspace();
  const { data: drafts = [] } = useQuery({ queryKey: ["posts", "draft"], queryFn: () => api.get("/posts?status=draft").then((r) => r.data), enabled: open });

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen((o) => !o); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);

  const go = (to) => { setOpen(false); nav(to); };
  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput placeholder="Jump to a module, draft or action…" data-testid="cmd-k-input" />
      <CommandList>
        <CommandEmpty>No results.</CommandEmpty>
        <CommandGroup heading="Actions">
          <CommandItem onSelect={() => go("/studio")} data-testid="cmd-new-post"><Plus className="mr-2 h-4 w-4" />New post</CommandItem>
          <CommandItem onSelect={() => { setOpen(false); setAssistant(true); }} data-testid="cmd-open-assistant">Ask Postry</CommandItem>
          {isAdmin ? <CommandItem onSelect={() => go("/admin")} data-testid="cmd-nav-admin">Admin</CommandItem> : null}
        </CommandGroup>
        {NAV.map((g) => (
          <CommandGroup key={g.group} heading={g.group}>
            {g.items.map((it) => (
              <CommandItem key={it.to} onSelect={() => go(it.to)} data-testid={`cmd-nav-${it.id}`}><it.icon className="mr-2 h-4 w-4" />{it.label}</CommandItem>
            ))}
          </CommandGroup>
        ))}
        {drafts.length > 0 && (
          <CommandGroup heading="Drafts">
            {drafts.slice(0, 6).map((d) => (
              <CommandItem key={d.id} value={`draft ${d.caption}`} onSelect={() => go(`/studio?post=${d.id}`)}><FileText className="mr-2 h-4 w-4" /><span className="truncate">{d.caption || "Untitled draft"}</span></CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </CommandDialog>
  );
}
