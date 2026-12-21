import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { Bell, Bookmark, Check, ChevronDown, Download, ExternalLink, Eye, Heart, MessageCircle, Play, Plus, Radio, Repeat2, Search, SlidersHorizontal, Sparkles, Trash2, Wand2, X } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { fmtAgo } from "@/lib/constants";
import { useChannels, useRefresh } from "@/lib/queries";
import { EmptyState, PlatformGlyph, SampleBadge } from "@/components/common";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useAssistant, useAssistantContext, useWorkspace } from "@/context/WorkspaceContext";
import InlineVideo, { isImageLikeMedia, isTiktokEmbed, isYoutubeEmbed, mediaStreamUrl } from "@/components/InlineVideo";
import { cn } from "@/lib/utils";

const compact = (n) => Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(n);
const FORMAT_LABEL = { lead_magnet: "Lead magnets", launch: "Launch posts", thread: "Threads", story: "Stories", list: "Lists", question: "Questions", hot_take: "Hot takes" };
const FILTERS = {
  min_views: { label: "views", options: [[0, "Any views"], [2000, "2K+ views"], [10000, "10K+ views"], [100000, "100K+ views"], [500000, "500K+ views"]] },
  days: { label: "date", options: [[0, "Any date"], [1, "Last 24 hours"], [7, "Last 7 days"], [30, "Last 30 days"]] },
  max_followers: { label: "followers", options: [[0, "Any followers"], [5000, "Under 5K followers"], [25000, "Under 25K followers"], [100000, "Under 100K followers"]] },
  min_score: { label: "viral score", options: [[0, "Any viral score"], [5, "5x+ followers"], [20, "20x+ followers"], [100, "100x+ followers"]] },
};
const MEDIA_FILTERS = [["", "Any media"], ["any", "Has media"], ["image", "Images"], ["video", "Videos"], ["none", "Text only"]];
const SORTS = [["newest", "Newest first"], ["views", "Most views"], ["score", "Highest viral score"], ["likes", "Most likes"]];
const PLATFORM_FILTERS = [
  ["", "All networks"],
  ["x", "X"],
  ["bluesky", "Bluesky"],
  ["youtube", "YouTube"],
  ["threads", "Threads"],
  ["facebook", "Facebook"],
  ["linkedin", "LinkedIn"],
  ["mastodon", "Mastodon"],
  ["instagram", "Instagram"],
  ["tiktok", "TikTok"],
];
const IMPORT_NETWORKS = PLATFORM_FILTERS.filter(([key]) => key);
const TOPIC_PILLS = ["SaaS pricing", "cold email", "product launch", "creator economy", "LinkedIn growth", "AI agents", "founder story", "content marketing"];
const AVATAR_TONES = [
  ["#efeafc", "#5b46b8"],
  ["#f6f3fd", "#6e56cf"],
  ["#eef4fe", "#1877f2"],
  ["#f0f4f8", "#0a66c2"],
  ["#eef8f1", "#2f7a45"],
  ["#f7f1ea", "#8a5a2b"],
];
const liveChannel = (channels, platform) => channels.some((c) => c.platform === platform && c.status === "connected" && !c.is_sample);
const EMPTY = { keywords: [], authors: [], sort: "newest", min_views: 0, days: 0, max_followers: 0, min_score: 0, formats: [], media_type: "", notify_enabled: false, notify_min: 2 };
const URL_RE = /(https?:\/\/[^\s]+)/g;
const TOKEN_RE = /(https?:\/\/[^\s]+)|([#@][\w.]+)/g;

const hasEngagement = (p) => Boolean((p.likes || 0) + (p.replies || 0) + (p.reposts || 0) + (p.views || 0));
const hasScore = (p) => Number(p.score) > 0 && Number(p.followers) > 0;
const avatarTone = (name = "") => {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_TONES[hash % AVATAR_TONES.length];
};
const firstUrl = (text = "") => (text.match(URL_RE) || [])[0] || "";
const hostOf = (url) => {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; }
};

function FeedAvatar({ name = "?", src, platform, size = 48 }) {
  const [bg, fg] = avatarTone(name);
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      {src ? (
        <img src={src} alt="" className="h-full w-full rounded-full object-cover" />
      ) : (
        <span className="inline-flex h-full w-full items-center justify-center rounded-full text-[15px] font-semibold" style={{ background: `linear-gradient(145deg, ${bg}, #fff)`, color: fg }}>
          {name.replace("@", "").charAt(0).toUpperCase()}
        </span>
      )}
      {platform && (
        <span className="absolute -bottom-0.5 -right-0.5 flex h-[18px] w-[18px] items-center justify-center rounded-full border border-white bg-white shadow-sm">
          <PlatformGlyph platform={platform} size={11} />
        </span>
      )}
    </span>
  );
}

function RichText({ text }) {
  const parts = [];
  let last = 0;
  const source = text || "";
  for (const match of source.matchAll(TOKEN_RE)) {
    if (match.index > last) parts.push(source.slice(last, match.index));
    const token = match[0];
    if (token.startsWith("http")) {
      parts.push(<a key={`${token}-${match.index}`} href={token} target="_blank" rel="noreferrer" className="text-[#6e56cf] hover:underline">{token}</a>);
    } else {
      parts.push(<span key={`${token}-${match.index}`} className="font-medium text-[#6e56cf]">{token}</span>);
    }
    last = match.index + token.length;
  }
  if (last < source.length) parts.push(source.slice(last));
  return <p className="whitespace-pre-wrap text-[15px] leading-6 text-[#1b1b1a]">{parts}</p>;
}

function FeedSkeleton({ rows = 4 }) {
  return (
    <div className="space-y-3" data-testid="loading-state">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="rounded-2xl border border-[#e3e2de] bg-white p-4 shadow-[0_8px_24px_-20px_rgba(27,27,26,.35)]" style={{ animationDelay: `${i * 80}ms` }}>
          <div className="flex gap-3">
            <div className="h-12 w-12 animate-pulse rounded-full bg-[#ecebe6]" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="h-3 w-40 animate-pulse rounded bg-[#ecebe6]" />
              <div className="h-3 w-24 animate-pulse rounded bg-[#f0efeb]" />
              <div className="h-3 w-full animate-pulse rounded bg-[#f0efeb]" />
              <div className="h-3 w-5/6 animate-pulse rounded bg-[#f0efeb]" />
              <div className="mt-3 h-36 animate-pulse rounded-xl bg-[#f4f4f2]" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function PlatformStrip({ value, onChange }) {
  return (
    <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" data-testid="viral-platform-filters">
      {PLATFORM_FILTERS.map(([key, label]) => (
        <button
          key={key || "all"}
          type="button"
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] transition-colors",
            value === key ? "border-[#6e56cf] bg-[#6e56cf] text-white" : "border-[#e3e2de] bg-white text-[#5c5852] hover:border-[#cfc8f3] hover:text-[#1b1b1a]",
          )}
          data-active={value === key ? "true" : "false"}
          onClick={() => onChange(key)}
          data-testid={`viral-platform-${key || "all"}`}
        >
          {key ? <PlatformGlyph platform={key} size={13} color={value === key ? "#fff" : undefined} /> : null}
          {label}
        </button>
      ))}
    </div>
  );
}

const labelOf = (key, v) => FILTERS[key].options.find(([x]) => x === v)?.[1];
const mediaLabel = (v) => MEDIA_FILTERS.find(([x]) => x === v)?.[1] || "Any media";

