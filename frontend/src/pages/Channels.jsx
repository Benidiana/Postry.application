import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { Pause, Play, Plug, RefreshCw, Unplug } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { fmtAgo, PLATFORM_META } from "@/lib/constants";
import { useChannels, usePlatforms, useRefresh } from "@/lib/queries";
import { LoadingRows, PageHeader, PlatformGlyph, SampleBadge, StatusPill } from "@/components/common";
import { BlueskyDialog, MastodonDialog, SetupDialog, startChannelOauth } from "@/components/channels/ConnectDialogs";
import { useWorkspace } from "@/context/WorkspaceContext";
import { allowedRedirect } from "@/lib/redirect";
import { cn } from "@/lib/utils";

export default function Channels() {
  const { data: channels, isLoading } = useChannels();
  const { data: platforms = [] } = usePlatforms();
  const { canEdit } = useWorkspace();
  const refresh = useRefresh();
  const [bsky, setBsky] = useState(false);
  const [masto, setMasto] = useState(false);
  const [setup, setSetup] = useState(null);
  const [params] = useSearchParams();
  useEffect(() => {
    if (params.get("oauth") === "connected") toast.success("Account connected");
    if (params.get("oauth") === "failed") toast.error("Connection was cancelled or failed");
  }, [params]);
  const done = () => refresh("channels", "overview");

  const start = useMutation({
    mutationFn: (p) => startChannelOauth(p.key),
    onSuccess: (d) => {
      const next = allowedRedirect(d.url);
      if (!next) { toast.error("That sign-in link is not from a known network."); return; }
      window.location.assign(next);
    },
    onError: (e, p) => {
      if (e.response?.status === 412) {
        const detail = e.response.data?.detail;
        setSetup({
          ...p,
          required_env: detail?.required_env || p.required_env,
          redirect_uri: detail?.redirect_uri || p.redirect_uri,
        });
        return;
      }
      toast.error(errorMessage(e));
    },
  });
  const update = useMutation({ mutationFn: ({ id, status }) => api.patch(`/channels/${id}`, { status }), onSuccess: done, onError: (e) => toast.error(errorMessage(e)) });
  const sync = useMutation({ mutationFn: (id) => api.post(`/channels/${id}/sync`), onSuccess: () => { toast.success("Connection checked"); done(); } });
  const remove = useMutation({ mutationFn: (id) => api.delete(`/channels/${id}`), onSuccess: () => { toast.success("Channel disconnected"); done(); } });
  const connect = (p) => (p.connect === "app_password" ? setBsky(true) : p.connect === "mastodon" ? setMasto(true) : start.mutate(p));
  const NOT_YET_AVAILABLE = new Set(["instagram", "tiktok"]);
  const readyCount = platforms.filter((p) => !NOT_YET_AVAILABLE.has(p.key) && (p.configured || p.connect === "app_password" || p.connect === "mastodon")).length;

  return (
    <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8" data-testid="channels-page">
      <PageHeader
        eyebrow="Social"
        title="Social connections"
        description="Connect, pause, and disconnect the social accounts this workspace publishes to. Tokens stay encrypted on the server."
      />
      <p className="mb-8 text-[13px] text-[#71717a]" data-testid="channels-ready-hint">
        {readyCount} networks are ready to connect. Instagram and TikTok are not yet available.
        {" "}Bluesky works with an app password right away. Mastodon works on any instance with no developer keys.
      </p>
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
          {platforms.map((p) => {
            const notYet = NOT_YET_AVAILABLE.has(p.key);
            const ready = !notYet && (p.configured || p.connect === "app_password" || p.connect === "mastodon");
            return (
              <div key={p.key} className="flex flex-col gap-3 bg-[#ffffff] p-5" data-testid={`platform-card-${p.key}`}>
                <div className="flex items-center gap-2.5">
                  <PlatformGlyph platform={p.key} size={26} />
                  <span className="text-sm font-semibold">{p.name}</span>
                  <span className={cn("ml-auto rounded-full px-2 py-0.5 text-[10px] font-medium", ready ? "bg-[#e7f3ea] text-[#2f7a45]" : "bg-[#f4f4f5] text-[#71717a]")}>
                    {notYet ? "Not yet available" : ready ? "Ready" : "Needs developer keys in Render"}
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed text-[#71717a]">
                  {notYet ? "Instagram and TikTok publishing is not yet available in Postry. We will announce it when it is live." : p.connect === "app_password"
                    ? "Connect with a Bluesky app password — no developer app required."
                    : p.connect === "mastodon"
                      ? "Enter your instance and sign in. No developer app required."
                    : ready
                      ? (p.publishing_supported ? "OAuth ready. Connected accounts can publish." : "OAuth ready. Connect the account to store tokens securely.")
                      : p.key === "youtube"
                        ? "YouTube OAuth credentials aren’t configured yet. Add YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET on Render."
                        : "Add the developer app secrets on Render, then connect."}
                  {" "}{p.limit.toLocaleString()} chars{p.video_only ? " · video only" : p.media_required ? " · media required" : ""}.
                </p>
                <div className="mt-auto flex gap-2">
                  <button className="btn-secondary flex-1 justify-center" disabled={!canEdit || start.isPending || notYet} onClick={() => connect(p)} data-testid={`connect-${p.key}-button`}>
                    <Plug className="h-3.5 w-3.5" /> {notYet ? "Not yet available" : ready ? "Connect" : "Set up"}
                  </button>
                  {!notYet && !ready && p.redirect_uri && (
                    <button className="btn-ghost" disabled={!canEdit} onClick={() => setSetup(p)} data-testid={`setup-${p.key}-button`}>Details</button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
      <BlueskyDialog open={bsky} setOpen={setBsky} onDone={done} />
      <MastodonDialog open={masto} setOpen={setMasto} />
      <SetupDialog platform={setup} setPlatform={setSetup} />
    </div>
  );
}
