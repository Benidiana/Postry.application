import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { api } from "@/lib/api";
import { fmtAgo } from "@/lib/constants";
import { SampleBadge } from "@/components/common";

const KIND_DOT = { publishing: "#18181b", inbox: "#1b1b1a", community: "#52525b", system: "#71717a" };

export function NotificationsPopover() {
  const qc = useQueryClient();
  const nav = useNavigate();
  const { data } = useQuery({ queryKey: ["notifications"], queryFn: () => api.get("/notifications").then((r) => r.data), refetchInterval: 30000 });
  const readAll = useMutation({ mutationFn: () => api.post("/notifications/read-all"), onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }) });
  const open = async (n) => {
    if (!n.read) await api.post(`/notifications/${n.id}/read`);
    qc.invalidateQueries({ queryKey: ["notifications"] });
    if (n.link) nav(n.link);
  };
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button className="btn-ghost relative h-9 w-9 justify-center" data-testid="notifications-popover-trigger" aria-label="Notifications">
          <Bell className="h-4 w-4" />
          {data?.unread > 0 && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#71717a] ring-2 ring-[#ffffff]" data-testid="notifications-unread-dot" />}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[360px] border-[#ececee] bg-[#ffffff]/95 p-0 backdrop-blur-xl" data-testid="notifications-panel">
        <div className="flex items-center justify-between border-b border-[#ececee] px-4 py-3">
          <span className="text-[15px] font-semibold">Notifications</span>
          <button className="btn-ghost" onClick={() => readAll.mutate()} data-testid="notifications-read-all"><CheckCheck className="h-3.5 w-3.5" /> Mark all read</button>
        </div>
        <div className="max-h-[420px] overflow-y-auto">
          {!data?.items?.length && <p className="p-6 text-sm text-[#71717a]">You're all caught up.</p>}
          {data?.items?.map((n) => (
            <button key={n.id} onClick={() => open(n)} data-testid={`notification-item-${n.id}`}
              className="flex w-full gap-3 border-b border-[#f4f4f5] px-4 py-3 text-left transition-colors hover:bg-[#f4f4f5]/60">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: n.read ? "transparent" : KIND_DOT[n.kind] }} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-[13px] font-medium text-[#18181b]">{n.title} <SampleBadge show={n.is_sample} /></span>
                {n.body && <span className="mt-0.5 block truncate text-xs text-[#71717a]">{n.body}</span>}
              </span>
              <span className="font-mono text-[10px] text-[#a1a1aa]">{fmtAgo(n.created_at)}</span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