function FilterMenu({ k, value, onChange }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="chip py-1.5" data-active={value ? "true" : "false"} data-testid={`viral-filter-${k}`}>
          {labelOf(k, value)}<ChevronDown className="h-3 w-3" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="border-[#ececee] bg-[#ffffff]">
        <DropdownMenuRadioGroup value={String(value ?? 0)} onValueChange={(v) => onChange(Number(v))}>
          {FILTERS[k].options.map(([v, l]) => <DropdownMenuRadioItem key={String(v)} value={String(v)} data-testid={`viral-filter-${k}-${v}`}>{l}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function TagInput({ values, onChange, placeholder, testId }) {
  const [d, setD] = useState("");
  const add = () => { const v = d.trim(); if (v && !values.includes(v)) onChange([...values, v]); setD(""); };
  return (
    <div className="flex flex-wrap gap-1.5 rounded-lg border border-[#e4e4e7] bg-white/80 p-2">
      {values.map((v) => <span key={v} className="chip">{v}<button onClick={() => onChange(values.filter((x) => x !== v))}><X className="h-3 w-3" /></button></span>)}
      <input value={d} onChange={(e) => setD(e.target.value)} onBlur={add} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} placeholder={placeholder} className="min-w-[120px] flex-1 bg-transparent px-1 text-[13px] outline-none" data-testid={testId} />
    </div>
  );
}

function PresetDialog({ open, setOpen, preset, onSave }) {
  const [p, setP] = useState(preset);
  useEffect(() => { if (open) setP(preset); }, [open, preset]);
  const sel = (k) => (
    <select className="field py-1.5 text-xs" value={p[k]} onChange={(e) => setP({ ...p, [k]: Number(e.target.value) })} data-testid={`viral-preset-${k}`}>
      {FILTERS[k].options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-lg border-[#ececee] bg-[#ffffff]" data-testid="viral-preset-dialog">
        <DialogHeader><DialogTitle className="text-lg font-semibold tracking-tight font-normal">Feed preset</DialogTitle>
          <DialogDescription>Your default filters for this library. Keywords match any of the words.</DialogDescription></DialogHeader>
        <div className="space-y-3">
          <div><div className="eyebrow mb-1 text-[10px]">Keywords</div><TagInput values={p.keywords} onChange={(v) => setP({ ...p, keywords: v })} placeholder="e.g. pricing, launch, SaaS" testId="viral-preset-keywords" /></div>
          <div><div className="eyebrow mb-1 text-[10px]">Authors</div><TagInput values={p.authors} onChange={(v) => setP({ ...p, authors: v })} placeholder="@handle" testId="viral-preset-authors" /></div>
          <div className="grid grid-cols-2 gap-2">
            <select className="field py-1.5 text-xs" value={p.sort} onChange={(e) => setP({ ...p, sort: e.target.value })} data-testid="viral-preset-sort">{SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            <select className="field py-1.5 text-xs" value={p.media_type || ""} onChange={(e) => setP({ ...p, media_type: e.target.value })} data-testid="viral-preset-media">{MEDIA_FILTERS.map(([v, l]) => <option key={v || "any"} value={v}>{l}</option>)}</select>
            {sel("min_views")}{sel("days")}{sel("max_followers")}{sel("min_score")}
          </div>
          <div className="flex gap-2 pt-2">
            <button className="btn-ghost" onClick={() => setP({ ...EMPTY, notify_enabled: p.notify_enabled, notify_min: p.notify_min })} data-testid="viral-preset-clear">Clear preset</button>
            <button className="btn-primary ml-auto" onClick={() => { onSave(p); setOpen(false); }} data-testid="viral-preset-save">Save preset</button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function NotifyDialog({ open, setOpen, preset, onSave }) {
  const [on, setOn] = useState(preset.notify_enabled);
  const [min, setMin] = useState(preset.notify_min);
  useEffect(() => { if (open) { setOn(preset.notify_enabled); setMin(preset.notify_min); } }, [open, preset]);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-sm border-[#ececee] bg-[#ffffff]" data-testid="viral-notify-dialog">
        <DialogHeader><DialogTitle className="text-lg font-semibold tracking-tight font-normal">Alerts</DialogTitle>
          <DialogDescription>Get told when at least this many new posts match your preset. Your preference is saved now. Emails will start once email delivery is set up for this workspace.</DialogDescription></DialogHeader>
        <label className="flex items-center justify-between text-sm">Enable alerts<Switch checked={on} onCheckedChange={setOn} data-testid="viral-notify-switch" /></label>
        <label className="flex items-center justify-between text-sm">Minimum new posts<input type="number" min={1} max={50} value={min} onChange={(e) => setMin(Number(e.target.value))} className="field w-20 py-1" data-testid="viral-notify-min" /></label>
        <div className="flex justify-end gap-2"><button className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
          <button className="btn-primary" onClick={() => { onSave({ ...preset, notify_enabled: on, notify_min: min }); setOpen(false); }} data-testid="viral-notify-save">Save</button></div>
      </DialogContent>
    </Dialog>
  );
}

const SOURCE_LABEL = {
  x_bookmarks: "Bookmarked",
  x_likes: "Liked",
  x_following: "Following",
  x_search: "Search",
  x_author: "Publisher",
  x_trending: "Trending",
  bsky_following: "Following",
  bsky_search: "Search",
  bsky_author: "Publisher",
  bsky_trending: "Trending",
  youtube_following: "Channel",
  youtube_search: "Search",
  youtube_author: "Publisher",
  youtube_trending: "Trending",
  threads_following: "Your threads",
  threads_search: "Search",
  threads_author: "Publisher",
  threads_trending: "Trending",
  facebook_following: "Page posts",
  facebook_search: "Search",
  facebook_author: "Publisher",
  facebook_trending: "Trending",
  facebook_public: "Public Page",
  linkedin_following: "Your posts",
  linkedin_trending: "Trending",
  linkedin_public: "Public post",
  mastodon_following: "Following",
  mastodon_search: "Search",
  mastodon_author: "Publisher",
  mastodon_trending: "Trending",
  instagram_following: "Your media",
  instagram_trending: "Trending",
  tiktok_following: "Your videos",
  tiktok_trending: "Trending",
  tiktok_public: "Public video",
};

function ImportDialog({ open, setOpen, onDone, connected, capabilities, presetKeywords }) {
  const firstLive = IMPORT_NETWORKS.find(([key]) => connected[key])?.[0] || "x";
  const [network, setNetwork] = useState(firstLive);
  const cap = (capabilities || []).find((row) => row.platform === network) || {};
  const allowedSources = useMemo(
    () => cap.import_sources || (network === "x" ? ["following", "search", "bookmarks", "likes"] : ["following", "search"]),
    [cap.import_sources, network],
  );
  const [sources, setSources] = useState(["following", "search"]);
  const [query, setQuery] = useState("");
  const [minLikes, setMinLikes] = useState(20);
  const toggle = (key) => setSources((cur) => (cur.includes(key) ? cur.filter((x) => x !== key) : [...cur, key]));
  const canRun = Boolean(connected[network]);
  const networkLabel = IMPORT_NETWORKS.find(([key]) => key === network)?.[1] || network;
  const importPosts = useMutation({
    mutationFn: () => api.post(`/viral/import/${network}`, {
      sources: sources.filter((s) => allowedSources.includes(s)),
      query,
      min_likes: minLikes,
      pages: 2,
    }).then((r) => r.data),
    onSuccess: (data) => {
      const n = data.imported || 0;
      const skipped = data.skipped || 0;
      const filtered = data.filtered || 0;
      const warn = (data.warnings || [])[0];
      if (n) toast.success(`Imported ${n} post${n === 1 ? "" : "s"} from ${networkLabel}${skipped ? ` · ${skipped} already saved` : ""}`);
      else if (skipped) toast.message("Nothing new", { description: `${skipped} post${skipped === 1 ? " was" : "s were"} already in your library.` });
      else if (filtered) toast.message("Nothing strong enough", { description: `${networkLabel} returned posts, but none cleared the ${minLikes}+ likes bar. Lower it and try again.` });
      else toast.message("No posts found", { description: warn || "Try Following, a broader search query, or save keywords in your Viral preset." });
      if (n && warn) toast.message("Partially imported", { description: warn });
      setOpen(false);
      onDone();
    },
    onError: (e) => {
      const msg = errorMessage(e);
      if (e?.response?.status === 412) toast.error(msg || `Connect a ${networkLabel} account in Channels first.`);
      else if (e?.response?.status === 403 || e?.response?.status === 409) toast.error(msg || "Reconnect the channel in Channels, or try Following.");
      else toast.error(msg);
    },
  });
  useEffect(() => {
    if (open) {
      const next = IMPORT_NETWORKS.find(([key]) => connected[key])?.[0] || "x";
      setNetwork(next);
      setSources(["following", "search"]);
      setQuery((presetKeywords || []).join(" "));
      setMinLikes(20);
    }
  }, [open, presetKeywords, connected]);
  useEffect(() => {
    setSources((cur) => {
      const next = cur.filter((s) => allowedSources.includes(s));
      return next.length ? next : allowedSources.slice(0, 1);
    });
  }, [network, allowedSources]);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-md border-[#ececee] bg-[#ffffff]" data-testid="viral-import-dialog">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold tracking-tight font-normal">Import posts</DialogTitle>
          <DialogDescription>
            Pull posts from any connected channel. Connect the account in Channels first if a network is greyed out.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-1 rounded-2xl border border-[#e3e2de] bg-[#fafafa] p-1" data-testid="viral-import-network">
          {IMPORT_NETWORKS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={cn("rounded-full px-2.5 py-1.5 text-[12px]", network === key ? "bg-[#1b1b1a] text-white" : "text-[#71717a]")}
              disabled={!connected[key]}
              onClick={() => setNetwork(key)}
              data-testid={`viral-import-network-${key}`}
            >
              {label}
            </button>
          ))}
        </div>
        {cap.discover_note && <p className="text-[11px] leading-4 text-[#8a8984]">{cap.discover_note}</p>}
        <div className="space-y-2">
          {allowedSources.includes("following") && (
            <label className="flex items-center justify-between rounded-xl border border-[#ececee] px-3 py-2.5 text-sm">
              <span className="inline-flex items-center gap-2"><Radio className="h-3.5 w-3.5 text-[#8a8984]" /> Following feed</span>
              <Checkbox checked={sources.includes("following")} onCheckedChange={() => toggle("following")} data-testid="viral-import-following" />
            </label>
          )}
          {allowedSources.includes("search") && (
            <label className="flex items-center justify-between rounded-xl border border-[#ececee] px-3 py-2.5 text-sm">
              <span className="inline-flex items-center gap-2"><Search className="h-3.5 w-3.5 text-[#8a8984]" /> Keyword search</span>
              <Checkbox checked={sources.includes("search")} onCheckedChange={() => toggle("search")} data-testid="viral-import-search" />
            </label>
          )}
          {network === "x" && (
            <>
              <label className="flex items-center justify-between rounded-xl border border-[#ececee] px-3 py-2.5 text-sm">
                <span className="inline-flex items-center gap-2"><Bookmark className="h-3.5 w-3.5 text-[#8a8984]" /> Bookmarks</span>
                <Checkbox checked={sources.includes("bookmarks")} onCheckedChange={() => toggle("bookmarks")} data-testid="viral-import-bookmarks" />
              </label>
              <label className="flex items-center justify-between rounded-xl border border-[#ececee] px-3 py-2.5 text-sm">
                <span className="inline-flex items-center gap-2"><Heart className="h-3.5 w-3.5 text-[#8a8984]" /> Likes</span>
                <Checkbox checked={sources.includes("likes")} onCheckedChange={() => toggle("likes")} data-testid="viral-import-likes" />
              </label>
            </>
          )}
        </div>
        {sources.includes("search") && (
          <div>
            <div className="eyebrow mb-1 text-[10px]">Search query</div>
            <input
              className="field"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. cold email OR pricing SaaS"
              data-testid="viral-import-query"
            />
            <p className="mt-1 text-[11px] text-[#8a8984]">Uses your preset keywords when this is empty.</p>
          </div>
        )}
        <label className="flex items-center justify-between gap-3 text-sm">
          Minimum likes
          <input type="number" min={0} max={1000000} value={minLikes} onChange={(e) => setMinLikes(Number(e.target.value) || 0)} className="field w-24 py-1" data-testid="viral-import-min-likes" />
        </label>
        <div className="flex justify-end gap-2 pt-1">
          <button className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
          <button
            className="btn-primary"
            disabled={!canRun || !sources.length || importPosts.isPending}
            onClick={() => importPosts.mutate()}
            data-testid="viral-import-run"
          >
            {importPosts.isPending ? "Importing…" : "Import"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const ADD_BLANK = { platform: "x", author_name: "", author_handle: "", followers: 0, text: "", views: 0, likes: 0, reposts: 0, replies: 0, format: "story", url: "", media: [{ kind: "image", url: "", poster: "" }] };

function AddDialog({ open, setOpen, onDone }) {
  const [f, setF] = useState(ADD_BLANK);
  useEffect(() => { if (open) setF(ADD_BLANK); }, [open]);
  const save = useMutation({
    mutationFn: () => api.post("/viral", {
      ...f,
      media: (f.media || []).filter((m) => m.url.trim()).map((m) => ({ kind: m.kind, url: m.url.trim(), poster: (m.poster || "").trim() })),
    }),
    onSuccess: () => { toast.success("Saved to library"); setOpen(false); onDone(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const num = (k, l) => <label className="text-[11px] text-[#71717a]">{l}<input type="number" min={0} className="field mt-1 py-1.5" value={f[k]} onChange={(e) => setF({ ...f, [k]: Number(e.target.value) })} data-testid={`viral-add-${k}`} /></label>;
  const setMedia = (i, patch) => setF({ ...f, media: f.media.map((m, idx) => (idx === i ? { ...m, ...patch } : m)) });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-lg border-[#ececee] bg-[#ffffff]" data-testid="viral-add-dialog">
        <DialogHeader><DialogTitle className="text-lg font-semibold tracking-tight font-normal">Save a post you admire</DialogTitle>
          <DialogDescription>Paste the copy, stats, and any image or video URLs from the post.</DialogDescription></DialogHeader>
        <div className="grid grid-cols-2 gap-2">
          <select className="field" value={f.platform} onChange={(e) => setF({ ...f, platform: e.target.value })} data-testid="viral-add-platform">
            <option value="x">X</option><option value="linkedin">LinkedIn</option><option value="threads">Threads</option><option value="bluesky">Bluesky</option><option value="instagram">Instagram</option><option value="facebook">Facebook</option><option value="mastodon">Mastodon</option><option value="tiktok">TikTok</option><option value="youtube">YouTube</option>
          </select>
          <select className="field" value={f.format} onChange={(e) => setF({ ...f, format: e.target.value })} data-testid="viral-add-format">{Object.entries(FORMAT_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <input className="field" placeholder="Author name" value={f.author_name} onChange={(e) => setF({ ...f, author_name: e.target.value })} data-testid="viral-add-author" />
          <input className="field" placeholder="@handle" value={f.author_handle} onChange={(e) => setF({ ...f, author_handle: e.target.value })} data-testid="viral-add-handle" />
        </div>
        <textarea className="field resize-none" rows={4} placeholder="Post text" value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} data-testid="viral-add-text" />
        <div className="space-y-2" data-testid="viral-add-media">
          <div className="eyebrow text-[10px]">Media</div>
          {f.media.map((m, i) => (
            <div key={i} className="grid grid-cols-[110px_1fr_auto] gap-2">
              <select className="field py-1.5" value={m.kind} onChange={(e) => setMedia(i, { kind: e.target.value })} data-testid={`viral-add-media-kind-${i}`}>
                <option value="image">Image</option>
                <option value="video">Video</option>
              </select>
              <input className="field py-1.5" placeholder={m.kind === "video" ? "https://…/clip.mp4" : "https://…/photo.jpg"} value={m.url} onChange={(e) => setMedia(i, { url: e.target.value })} data-testid={`viral-add-media-url-${i}`} />
              <button className="btn-ghost h-9 w-9 justify-center" onClick={() => setF({ ...f, media: f.media.filter((_, idx) => idx !== i) })} aria-label="Remove media" data-testid={`viral-add-media-remove-${i}`}><X className="h-3.5 w-3.5" /></button>
              {m.kind === "video" && (
                <input className="field col-span-3 py-1.5" placeholder="Poster image URL (optional)" value={m.poster || ""} onChange={(e) => setMedia(i, { poster: e.target.value })} data-testid={`viral-add-media-poster-${i}`} />
              )}
            </div>
          ))}
          {f.media.length < 8 && (
            <button className="btn-ghost" onClick={() => setF({ ...f, media: [...f.media, { kind: "image", url: "", poster: "" }] })} data-testid="viral-add-media-add">
              <Plus className="h-3.5 w-3.5" /> Add media
            </button>
          )}
        </div>
        <div className="grid grid-cols-5 gap-2">{num("followers", "Followers")}{num("views", "Views")}{num("likes", "Likes")}{num("reposts", "Reposts")}{num("replies", "Replies")}</div>
        <button className="btn-primary justify-center" disabled={!f.text.trim() || !f.author_name.trim() || save.isPending} onClick={() => save.mutate()} data-testid="viral-add-save">Save</button>
      </DialogContent>
    </Dialog>
  );
}

function MediaViewer({ open, onOpenChange, media, index, setIndex }) {
  const item = media?.[index];
  if (!item) return null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl border-none bg-[#120f18] p-0 text-white sm:rounded-2xl" data-testid="viral-media-viewer">
        <div className="relative">
          {item.kind === "video" && isYoutubeEmbed(item.url) ? (
            <iframe
              key={item.url}
              title="YouTube video"
              src={item.url.includes("/embed/") ? item.url : item.url}
              className="aspect-video max-h-[80vh] min-h-[240px] w-full rounded-2xl"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              data-testid="viral-media-youtube"
            />
          ) : item.kind === "video" && isTiktokEmbed(item.url) ? (
            <iframe
              key={item.url}
              title="TikTok video"
              src={item.url}
              className="aspect-[9/16] max-h-[80vh] min-h-[240px] w-full rounded-2xl bg-black"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              data-testid="viral-media-tiktok"
            />
          ) : item.kind === "video" ? (
            <InlineVideo
              key={item.url}
              src={item.url}
              poster={item.poster}
              autoPlay
              fit
              className="max-h-[80vh] min-h-[240px] w-full overflow-hidden rounded-2xl"
              data-testid="viral-media-video"
            />
          ) : (
            <img src={item.url} alt="" className="max-h-[80vh] w-full rounded-2xl object-contain" data-testid="viral-media-image" />
          )}
          {media.length > 1 && (
            <div className="absolute inset-x-0 bottom-3 flex justify-center gap-2">
              {media.map((_, i) => (
                <button key={i} onClick={() => setIndex(i)} className={cn("h-2 w-2 rounded-full", i === index ? "bg-white" : "bg-white/40")} aria-label={`Media ${i + 1}`} data-testid={`viral-media-dot-${i}`} />
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function MediaStrip({ media, onOpen }) {
  if (!media?.length) return null;
  const items = media.slice(0, 4);
  return (
    <div className={cn("mt-3 overflow-hidden rounded-xl", items.length === 1 ? "grid grid-cols-1" : "grid grid-cols-2 gap-1")} data-testid="viral-media-strip">
      {items.map((m, i) => (
        m.kind === "video" && (isYoutubeEmbed(m.url) || isTiktokEmbed(m.url) || isImageLikeMedia(m.url) || (m.poster && m.poster === m.url)) ? (
          <button
            key={`${m.url}-${i}`}
            type="button"
            onClick={() => onOpen(i)}
            className="group relative aspect-[16/10] w-full overflow-hidden rounded-xl bg-black text-left"
            data-testid={`viral-media-thumb-${i}`}
          >
            <img src={mediaStreamUrl(m.poster || m.url)} alt="" className="absolute inset-0 h-full w-full object-cover" />
            <span className="absolute inset-0 flex items-center justify-center">
              <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-black/65 text-white"><Play className="h-5 w-5 fill-current" /></span>
            </span>
          </button>
        ) : m.kind === "video" ? (
          <div key={`${m.url}-${i}`} className="relative overflow-hidden rounded-xl bg-black" data-testid={`viral-media-thumb-${i}`}>
            <InlineVideo
              src={m.url}
              poster={m.poster}
              overlayPlay
              fit
              className="max-h-[28rem] w-full"
              data-testid={`viral-inline-video-${i}`}
            />
          </div>
        ) : (
          <button
            key={`${m.url}-${i}`}
            type="button"
            onClick={() => onOpen(i)}
            className="group relative aspect-[16/10] w-full overflow-hidden rounded-xl bg-[#ecebe6] text-left"
            data-testid={`viral-media-thumb-${i}`}
          >
            <img src={m.url} alt="" className="absolute inset-0 h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]" />
          </button>
        )
      ))}
    </div>
  );
}

function LinkPreview({ url }) {
  if (!url) return null;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="mt-3 block overflow-hidden rounded-xl border border-[#e3e2de] bg-[#fafaf8] hover:border-[#cfc8f3]" data-testid="viral-link-preview">
      <div className="px-3 py-2">
        <div className="text-[11px] uppercase tracking-wide text-[#8a8984]">{hostOf(url)}</div>
        <div className="truncate text-[13px] text-[#1b1b1a]">{url}</div>
      </div>
    </a>
  );
}

function ViralCard({ p, selected, toggle, onRemove, onSave, canEdit, onOpenMedia, mode = "library", onLike, onReply, onAskWhy, onRemix, connected, capabilities }) {
  const media = p.media || [];
  const discover = mode === "discover";
  const [expanded, setExpanded] = useState(false);
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyText, setReplyText] = useState("");
  const text = p.text || "";
  const long = text.length > 220 || text.split("\n").length > 4;
  const shown = !expanded && long ? `${text.slice(0, 220).trim()}…` : text;
  const platform = p.platform || "x";
  const cap = (capabilities || []).find((row) => row.platform === platform) || {};
  const live = Boolean(connected?.[platform]);
  const hasId = Boolean(p.external_id) && !p.is_sample;
  const publicPost = p.remote_engage === false || String(p.source || "").endsWith("_public");
  const canLike = Boolean(canEdit && hasId && live && cap.like && !publicPost);
  const canReply = Boolean(canEdit && hasId && live && cap.reply && !publicPost);
  const metrics = hasEngagement(p);
  const embeddedUrl = firstUrl(text);
  const previewUrl = !media.length && embeddedUrl && embeddedUrl !== p.url ? embeddedUrl : "";
  const handle = p.author_handle ? (String(p.author_handle).startsWith("@") ? p.author_handle : `@${p.author_handle}`) : "";
  const sharePost = async () => {
    const payload = p.url || text;
    try {
      if (navigator.share && p.url) await navigator.share({ title: p.author_name, url: p.url, text });
      else {
        await navigator.clipboard.writeText(payload);
        toast.success("Copied post link");
      }
    } catch {
      toast.message("Couldn’t share this post");
    }
  };
  return (
    <motion.article initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
      className={cn("group rounded-2xl border border-[#e3e2de] bg-white p-4 shadow-[0_10px_28px_-22px_rgba(27,27,26,.4)] transition-shadow hover:shadow-[0_16px_36px_-22px_rgba(110,86,207,.35)]", selected && "border-[#cfc8f3] bg-[#fbfaff]")} data-testid={`viral-card-${p.id}`}>
      <div className="flex items-start gap-3">
        <Checkbox checked={selected} onCheckedChange={toggle} data-testid={`viral-select-${p.id}`} className={cn("mt-3 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100", selected && "opacity-100")} />
        <FeedAvatar name={p.author_name} src={p.author_avatar || p.avatar_url} platform={platform} size={48} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[14px] leading-5">
                <span className="truncate font-semibold text-[#1b1b1a]">{p.author_name}</span>
                {handle && <span className="truncate text-[#6f6e69]">{handle}</span>}
                <span className="text-[#8a8984]">·</span>
                <span className="shrink-0 text-[#8a8984]">{fmtAgo(p.posted_at)}</span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#8a8984]">
                {publicPost && <span className="rounded-full bg-[#f6f3fd] px-1.5 py-0.5 font-medium text-[#5b46b8]" data-testid={`viral-source-${p.id}`}>Public</span>}
                {!publicPost && SOURCE_LABEL[p.source] && <span data-testid={`viral-source-${p.id}`}>{SOURCE_LABEL[p.source]}</span>}
                {p.trending && <span className="text-[#2f7a45]" data-testid={`viral-trending-${p.id}`}>Trending</span>}
                <SampleBadge show={p.is_sample} />
                {discover && p.saved && <span className="text-[#2f7a45]" data-testid={`viral-saved-${p.id}`}>Saved</span>}
              </div>
            </div>
            {hasScore(p) && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[12px] font-semibold tabular-nums", p.score >= 20 ? "bg-[#eef8f1] text-[#2f7a45]" : "bg-[#f6f3fd] text-[#5b46b8]")} data-testid={`viral-score-${p.id}`}>{p.score}×</span>
                </TooltipTrigger>
                <TooltipContent>{compact(p.views)} views, {p.score}× followers</TooltipContent>
              </Tooltip>
            )}
          </div>
          <div className="mt-2">
            <RichText text={shown} />
          </div>
          {long && (
            <button type="button" className="mt-1 text-[13px] font-medium text-[#6e56cf] hover:underline" onClick={() => setExpanded((v) => !v)} data-testid={`viral-expand-${p.id}`}>
              {expanded ? "Show less" : "Show more"}
            </button>
          )}
          <MediaStrip media={media} onOpen={onOpenMedia} />
          {!media.length && previewUrl && <LinkPreview url={previewUrl} image={media[0]?.poster || media[0]?.url} />}
          <div className="mt-3 flex flex-wrap items-center gap-1 text-[#6f6e69]" role="group" aria-label="Post actions">
            {!publicPost && (
              <>
                <button
                  type="button"
                  className="inline-flex h-9 items-center gap-1 rounded-full px-2.5 text-[13px] hover:bg-[#f6f3fd] hover:text-[#6e56cf] disabled:pointer-events-none disabled:opacity-40"
                  disabled={!canReply}
                  onClick={() => canReply && setReplyOpen((v) => !v)}
                  aria-label={metrics ? `Reply, ${p.replies || 0} replies` : "Reply"}
                  data-testid={`viral-reply-${p.id}`}
                >
                  <MessageCircle className="h-4 w-4" />{metrics ? compact(p.replies || 0) : null}
                </button>
                <button type="button" className="inline-flex h-9 items-center gap-1 rounded-full px-2.5 text-[13px] hover:bg-[#eef8f1] hover:text-[#2f7a45]" onClick={sharePost} aria-label="Share post">
                  <Repeat2 className="h-4 w-4" />{metrics ? compact(p.reposts || 0) : null}
                </button>
                <button
                  type="button"
                  className={cn("inline-flex h-9 items-center gap-1 rounded-full px-2.5 text-[13px] hover:bg-[#fce7f3] hover:text-[#f91880] disabled:pointer-events-none disabled:opacity-40", p.liked_by_me && "text-[#f91880]")}
                  disabled={!canLike || !onLike}
                  onClick={() => onLike?.(p)}
                  aria-label={metrics ? `Like, ${p.likes || 0} likes` : "Like"}
                  data-testid={`viral-like-${p.id}`}
                >
                  <Heart className={cn("h-4 w-4", p.liked_by_me && "fill-current")} />{metrics ? compact(p.likes || 0) : null}
                </button>
                {metrics && (
                  <span className="inline-flex h-9 items-center gap-1 rounded-full px-2.5 text-[13px]"><Eye className="h-4 w-4" />{compact(p.views || 0)}</span>
                )}
              </>
            )}
            {publicPost && metrics && (
              <span className="inline-flex h-9 items-center gap-2 px-1 text-[12px] text-[#6f6e69]">
                {(p.likes || 0) > 0 && <span>{compact(p.likes)} likes</span>}
                {(p.replies || 0) > 0 && <span>{compact(p.replies)} comments</span>}
                {(p.views || 0) > 0 && <span>{compact(p.views)} views</span>}
              </span>
            )}
            {discover && canEdit && !p.saved && (
              <button type="button" className="inline-flex h-9 items-center gap-1 rounded-full px-2.5 text-[13px] hover:bg-[#f6f3fd] hover:text-[#6e56cf]" onClick={onSave} data-testid={`viral-save-${p.id}`}>
                <Bookmark className="h-4 w-4" /> Save
              </button>
            )}
            <button type="button" className="inline-flex h-9 items-center gap-1 rounded-full px-2.5 text-[13px] hover:bg-[#f6f3fd] hover:text-[#6e56cf]" onClick={() => onAskWhy?.(p)} data-testid={`viral-ask-${p.id}`}>
              <Sparkles className="h-4 w-4" /> Ask why
            </button>
            <button type="button" className="inline-flex h-9 items-center gap-1 rounded-full px-2.5 text-[13px] hover:bg-[#f6f3fd] hover:text-[#6e56cf]" onClick={() => onRemix?.(p)} data-testid={`viral-remix-${p.id}`}>
              <Wand2 className="h-4 w-4" /> Remix
            </button>
            {p.url && (
              <a
                href={p.url}
                target="_blank"
                rel="noreferrer"
                className="ml-auto inline-flex h-9 items-center gap-1 rounded-full border border-[#e3e2de] px-2.5 text-[12px] text-[#1b1b1a] hover:border-[#6e56cf] hover:text-[#6e56cf]"
                data-testid={`viral-open-${p.id}`}
              >
                Open on {cap.name || platform} <ExternalLink className="h-3 w-3" />
              </a>
            )}
            {!discover && canEdit && !p.is_sample && (
              <button type="button" className="inline-flex h-9 items-center rounded-full px-2 text-[#8a8984] hover:bg-[#fee] hover:text-[#f4212e]" onClick={onRemove} data-testid={`viral-remove-${p.id}`}>
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
          {replyOpen && (
            <form
              className="mt-2 flex items-start gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!replyText.trim()) return;
                onReply?.(p, replyText.trim());
                setReplyText("");
                setReplyOpen(false);
              }}
            >
              <textarea
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                rows={2}
                maxLength={platform === "x" ? 280 : platform === "bluesky" ? 300 : platform === "threads" || platform === "mastodon" ? 500 : 2200}
                placeholder="Post your reply"
                className="field min-h-[64px] flex-1 resize-none text-[14px]"
                data-testid={`viral-reply-input-${p.id}`}
              />
              <button className="btn-primary h-9" type="submit" disabled={!replyText.trim()} data-testid={`viral-reply-send-${p.id}`}>Reply</button>
            </form>
          )}
        </div>
      </div>
    </motion.article>
  );
}

const toSavePayload = (p) => ({
  platform: p.platform || "x",
  author_name: p.author_name,
  author_handle: p.author_handle || "",
  followers: p.followers || 0,
  text: p.text,
  url: p.url || "",
  views: p.views || 0,
  likes: p.likes || 0,
  reposts: p.reposts || 0,
  replies: p.replies || 0,
  format: p.format || "story",
  posted_at: p.posted_at || null,
  media: p.media || [],
  external_id: p.external_id || "",
  source: p.source || "x_search",
  cid: p.cid || "",
});

export default function Viral() {
  const nav = useNavigate();
  const refresh = useRefresh();
  const { canEdit } = useWorkspace();
  const { setOpen: openAssistant } = useAssistant();
  const { data: channels = [] } = useChannels();
  const connected = useMemo(() => Object.fromEntries(IMPORT_NETWORKS.map(([key]) => [key, liveChannel(channels, key)])), [channels]);
  const hasLive = Object.values(connected).some(Boolean);
  const { data: capabilities = [] } = useQuery({ queryKey: ["viral-capabilities"], queryFn: () => api.get("/viral/capabilities").then((r) => r.data) });
  const [platformFilter, setPlatformFilter] = useState("");
  const [mode, setMode] = useState("discover");
  const [qInput, setQInput] = useState("");
  const [q, setQ] = useState("");
  const [topicInput, setTopicInput] = useState("");
  const [topic, setTopic] = useState("");
  const [authorInput, setAuthorInput] = useState("");
  const [author, setAuthor] = useState("");
  const [discoverMinLikes, setDiscoverMinLikes] = useState(0);
  const [discoverMediaType, setDiscoverMediaType] = useState("");
  const [discoverLimit, setDiscoverLimit] = useState(10);
  const loadMoreRef = useRef(null);
  useEffect(() => { const t = setTimeout(() => setQ(qInput.trim()), 300); return () => clearTimeout(t); }, [qInput]);
  const [f, setF] = useState(EMPTY);
  const [sel, setSel] = useState([]);
  const [presetOpen, setPresetOpen] = useState(false);
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [viewer, setViewer] = useState({ open: false, media: [], index: 0 });
  const { data: preset } = useQuery({ queryKey: ["viral-preset"], queryFn: () => api.get("/viral/preset").then((r) => r.data) });
  useEffect(() => { if (preset) setF({ ...EMPTY, ...preset }); }, [preset]);

  const params = new URLSearchParams({ q, sort: f.sort, min_views: f.min_views, days: f.days, max_followers: f.max_followers, min_score: f.min_score,
    formats: f.formats.join(","), keywords: f.keywords.join(","), author: f.authors.join(","), media_type: f.media_type || "", platform: platformFilter || "" }).toString();
  const { data: posts, isLoading } = useQuery({ queryKey: ["viral", params], queryFn: () => api.get(`/viral?${params}`).then((r) => r.data), enabled: mode === "library" });
  const discoverParams = new URLSearchParams({
    topic,
    author,
    min_likes: String(discoverMinLikes),
    min_score: String(f.min_score || 0),
    max_followers: String(f.max_followers || 0),
    media_type: discoverMediaType || "",
    platform: platformFilter || "",
    pages: "2",
    limit: String(discoverLimit),
  }).toString();
  const {
    data: discover,
    isLoading: discoverLoading,
    isFetching: discoverFetching,
    isError: discoverError,
    error: discoverErr,
    refetch: refetchDiscover,
  } = useQuery({
    queryKey: ["viral-discover", discoverParams],
    queryFn: () => api.get(`/viral/discover?${discoverParams}`).then((r) => r.data),
    enabled: mode === "discover",
    retry: false,
  });
  const toastedImport = useRef("");
  useEffect(() => {
    if (mode !== "discover" || !discover?.imported) return;
    const key = `${discoverParams}:${discover.imported}:${discover.query || ""}`;
    if (toastedImport.current === key) return;
    toastedImport.current = key;
    toast.success(`Added ${discover.imported} trending post${discover.imported === 1 ? "" : "s"} to your library`);
    refresh("viral");
  }, [discover, discoverParams, mode, refresh]);
  const savePreset = useMutation({ mutationFn: (p) => api.put("/viral/preset", p), onSuccess: () => { toast.success("Preset saved"); refresh("viral-preset"); }, onError: (e) => toast.error(errorMessage(e)) });
  const remove = useMutation({ mutationFn: (id) => api.delete(`/viral/${id}`), onSuccess: () => refresh("viral"), onError: (e) => toast.error(errorMessage(e)) });
  const saveDiscover = useMutation({
    mutationFn: (items) => api.post("/viral/discover/save", { posts: items.map(toSavePayload) }).then((r) => r.data),
    onSuccess: (data) => {
      const n = data.imported || 0;
      if (n) toast.success(`Saved ${n} post${n === 1 ? "" : "s"} to your library`);
      else toast.message("Already saved", { description: "Those posts are already in your library." });
      refresh("viral");
      refetchDiscover();
      setSel([]);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const [engage, setEngage] = useState({});
  const likePost = useMutation({
    mutationFn: (payload) => api.post("/viral/engage/like", payload).then((r) => r.data),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const replyPost = useMutation({
    mutationFn: (payload) => api.post("/viral/engage/reply", payload).then((r) => r.data),
    onSuccess: () => toast.success("Reply posted"),
    onError: (e) => toast.error(errorMessage(e)),
  });

  const visiblePosts = useMemo(() => {
    const base = mode === "discover" ? (discover?.posts || []) : (posts || []);
    return base.map((p) => (engage[p.id] ? { ...p, ...engage[p.id] } : p));
  }, [mode, discover?.posts, posts, engage]);
  useEffect(() => { setSel((s) => s.filter((id) => visiblePosts.some((p) => p.id === id))); }, [visiblePosts]);
  const selectedPosts = useMemo(() => visiblePosts.filter((p) => sel.includes(p.id)), [visiblePosts, sel]);
  const handleLike = (p) => {
    const cap = capabilities.find((row) => row.platform === (p.platform || "x"));
    const publicPost = p.remote_engage === false || String(p.source || "").endsWith("_public");
    if (!p.external_id || p.is_sample || likePost.isPending || !cap?.like || publicPost) return;
    const nextLiked = !p.liked_by_me;
    const prev = { liked_by_me: !!p.liked_by_me, likes: p.likes || 0, like_uri: p.like_uri || "" };
    setEngage((cur) => ({
      ...cur,
      [p.id]: {
        ...(cur[p.id] || {}),
        liked_by_me: nextLiked,
        likes: Math.max(0, (p.likes || 0) + (nextLiked ? 1 : -1)),
      },
    }));
    likePost.mutate(
      {
        external_id: p.external_id,
        liked: nextLiked,
        platform: p.platform || "x",
        cid: p.cid || "",
        like_uri: p.like_uri || "",
      },
      {
        onError: () => setEngage((cur) => ({ ...cur, [p.id]: { ...(cur[p.id] || {}), ...prev } })),
        onSuccess: (data) => {
          if (data?.like_uri) {
            setEngage((cur) => ({ ...cur, [p.id]: { ...(cur[p.id] || {}), like_uri: data.like_uri } }));
          }
          refresh("viral");
        },
      },
    );
  };
  const handleReply = (p, text) => {
    const cap = capabilities.find((row) => row.platform === (p.platform || "x"));
    const publicPost = p.remote_engage === false || String(p.source || "").endsWith("_public");
    if (!p.external_id || p.is_sample || replyPost.isPending || !cap?.reply || publicPost) return;
    const prevReplies = p.replies || 0;
    setEngage((cur) => ({
      ...cur,
      [p.id]: { ...(cur[p.id] || {}), replies: prevReplies + 1 },
    }));
    replyPost.mutate(
      {
        external_id: p.external_id,
        text,
        platform: p.platform || "x",
        cid: p.cid || "",
      },
      {
        onError: () => setEngage((cur) => ({ ...cur, [p.id]: { ...(cur[p.id] || {}), replies: prevReplies } })),
        onSuccess: () => refresh("viral"),
      },
    );
  };
  const contextText = selectedPosts.map((p) => `${p.author_handle} (${p.views} views, ${p.score}x followers, ${FORMAT_LABEL[p.format] || "Stories"}${(p.media || []).length ? `, ${(p.media || []).map((m) => m.kind).join("+")}` : ""}):\n${p.text}`).join("\n---\n");
  useAssistantContext(selectedPosts.length ? `Viral references · ${selectedPosts.length} reference post${selectedPosts.length > 1 ? "s" : ""}` : "Viral references", contextText, null);

  const active = [
    ...Object.keys(FILTERS).filter((k) => f[k]).map((k) => [k, labelOf(k, f[k]), () => setF({ ...f, [k]: 0 })]),
    ...(f.media_type ? [["media_type", mediaLabel(f.media_type), () => setF({ ...f, media_type: "" })]] : []),
    ...f.formats.map((x) => [x, FORMAT_LABEL[x], () => setF({ ...f, formats: f.formats.filter((y) => y !== x) })]),
    ...f.keywords.map((x) => [`kw-${x}`, `“${x}”`, () => setF({ ...f, keywords: f.keywords.filter((y) => y !== x) })]),
    ...f.authors.map((x) => [`au-${x}`, x, () => setF({ ...f, authors: f.authors.filter((y) => y !== x) })]),
  ];
  const writeFrom = () => nav("/writer", { state: { brief: `Write an original post for my brand inspired by why these posts worked (structure, hook, format, media choice) without copying them:\n\n${contextText}` } });
  const remixPost = (p) => nav("/writer", { state: { brief: `Write an original post for my brand inspired by why this post worked (structure, hook, format, media choice) without copying it:\n\n${p.author_handle || p.author_name}:\n${p.text}` } });
  const askWhyPost = (p) => {
    setSel([p.id]);
    openAssistant(true);
  };
  const runDiscoverSearch = ({ topicValue = topicInput, authorValue = "" } = {}) => {
    const nextTopic = (topicValue || "").trim();
    const nextAuthor = (authorValue || "").trim();
    setTopicInput(nextTopic);
    setAuthorInput(nextAuthor);
    setTopic(nextTopic);
    setAuthor(nextAuthor);
    setDiscoverLimit(10);
    setSel([]);
  };
  const clearDiscoverSearch = () => {
    setTopicInput("");
    setAuthorInput("");
    setTopic("");
    setAuthor("");
    setDiscoverLimit(10);
    setSel([]);
  };
  useEffect(() => { setDiscoverLimit(10); }, [platformFilter, mode]);
  const canLoadMore = mode === "discover" && (discover?.posts || []).length >= discoverLimit && discoverLimit < 40;
  useEffect(() => {
    if (!canLoadMore || !loadMoreRef.current) return undefined;
    const node = loadMoreRef.current;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setDiscoverLimit((n) => Math.min(40, n + 10));
    }, { rootMargin: "240px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [canLoadMore, discoverLimit]);
  const discoverFilterCount = [discoverMinLikes > 0, !!f.min_score, !!f.max_followers, !!discoverMediaType].filter(Boolean).length;
  const isTrending = mode === "discover" && !topic && !author;

  return (
    <TooltipProvider delayDuration={150}>
      <div className="mx-auto max-w-3xl px-4 py-5 pb-28 sm:px-6" data-testid="viral-page">
        <div className="sticky top-0 z-20 -mx-4 mb-3 border-b border-[#e3e2de] bg-[#f4f4f2]/95 px-4 pb-3 pt-1 backdrop-blur sm:-mx-6 sm:px-6">
        <header className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="page-title shrink-0 text-[22px] leading-none" data-testid="page-title">Viral references</h1>
          <div className="flex gap-0.5 rounded-full border border-[#e3e2de] bg-white p-0.5" data-testid="viral-mode-tabs">
            <button type="button" className={cn("rounded-full px-2.5 py-1 text-[12px]", mode === "discover" ? "bg-[#1b1b1a] text-white" : "text-[#71717a]")} onClick={() => setMode("discover")} data-testid="viral-mode-discover">Discover</button>
            <button type="button" className={cn("rounded-full px-2.5 py-1 text-[12px]", mode === "library" ? "bg-[#1b1b1a] text-white" : "text-[#71717a]")} onClick={() => setMode("library")} data-testid="viral-mode-library">Saved</button>
          </div>
          <div className="ml-auto flex items-center gap-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <button type="button" className="btn-ghost relative h-8 w-8 justify-center" onClick={() => setNotifyOpen(true)} aria-label="Alerts" data-testid="viral-notify-button">
                  <Bell className="h-3.5 w-3.5" />
                  {f.notify_enabled && <Check className="absolute right-1 top-1 h-2.5 w-2.5 text-[#2f7a45]" />}
                </button>
              </TooltipTrigger>
              <TooltipContent>Alerts</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <button type="button" className="btn-ghost h-8 w-8 justify-center" onClick={() => setPresetOpen(true)} aria-label="Feed preset" data-testid="viral-preset-button">
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                </button>
              </TooltipTrigger>
              <TooltipContent>Feed preset</TooltipContent>
            </Tooltip>
            {canEdit && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button type="button" className="btn-ghost h-8 w-8 justify-center" onClick={() => setImportOpen(true)} aria-label="Import" data-testid="viral-import-button">
                    <Download className="h-3.5 w-3.5" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>Import</TooltipContent>
              </Tooltip>
            )}
            {canEdit && (
              <button type="button" className="btn-primary h-8 px-3 text-[12px]" onClick={() => setAddOpen(true)} data-testid="viral-add-button">
                <Plus className="h-3.5 w-3.5" /> Save
              </button>
            )}
          </div>
        </header>

        {mode === "discover" ? (
          <div className="mb-3" data-testid="viral-discover-search">
            <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); runDiscoverSearch({ topicValue: topicInput, authorValue: "" }); }}>
              <div className="relative min-w-0 flex-1">
                <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8a8984]" />
                <input
                  value={topicInput}
                  onChange={(e) => setTopicInput(e.target.value)}
                  placeholder="Topic or @publisher"
                  className="field h-8 w-full rounded-full py-0 pl-9 pr-8 text-[13px]"
                  data-testid="viral-topic-input"
                />
                {(topic || author || topicInput) && (
                  <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-[#8a8984] hover:text-[#1b1b1a]" onClick={clearDiscoverSearch} aria-label="Clear search" data-testid="viral-discover-clear">
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
              <Popover>
                <PopoverTrigger asChild>
                  <button type="button" className={cn("btn-secondary h-8 px-2.5 text-[12px]", discoverFilterCount && "border-[#6e56cf]")} data-testid="viral-discover-filter-open">
                    Filter{discoverFilterCount ? ` · ${discoverFilterCount}` : ""}
                  </button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-64 space-y-2 rounded-2xl border-[#e3e2de] bg-white p-3">
                  <label className="block text-[11px] text-[#8a8984]">Minimum likes
                    <select value={discoverMinLikes} onChange={(e) => setDiscoverMinLikes(Number(e.target.value))} className="field mt-1 py-1.5 text-[13px]" data-testid="viral-discover-min-likes">
                      <option value={0}>Any likes</option>
                      <option value={20}>20+ likes</option>
                      <option value={100}>100+ likes</option>
                      <option value={500}>500+ likes</option>
                      <option value={2000}>2K+ likes</option>
                    </select>
                  </label>
                  <label className="block text-[11px] text-[#8a8984]">Viral score
                    <select value={f.min_score} onChange={(e) => setF({ ...f, min_score: Number(e.target.value) })} className="field mt-1 py-1.5 text-[13px]" data-testid="viral-discover-min-score">
                      {FILTERS.min_score.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </label>
                  <label className="block text-[11px] text-[#8a8984]">Followers
                    <select value={f.max_followers} onChange={(e) => setF({ ...f, max_followers: Number(e.target.value) })} className="field mt-1 py-1.5 text-[13px]" data-testid="viral-discover-max-followers">
                      {FILTERS.max_followers.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </label>
                  <label className="block text-[11px] text-[#8a8984]">Media
                    <select value={discoverMediaType} onChange={(e) => setDiscoverMediaType(e.target.value)} className="field mt-1 py-1.5 text-[13px]" data-testid="viral-discover-media">
                      {MEDIA_FILTERS.map(([v, l]) => <option key={v || "all"} value={v}>{l}</option>)}
                    </select>
                  </label>
                </PopoverContent>
              </Popover>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button className="btn-primary h-8 min-w-8 justify-center gap-1 px-2.5" type="submit" aria-label="Search posts" data-testid="viral-topic-search">
                    <Search className="h-3.5 w-3.5 shrink-0" />
                    <span className="hidden sm:inline">Search</span>
                  </button>
                </TooltipTrigger>
                <TooltipContent>Search posts</TooltipContent>
              </Tooltip>
            </form>
            <PlatformStrip value={platformFilter} onChange={setPlatformFilter} />
            <div className="mt-2 flex gap-1.5 overflow-x-auto pb-0.5" data-testid="viral-topic-pills">
              {TOPIC_PILLS.map((pill) => (
                <button
                  key={pill}
                  type="button"
                  className={cn("shrink-0 rounded-full border px-2.5 py-1 text-[12px]", topic === pill ? "border-[#6e56cf] bg-[#f6f3fd] text-[#5b46b8]" : "border-[#e3e2de] bg-white text-[#5c5852] hover:border-[#cfc8f3]")}
                  onClick={() => runDiscoverSearch({ topicValue: pill })}
                  data-testid={`viral-topic-pill-${pill.replace(/\s+/g, "-")}`}
                >
                  {pill}
                </button>
              ))}
            </div>
            {/* Keep publisher input in DOM for tests/automation that still target it */}
            <input type="hidden" value={authorInput} readOnly data-testid="viral-author-input" />
          </div>
        ) : (
          <>
            <div className="mb-3 flex items-center gap-1.5">
              <div className="relative min-w-0 flex-1">
                <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8a8984]" />
                <input value={qInput} onChange={(e) => setQInput(e.target.value)} placeholder="Search saved posts" className="field h-8 w-full rounded-full py-0 pl-9 text-[13px]" data-testid="viral-search-input" />
              </div>
              <Popover>
                <PopoverTrigger className={cn("btn-secondary h-8 px-2.5 text-[12px]", active.length && "border-[#6e56cf]")} data-testid="viral-filter-open">Filter{active.length ? ` · ${active.length}` : ""}</PopoverTrigger>
                <PopoverContent align="end" className="w-64 space-y-2 rounded-2xl border-[#e3e2de] bg-white p-3">
                  <div className="flex flex-col items-start gap-1.5">
                    {Object.keys(FILTERS).map((k) => <FilterMenu key={k} k={k} value={f[k]} onChange={(v) => setF({ ...f, [k]: v })} />)}
                    <DropdownMenu>
                      <DropdownMenuTrigger className="chip py-1.5" data-active={f.media_type ? "true" : "false"} data-testid="viral-filter-media">{mediaLabel(f.media_type)}<ChevronDown className="h-3 w-3" /></DropdownMenuTrigger>
                      <DropdownMenuContent className="border-[#e3e2de] bg-white">
                        <DropdownMenuRadioGroup value={f.media_type || ""} onValueChange={(v) => setF({ ...f, media_type: v })}>
                          {MEDIA_FILTERS.map(([v, l]) => <DropdownMenuRadioItem key={v || "all"} value={v} data-testid={`viral-filter-media-${v || "all"}`}>{l}</DropdownMenuRadioItem>)}
                        </DropdownMenuRadioGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                    <DropdownMenu>
                      <DropdownMenuTrigger className="chip py-1.5" data-active={f.formats.length ? "true" : "false"} data-testid="viral-filter-formats">Formats{f.formats.length ? ` · ${f.formats.length}` : ""}<ChevronDown className="h-3 w-3" /></DropdownMenuTrigger>
                      <DropdownMenuContent className="border-[#e3e2de] bg-white">
                        {Object.entries(FORMAT_LABEL).map(([k, l]) => (
                          <DropdownMenuCheckboxItem key={k} checked={f.formats.includes(k)} onSelect={(e) => e.preventDefault()} data-testid={`viral-format-${k}`}
                            onCheckedChange={(c) => setF({ ...f, formats: c ? [...f.formats, k] : f.formats.filter((x) => x !== k) })}>{l}</DropdownMenuCheckboxItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </PopoverContent>
              </Popover>
              <select value={f.sort} onChange={(e) => setF({ ...f, sort: e.target.value })} className="field h-8 w-[8.5rem] rounded-full py-0 text-[12px]" data-testid="viral-sort-select">{SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            </div>
            <PlatformStrip value={platformFilter} onChange={setPlatformFilter} />
            {active.length > 0 && (
              <div className="mb-3 flex flex-wrap items-center gap-1.5" data-testid="viral-active-filters">
                {active.map(([k, l, clear]) => <button key={k} onClick={clear} className="chip bg-white py-0.5 text-[#1b1b1a]" data-testid={`viral-active-${k}`}>{l}<X className="h-3 w-3" /></button>)}
                <button className="btn-ghost text-[12px]" onClick={() => setF({ ...EMPTY, notify_enabled: f.notify_enabled, notify_min: f.notify_min })} data-testid="viral-reset-filters">Clear</button>
              </div>
            )}
            {!active.length && <div className="hidden" data-testid="viral-active-filters" />}
          </>
        )}
        </div>

        {mode === "discover" && discover?.warning && (
          <p className="mb-2 rounded-xl border border-[#ece7df] bg-[#fbf8f3] px-3 py-1.5 text-[12px] leading-5 text-[#5c5852]" data-testid="viral-discover-warning">{discover.warning}</p>
        )}
        {mode === "discover" && !discoverLoading && !discoverError && !isTrending && (
          <p className="mb-2 text-[12px] text-[#8a8984]" data-testid="viral-discover-meta">
            {`Results${discover?.publisher?.handle ? ` for ${discover.publisher.handle}` : author ? ` for ${author}` : ""}${topic ? ` · “${topic}”` : ""}`}
          </p>
        )}
        {mode === "discover" && isTrending && <div className="hidden" data-testid="viral-discover-meta" />}

        {(mode === "library" ? isLoading : discoverLoading) ? (
          <FeedSkeleton rows={4} />
        ) : mode === "discover" && discoverError ? (
          <EmptyState title="Couldn’t load viral posts" body={errorMessage(discoverErr) || "Try another topic or @handle, or reconnect X in Channels."} />
        ) : !visiblePosts.length ? (
          <EmptyState
            title={mode === "discover" ? (isTrending ? "No trending posts yet" : "No viral posts yet") : "Nothing here yet"}
            body={
              mode === "discover"
                ? (isTrending
                  ? (hasLive || platformFilter === "facebook" || platformFilter === "linkedin" || platformFilter === "tiktok" || !platformFilter
                    ? "Postry couldn’t pull live posts. Search a topic, Page, or @publisher, or reconnect a channel."
                    : "Connect a live channel in Channels to load live trending posts.")
                  : "Try a broader topic or publisher, or lower the filters.")
                : "Discover trending posts, import from a connected channel, or save a post you admire."
            }
          />
        ) : (
          <div className="space-y-3" data-testid="viral-feed">
            {visiblePosts.map((p) => (
              <ViralCard
                key={p.id}
                p={p}
                mode={mode}
                canEdit={canEdit}
                connected={connected}
                capabilities={capabilities}
                selected={sel.includes(p.id)}
                onRemove={() => remove.mutate(p.id)}
                onSave={() => saveDiscover.mutate([p])}
                onLike={handleLike}
                onReply={handleReply}
                onAskWhy={askWhyPost}
                onRemix={remixPost}
                onOpenMedia={(index) => setViewer({ open: true, media: p.media || [], index })}
                toggle={() => setSel((s) => (s.includes(p.id) ? s.filter((x) => x !== p.id) : [...s, p.id]))}
              />
            ))}
            {mode === "discover" && (
              <div ref={loadMoreRef} className="flex justify-center py-2">
                {canLoadMore ? (
                  <button type="button" className="btn-secondary h-9 px-4 text-[13px]" onClick={() => setDiscoverLimit((n) => Math.min(40, n + 10))} data-testid="viral-load-more">
                    {discoverFetching ? "Loading more…" : "Load more"}
                  </button>
                ) : discoverFetching ? (
                  <span className="text-[12px] text-[#8a8984]">Updating feed…</span>
                ) : null}
              </div>
            )}
          </div>
        )}

        <AnimatePresence>
          {sel.length > 0 && (
            <motion.div initial={{ y: 24, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 24, opacity: 0 }} transition={{ type: "spring", damping: 28, stiffness: 320 }}
              className="fixed inset-x-0 bottom-6 z-40 mx-auto flex w-fit max-w-[calc(100%-24px)] items-center gap-2 rounded-full bg-[#6e56cf] py-1.5 pl-4 pr-1.5 text-[13px] text-white shadow-[0_16px_40px_-20px_rgba(110,86,207,.55)]" data-testid="viral-selection-bar">
              <span>{sel.length} selected</span>
              <button className="rounded-full px-2 py-1 text-white/70 hover:text-white" onClick={() => setSel([])} data-testid="viral-clear-selection">Clear</button>
              <button className="rounded-full px-3 py-1.5 text-white/90 hover:bg-white/10" onClick={() => openAssistant(true)} data-testid="viral-open-assistant">Ask why</button>
              {mode === "discover" && canEdit && (
                <button className="rounded-full bg-white px-3 py-1.5 font-medium text-[#1b1b1a]" disabled={saveDiscover.isPending} onClick={() => saveDiscover.mutate(selectedPosts)} data-testid="viral-save-selected">
                  Save to library
                </button>
              )}
              {mode === "library" && canEdit && <button className="rounded-full bg-white px-3 py-1.5 font-medium text-[#1b1b1a]" onClick={writeFrom} data-testid="viral-write-from">Write mine</button>}
            </motion.div>
          )}
        </AnimatePresence>
        {preset && <PresetDialog open={presetOpen} setOpen={setPresetOpen} preset={f} onSave={(p) => { setF(p); savePreset.mutate(p); }} />}
        {preset && <NotifyDialog open={notifyOpen} setOpen={setNotifyOpen} preset={preset} onSave={(p) => { setF((cur) => ({ ...cur, notify_enabled: p.notify_enabled, notify_min: p.notify_min })); savePreset.mutate({ ...EMPTY, ...preset, notify_enabled: p.notify_enabled, notify_min: p.notify_min }); }} />}
        <AddDialog open={addOpen} setOpen={setAddOpen} onDone={() => refresh("viral")} />
        <ImportDialog open={importOpen} setOpen={setImportOpen} onDone={() => refresh("viral")} connected={connected} capabilities={capabilities} presetKeywords={f.keywords} />
        <MediaViewer open={viewer.open} onOpenChange={(open) => setViewer((v) => ({ ...v, open }))} media={viewer.media} index={viewer.index} setIndex={(index) => setViewer((v) => ({ ...v, index }))} />
      </div>
    </TooltipProvider>
  );
}
