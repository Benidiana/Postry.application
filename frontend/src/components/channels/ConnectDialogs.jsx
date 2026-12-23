import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Check, Copy, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { allowedRedirect } from "@/lib/redirect";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const CHANNEL_IDS = {
  blueskyDialog: "bluesky-connect-dialog",
  blueskyHandle: "bluesky-handle-input",
  blueskyPassword: "bluesky-password-input",
  blueskyError: "bluesky-connect-error",
  blueskySubmit: "bluesky-connect-submit",
  mastodonDialog: "mastodon-connect-dialog",
  mastodonInstance: "mastodon-instance-input",
  mastodonError: "mastodon-connect-error",
  mastodonSubmit: "mastodon-connect-submit",
};

const ACCOUNT_IDS = {
  blueskyDialog: "accounts-bluesky-dialog",
  blueskyHandle: "accounts-bluesky-handle",
  blueskyPassword: "accounts-bluesky-password",
  blueskyError: "accounts-bluesky-error",
  blueskySubmit: "accounts-bluesky-submit",
  mastodonDialog: "accounts-mastodon-dialog",
  mastodonInstance: "accounts-mastodon-instance",
  mastodonError: "accounts-mastodon-error",
  mastodonSubmit: "accounts-mastodon-submit",
};

export function connectDialogIds(surface = "channels") {
  return surface === "accounts" ? ACCOUNT_IDS : CHANNEL_IDS;
}

export function BlueskyDialog({ open, setOpen, onDone, ids = CHANNEL_IDS, title = "Connect Bluesky" }) {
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
      <DialogContent className="border-[#ececee] bg-[#ffffff]" data-testid={ids.blueskyDialog}>
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold tracking-tight font-normal">{title}</DialogTitle>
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
            <input className="field mt-1" placeholder="yourname.bsky.social" value={handle} onChange={(e) => setHandle(e.target.value)} autoComplete="username" data-testid={ids.blueskyHandle} />
          </label>
          <label className="block text-[12px] text-[#71717a]">
            App password
            <input className="field mt-1" type="password" placeholder="xxxx-xxxx-xxxx-xxxx" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" data-testid={ids.blueskyPassword} />
          </label>
          {error && <p className="rounded-md border border-[#f0d9d4] bg-[#fff7f5] px-3 py-2 text-[12px] leading-5 text-[#8a3b2d]" data-testid={ids.blueskyError}>{error}</p>}
          <button className="btn-primary w-full justify-center" type="submit" disabled={!handle.trim() || !pw.trim() || connect.isPending} data-testid={ids.blueskySubmit}>
            {connect.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Verify & connect
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function MastodonDialog({ open, setOpen, next = "", ids = CHANNEL_IDS }) {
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
      <DialogContent className="border-[#ececee] bg-[#ffffff]" data-testid={ids.mastodonDialog}>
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
            <input className="field mt-1" placeholder="mastodon.social" value={instance} onChange={(e) => setInstance(e.target.value)} data-testid={ids.mastodonInstance} />
          </label>
          {error && <p className="rounded-md border border-[#f0d9d4] bg-[#fff7f5] px-3 py-2 text-[12px] leading-5 text-[#8a3b2d]" data-testid={ids.mastodonError}>{error}</p>}
          <button className="btn-primary w-full justify-center" type="submit" disabled={!instance.trim() || connect.isPending} data-testid={ids.mastodonSubmit}>
            {connect.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Continue to Mastodon
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function SetupDialog({ platform, setPlatform }) {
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
        {platform?.key === "instagram" && (
          <ol className="list-decimal space-y-1.5 pl-4 text-xs leading-5 text-[#3f3f46]" data-testid="instagram-setup-steps">
            <li>In Meta for Developers, create a <strong>Business</strong> app, add <strong>Instagram</strong>, and open <strong>API setup with Instagram login</strong>.</li>
            <li>Copy the <strong>Instagram App ID</strong> and <strong>Instagram App Secret</strong> from that page — not the Meta App ID/Secret under App settings. Put them on Render as the two secrets above.</li>
            <li>Under <strong>Business login settings</strong>, add the callback URL below exactly as shown.</li>
            <li>The Instagram account must be <strong>Creator or Business</strong>. While the app has Standard Access, add it under <strong>App roles → Instagram Testers</strong>, then accept the invite in Instagram → Settings → Apps and websites → Tester invites.</li>
            <li>Redeploy on Render, then Connect here and sign in with that Instagram account. Serving other people's accounts needs Meta App Review (Advanced Access) and Business Verification.</li>
          </ol>
        )}
        <p className="text-xs text-[#71717a]">
          {platform?.key === "instagram"
            ? "Once connected, Postry can publish photos, reels and carousels and reply to comments. Instagram posts always need an image or video."
            : platform?.key === "youtube"
            ? "Once those are set, Postry can publish videos and Shorts, and reply to comments. Text and photo posts still need YouTube Studio."
            : platform?.publishing_supported
              ? `Once those are set, Postry can publish text to ${platform.name}.`
              : `Connecting stores the account securely. Publishing to ${platform?.name} lands after the channel is linked.`}
        </p>
      </DialogContent>
    </Dialog>
  );
}

export function startChannelOauth(platformKey, next = "") {
  return api.post(`/channels/${platformKey}/oauth/start`, null, next ? { params: { next } } : undefined).then((r) => r.data);
}
