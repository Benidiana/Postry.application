export const PLATFORM_META = {
  linkedin: { name: "LinkedIn", mono: "in", color: "#0A66C2", chip: "bg-[#F0F4F8] text-[#0A66C2] border-[#D2E2F0]" },
  x: { name: "X", mono: "X", color: "#0F1419", chip: "bg-[#F3F4F6] text-[#0F1419] border-[#E5E7EB]" },
  instagram: { name: "Instagram", mono: "Ig", color: "#C13584", chip: "bg-[#FDF2F4] text-[#C13584] border-[#FAD2E1]" },
  facebook: { name: "Facebook", mono: "f", color: "#1877F2", chip: "bg-[#EEF4FE] text-[#1877F2] border-[#D3E3FC]" },
  threads: { name: "Threads", mono: "@", color: "#18181b", chip: "bg-[#F5F5F4] text-[#18181b] border-[#E7E5E4]" },
  bluesky: { name: "Bluesky", mono: "bs", color: "#0285FF", chip: "bg-[#EFF8FF] text-[#0285FF] border-[#BAE6FD]" },
  tiktok: { name: "TikTok", mono: "Tt", color: "#25262B", chip: "bg-[#F4F4F5] text-[#25262B] border-[#E4E4E7]" },
  youtube: { name: "YouTube", mono: "Yt", color: "#E62117", chip: "bg-[#FEF1F0] text-[#C4251C] border-[#FBD5D2]" },
  mastodon: { name: "Mastodon", mono: "m", color: "#6364FF", chip: "bg-[#F0F0FF] text-[#6364FF] border-[#D9DAFF]" },
};

export const LIMITS = { linkedin: 3000, x: 280, instagram: 2200, facebook: 63206, threads: 500, bluesky: 300, tiktok: 2200, youtube: 5000, mastodon: 500 };

export const STATUS_META = {
  draft: { label: "Draft", cls: "bg-[#f4f4f5] text-[#52525b] border-[#e4e4e7]" },
  pending_approval: { label: "In review", cls: "bg-[#f4f4f5] text-[#3f3f46] border-[#e4e4e7]" },
  scheduled: { label: "Scheduled", cls: "bg-[#e7f3ea] text-[#2f7a45] border-[#cfe3d4]" },
  publishing: { label: "Publishing", cls: "bg-[#f4f4f5] text-[#3f3f46] border-[#e4e4e7]" },
  published: { label: "Published", cls: "bg-[#e7f3ea] text-[#2f7a45] border-[#cfe3d4]" },
  failed: { label: "Failed", cls: "bg-[#f4f4f5] text-[#18181b] border-[#e4e4e7]" },
  sample: { label: "Sample", cls: "bg-[#f4f4f5] text-[#71717a] border-[#e4e4e7]" },
  connected: { label: "Connected", cls: "bg-[#e7f3ea] text-[#2f7a45] border-[#cfe3d4]" },
  paused: { label: "Paused", cls: "bg-[#f4f4f5] text-[#3f3f46] border-[#e4e4e7]" },
  needs_reconnect: { label: "Reconnect", cls: "bg-[#f4f4f5] text-[#18181b] border-[#e4e4e7]" },
  needs_reauth: { label: "Reconnect", cls: "bg-[#f4f4f5] text-[#18181b] border-[#e4e4e7]" },
  expired: { label: "Expired", cls: "bg-[#f4f4f5] text-[#18181b] border-[#e4e4e7]" },
  new: { label: "New", cls: "bg-[#e7f3ea] text-[#2f7a45] border-[#cfe3d4]" },
  replied: { label: "Replied", cls: "bg-[#e7f3ea] text-[#2f7a45] border-[#cfe3d4]" },
  hidden: { label: "Hidden", cls: "bg-[#f4f4f5] text-[#71717a] border-[#e4e4e7]" },
  flagged: { label: "Flagged", cls: "bg-[#f4f4f5] text-[#18181b] border-[#e4e4e7]" },
  resolved: { label: "Resolved", cls: "bg-[#e7f3ea] text-[#2f7a45] border-[#cfe3d4]" },
};

export const TONES = ["On-brand", "Warm", "Professional", "Witty", "Bold", "Reflective"];
export const FORMATS = ["Single post", "Story-led", "List", "Thread", "Question", "Announcement"];

export const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;

export const fmtDateTime = (iso) =>
  iso ? new Date(iso).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "Unscheduled";
export const fmtTime = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
export const fmtAgo = (iso) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
};

export const toLocalInput = (iso) => {
  const d = iso ? new Date(iso) : new Date(Date.now() + 3600e3);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const fromLocalInput = (v) => new Date(v).toISOString();
