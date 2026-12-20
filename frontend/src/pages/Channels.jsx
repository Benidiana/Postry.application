import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { Check, Copy, Loader2, Pause, Play, Plug, RefreshCw, Unplug } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { fmtAgo, PLATFORM_META } from "@/lib/constants";
import { useChannels, usePlatforms, useRefresh } from "@/lib/queries";
import { LoadingRows, PageHeader, PlatformGlyph, SampleBadge, StatusPill } from "@/components/common";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useWorkspace } from "@/context/WorkspaceContext";
import { allowedRedirect } from "@/lib/redirect";
import { cn } from "@/lib/utils";

function BlueskyDialog({ open, setOpen, onDone }) {
  const [handle, setHandle] = useState("");
  const [pw, setPw] = useState("");
  const [error, setError] = useState("");
  const connect = useMutation({
    mutationFn: () => api.post("/channels/bluesky", { handle, app_password: pw }),
    onSuccess: () => { toast.success("Bluesky connected"); setOpen(false); setPw(""); setError(""); onDone(); },
    onError: (e) => {
      const msg = errorMessage(e, "Bluesky connection failed");
      setError(msg);
      toast.error(msg);
    },
  });
  return (
    <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) setError(""); }}>
      <DialogContent className="border-[#ececee] bg-[#ffffff]" data-testid="bluesky-connect-dialog">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold tracking-tight font-normal">Connect Bluesky</DialogTitle>
          <DialogDescription>
            Create an <strong>app password</strong> in Bluesky → Settings → Privacy and security → App passwords.
            Do not use your account password. Handles like <code>name</code> are expanded to <code>name.bsky.social</code>.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            connect.mutate();
          }}
        >
          <label className="block text-[12px] text-[#71717a]">
            Handle or email
            <input className="field mt-1" placeholder="yourname.bsky.social" value={handle} onChange={(e) => setHandle(e.target.value)} autoComplete="username" data-testid="bluesky-handle-input" />
          </label>
          <label className="block text-[12px] text-[#71717a]">
            App password
            <input className="field mt-1" type="password" placeholder="xxxx-xxxx-xxxx-xxxx" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" data-testid="bluesky-password-input" />
          </label>
          {error && <p className="rounded-md border border-[#f0d9d4] bg-[#fff7f5] px-3 py-2 text-[12px] leading-5 text-[#8a3b2d]" data-testid="bluesky-connect-error">{error}</p>}
          <button className="btn-primary w-full justify-center" type="submit" disabled={!handle.trim() || !pw.trim() || connect.isPending} data-testid="bluesky-connect-submit">
            {connect.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Verify & connect
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MastodonDialog({ open, setOpen, onDone, next = "" }) {
  const [instance, setInstance] = useState("mastodon.social");
  const [error, setError] = useState("");
  const connect = useMutation({
    mutationFn: () => api.post("/channels/mastodon/oauth/start", { instance }, next ? { params: { next } } : undefined).then((r) => r.data),
    onSuccess: (d) => {
      const href = allowedRedirect(d.url);
      if (!href) { setError("That sign-in link is not from a known network."); return; }
      window.location.assign(href);
    },
    onError: (e) => {
      const msg = errorMessage(e, "Mastodon connection failed");
      setError(msg);
      toast.error(msg);
    },
  });
  return (
    <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) setError(""); }}>
      <DialogContent className="border-[#ececee] bg-[#ffffff]" data-testid="mastodon-connect-dialog">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold tracking-tight font-normal">Connect Mastodon</DialogTitle>
          <DialogDescription>
            Enter your instance. Postry registers an app on that server and opens the official sign-in page. No developer keys are required.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            connect.mutate();
          }}
        >
          <label className="block text-[12px] text-[#71717a]">
            Instance
            <input className="field mt-1" placeholder="mastodon.social" value={instance} onChange={(e) => setInstance(e.target.value)} data-testid="mastodon-instance-input" />
          </label>
          {error && <p className="rounded-md border border-[#f0d9d4] bg-[#fff7f5] px-3 py-2 text-[12px] leading-5 text-[#8a3b2d]" data-testid="mastodon-connect-error">{error}</p>}
          <button className="btn-primary w-full justify-center" type="submit" disabled={!instance.trim() || connect.isPending} data-testid="mastodon-connect-submit">
            {connect.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Continue to Mastodon
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SetupDialog({ platform, setPlatform }) {
  const [copied, setCopied] = useState("");
  const copy = async (value, key) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      window.setTimeout(() => setCopied(""), 1500);
    } catch {
      toast.error("Couldn’t copy");
    }
  };
  return (
    <Dialog open={!!platform} onOpenChange={() => setPlatform(null)}>
      <DialogContent className="border-[#ececee] bg-[#ffffff]" data-testid="oauth-setup-dialog">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold tracking-tight font-normal">{platform?.name} needs a developer app</DialogTitle>
          <DialogDescription>
            Add these secrets on Render for your {platform?.name} developer app, set the callback URL below, redeploy, then connect again.
          </DialogDescription>
        </DialogHeader>
        <ul className="space-y-1.5">
          {platform?.required_env?.map((e) => (
            <li key={e} className="flex items-center justify-between gap-2 rounded-md bg-[#f4f4f5] px-3 py-2 font-mono text-xs">
              <span>{e}</span>
              <button type="button" className="btn-ghost h-7 px-2" onClick={() => copy(e, e)} data-testid={`copy-env-${e}`}>
                {copied === e ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </li>
          ))}
        </ul>
        {platform?.redirect_uri && (
          <div className="space-y-1.5">
            <p className="text-xs text-[#3f3f46]">Callback URL</p>
            <div className="flex items-center gap-2 rounded-md bg-[#f4f4f5] px-3 py-2">
              <code className="flex-1 break-all font-mono text-[11px] text-[#18181b]" data-testid="oauth-redirect-uri">{platform.redirect_uri}</code>
              <button type="button" className="btn-ghost h-7 px-2" onClick={() => copy(platform.redirect_uri, "uri")} data-testid="copy-redirect-uri">
                {copied === "uri" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>
        )}
        <p className="text-xs text-[#71717a]">
          {platform?.key === "youtube"
            ? "Once those are set, Postry can publish videos and Shorts, and reply to comments. Text and photo posts still need YouTube Studio."
            : platform?.publishing_supported
              ? `Once those are set, Postry can publish text to ${platform.name}.`
              : `Connecting stores the account securely. Publishing to ${platform?.name} lands after the channel is linked.`}
        </p>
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
  const [masto, setMasto] = useState(false);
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
  const readyCount = platforms.filter((p) => p.configured || p.connect === "app_password" || p.connect === "mastodon").length;

  return (
    <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8" data-testid="channels-page">
      <PageHeader
        eyebrow="Social Studio"
        title="Channels"
        description="Connect the accounts this workspace publishes to. Tokens stay encrypted on the server."
      />
      <p className="mb-8 text-[13px] text-[#71717a]" data-testid="channels-ready-hint">
        {readyCount} of {platforms.length || 0} networks are ready to connect
        {readyCount < (platforms.length || 0) ? " — the rest need developer app secrets on Render first." : "."}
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
            const ready = p.configured || p.connect === "app_password";
            return (
              <div key={p.key} className="flex flex-col gap-3 bg-[#ffffff] p-5" data-testid={`platform-card-${p.key}`}>
                <div className="flex items-center gap-2.5">
                  <PlatformGlyph platform={p.key} size={26} />
                  <span className="text-sm font-semibold">{p.name}</span>
                  <span className={cn("ml-auto rounded-full px-2 py-0.5 text-[10px] font-medium", ready ? "bg-[#e7f3ea] text-[#2f7a45]" : "bg-[#f4f4f5] text-[#71717a]")}>
                    {ready ? "Ready" : "Needs developer keys in Render"}
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed text-[#71717a]">
                  {p.connect === "app_password"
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
                  <button className="btn-secondary flex-1 justify-center" disabled={!canEdit || start.isPending} onClick={() => connect(p)} data-testid={`connect-${p.key}-button`}>
                    <Plug className="h-3.5 w-3.5" /> {ready ? "Connect" : "Set up"}
                  </button>
                  {!ready && p.redirect_uri && (
                    <button className="btn-ghost" disabled={!canEdit} onClick={() => setSetup(p)} data-testid={`setup-${p.key}-button`}>Details</button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
      <BlueskyDialog open={bsky} setOpen={setBsky} onDone={done} />
      <MastodonDialog open={masto} setOpen={setMasto} onDone={done} />
      <SetupDialog platform={setup} setPlatform={setSetup} />
    </div>
  );
}
