import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { Loader2, Pause, Play, Plug, RefreshCw, Unplug } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { fmtAgo, PLATFORM_META } from "@/lib/constants";
import { useChannels, usePlatforms, useRefresh } from "@/lib/queries";
import { LoadingRows, PageHeader, PlatformGlyph, SampleBadge, StatusPill } from "@/components/common";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useWorkspace } from "@/context/WorkspaceContext";
import { allowedRedirect } from "@/lib/redirect";

function BlueskyDialog({ open, setOpen, onDone }) {
  const [handle, setHandle] = useState("");
  const [pw, setPw] = useState("");
  const connect = useMutation({
    mutationFn: () => api.post("/channels/bluesky", { handle, app_password: pw }),
    onSuccess: () => { toast.success("Bluesky connected"); setOpen(false); setPw(""); onDone(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="border-[#ececee] bg-[#ffffff]" data-testid="bluesky-connect-dialog">
        <DialogHeader><DialogTitle className="text-lg font-semibold tracking-tight font-normal">Connect Bluesky</DialogTitle>
          <DialogDescription>Use an app password from Bluesky → Settings → App passwords. It's encrypted and stored only on the server.</DialogDescription></DialogHeader>
        <div className="space-y-3">
          <input className="field" placeholder="yourname.bsky.social" value={handle} onChange={(e) => setHandle(e.target.value)} data-testid="bluesky-handle-input" />
          <input className="field" type="password" placeholder="xxxx-xxxx-xxxx-xxxx" value={pw} onChange={(e) => setPw(e.target.value)} data-testid="bluesky-password-input" />
          <button className="btn-primary w-full justify-center" disabled={!handle || !pw || connect.isPending} onClick={() => connect.mutate()} data-testid="bluesky-connect-submit">
            {connect.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Verify & connect
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SetupDialog({ platform, setPlatform }) {
  return (
    <Dialog open={!!platform} onOpenChange={() => setPlatform(null)}>
      <DialogContent className="border-[#ececee] bg-[#ffffff]" data-testid="oauth-setup-dialog">
        <DialogHeader><DialogTitle className="text-lg font-semibold tracking-tight font-normal">{platform?.name} needs a developer app</DialogTitle>
          <DialogDescription>Postry connects through {platform?.name}'s official OAuth. Add these server secrets for your {platform?.name} developer app, then connect again.</DialogDescription></DialogHeader>
        <ul className="space-y-1.5">{platform?.required_env?.map((e) => <li key={e} className="rounded-md bg-[#f4f4f5] px-3 py-2 font-mono text-xs">{e}</li>)}</ul>
        {platform?.redirect_uri && <p className="text-xs text-[#3f3f46]">Set the callback URL in the developer portal to <span className="font-mono">{platform.redirect_uri}</span>.</p>}
        <p className="text-xs text-[#71717a]">{platform?.publishing_supported ? `Once those are set, Postry can publish text to ${platform.name}.` : `Until then, nothing is published to ${platform?.name}.`}</p>
      </DialogContent>
    </Dialog>
  );
}

export default function Channels() {
  const { data: channels, isLoading } = useChannels();
  const { data: platforms = [] } = usePlatforms();
  const { canEdit } = useWorkspace();
  const refresh = useRefresh();
  const [bsky, setBsky] = useState(false);
  const [setup, setSetup] = useState(null);
  const [params] = useSearchParams();
  useEffect(() => {
    if (params.get("oauth") === "connected") toast.success("Account connected");
    if (params.get("oauth") === "failed") toast.error("Connection was cancelled or failed");
  }, [params]);
  const done = () => refresh("channels", "overview");

  const start = useMutation({
    mutationFn: (p) => api.post(`/channels/${p.key}/oauth/start`).then((r) => r.data),
    onSuccess: (d) => {
      const next = allowedRedirect(d.url);
      if (!next) { toast.error("That sign-in link is not from a known network."); return; }
      window.location.assign(next);
    },
    onError: (e, p) => (e.response?.status === 412 ? setSetup({ ...p, redirect_uri: e.response.data?.detail?.redirect_uri }) : toast.error(errorMessage(e))),
  });
  const update = useMutation({ mutationFn: ({ id, status }) => api.patch(`/channels/${id}`, { status }), onSuccess: done, onError: (e) => toast.error(errorMessage(e)) });
  const sync = useMutation({ mutationFn: (id) => api.post(`/channels/${id}/sync`), onSuccess: () => { toast.success("Connection checked"); done(); } });
  const remove = useMutation({ mutationFn: (id) => api.delete(`/channels/${id}`), onSuccess: () => { toast.success("Channel disconnected"); done(); } });
  const connect = (p) => (p.connect === "app_password" ? setBsky(true) : start.mutate(p));

  return (
    <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8" data-testid="channels-page">
      <PageHeader eyebrow="Social Studio" title="Channels" description="Accounts this workspace publishes to and listens on. Tokens are encrypted on the server and never reach the browser." />
      <section className="mb-10">
        <div className="eyebrow mb-3">Connected accounts</div>
        {isLoading ? <LoadingRows /> : !channels?.length ? <p className="text-sm text-[#71717a]" data-testid="channels-empty">No accounts connected yet.</p> : (
          <div className="overflow-hidden rounded-xl border border-[#ececee] bg-white/80">
            {channels.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center gap-4 border-b border-[#f4f4f5] px-5 py-4 last:border-0" data-testid={`channel-row-${c.id}`}>
                <PlatformGlyph platform={c.platform} size={34} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-sm font-semibold">{c.display_name}<SampleBadge show={c.is_sample} /></div>
                  <div className="text-xs text-[#71717a]">{c.handle} · {PLATFORM_META[c.platform]?.name} · synced {fmtAgo(c.last_sync_at)} ago</div>
                  <div className="mt-1 flex flex-wrap gap-1">{c.permissions?.slice(0, 4).map((p) => <span key={p} className="rounded bg-[#f4f4f5] px-1.5 font-mono text-[9px] text-[#71717a]">{p}</span>)}</div>
                </div>
                <StatusPill status={c.status} testId={`channel-status-${c.id}`} />
                {canEdit && (
                  <div className="flex gap-1">
                    <button className="btn-ghost" onClick={() => sync.mutate(c.id)} data-testid={`channel-sync-${c.id}`}><RefreshCw className="h-3.5 w-3.5" /> Check</button>
                    {c.status === "paused"
                      ? <button className="btn-ghost" onClick={() => update.mutate({ id: c.id, status: "connected" })} data-testid={`channel-resume-${c.id}`}><Play className="h-3.5 w-3.5" /> Resume</button>
                      : <button className="btn-ghost" onClick={() => update.mutate({ id: c.id, status: "paused" })} data-testid={`channel-pause-${c.id}`}><Pause className="h-3.5 w-3.5" /> Pause</button>}
                    {(c.status === "needs_reconnect" || (c.platform === "x" && (!((c.permissions || []).includes("bookmark.read")) || !((c.permissions || []).includes("like.write"))))) && (
                      <button className="btn-secondary" onClick={() => connect(platforms.find((p) => p.key === c.platform))} data-testid={`channel-reconnect-${c.id}`}>Reconnect</button>
                    )}
                    <button className="btn-ghost text-[#18181b]" onClick={() => remove.mutate(c.id)} data-testid={`channel-disconnect-${c.id}`}><Unplug className="h-3.5 w-3.5" /></button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
      <section>
        <div className="eyebrow mb-3">Add a channel</div>
        <div className="grid gap-px overflow-hidden rounded-xl border border-[#ececee] bg-[#ececee] sm:grid-cols-2 lg:grid-cols-4">
          {platforms.map((p) => (
            <div key={p.key} className="flex flex-col gap-3 bg-[#ffffff] p-5" data-testid={`platform-card-${p.key}`}>
              <div className="flex items-center gap-2.5"><PlatformGlyph platform={p.key} size={26} /><span className="text-sm font-semibold">{p.name}</span></div>
              <p className="text-[11px] leading-relaxed text-[#71717a]">
                {p.publishing_supported
                  ? (p.configured || p.connect === "app_password" ? "Connected accounts can publish." : "Publishing is ready once the developer app is added.")
                  : (p.configured ? "Official OAuth ready." : "Needs your developer app credentials.")}
                {" "}{p.limit.toLocaleString()} chars{p.video_only ? " · video only" : p.media_required ? " · media required" : ""}.
              </p>
              <button className="btn-secondary mt-auto justify-center" disabled={!canEdit} onClick={() => connect(p)} data-testid={`connect-${p.key}-button`}>
                <Plug className="h-3.5 w-3.5" /> Connect
              </button>
            </div>
          ))}
        </div>
      </section>
      <BlueskyDialog open={bsky} setOpen={setBsky} onDone={done} />
      <SetupDialog platform={setup} setPlatform={setSetup} />
    </div>
  );
}
