import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { AlertTriangle, Film, ImageOff } from "lucide-react";
import { api } from "@/lib/api";
import { PLATFORM_META, STATUS_META } from "@/lib/constants";
import { cn } from "@/lib/utils";

export const PlatformGlyph = ({ platform, size = 20, className }) => {
  const m = PLATFORM_META[platform] || { mono: "?", color: "#78716C", name: platform };
  return (
    <span
      title={m.name}
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white", className)}
      style={{ width: size, height: size, background: m.color, fontSize: Math.max(8, size * 0.42) }}
    >
      {m.mono}
    </span>
  );
};

export const PlatformChip = ({ platform, active, onClick, testId }) => {
  const m = PLATFORM_META[platform];
  return (
    <button type="button" data-testid={testId} onClick={onClick} data-active={active ? "true" : "false"} className="chip">
      <PlatformGlyph platform={platform} size={14} /> {m?.name}
    </button>
  );
};

export const StatusPill = ({ status, className, testId }) => {
  const m = STATUS_META[status] || { label: status, cls: "bg-stone-100 text-stone-600 border-stone-200" };
  return (
    <span data-testid={testId} className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider", m.cls, className)}>
      {m.label}
    </span>
  );
};

export const SampleBadge = ({ show = true }) =>
  show ? (
    <span className="inline-flex items-center rounded border border-dashed border-[#D9CFC4] px-1.5 py-[1px] font-mono text-[9px] uppercase tracking-wider text-[#A8A29E]">
      sample
    </span>
  ) : null;

export const PageHeader = ({ eyebrow, title, children, description }) => (
  <motion.header
    initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
    className="flex flex-col gap-4 pb-6 md:flex-row md:items-end md:justify-between"
  >
    <div className="min-w-0">
      {eyebrow && <div className="eyebrow mb-2">{eyebrow}</div>}
      <h1 className="page-title" data-testid="page-title">{title}</h1>
      {description && <p className="mt-2 max-w-xl text-sm text-[#78716C]">{description}</p>}
    </div>
    {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
  </motion.header>
);

export const EmptyState = ({ icon: Icon, title, body, action, testId = "empty-state" }) => (
  <div data-testid={testId} className="flex flex-col items-start gap-3 rounded-xl border border-dashed border-[#E0D7CD] bg-white/50 p-8">
    {Icon && <Icon className="h-5 w-5 text-[#6b675f]" strokeWidth={1.5} />}
    <div>
      <div className="text-[15px] font-semibold text-[#1C1917]">{title}</div>
      {body && <p className="mt-1 max-w-md text-sm text-[#78716C]">{body}</p>}
    </div>
    {action}
  </div>
);

export const ErrorState = ({ error, onRetry }) => (
  <div data-testid="error-state" className="flex items-center gap-3 rounded-xl border border-[#F4CFC7] bg-[#FCEDEA]/60 p-4 text-sm text-[#8A3324]">
    <AlertTriangle className="h-4 w-4 shrink-0" />
    <span className="flex-1">{error?.response?.data?.detail?.toString?.() || error?.message || "Couldn't load this"}</span>
    {onRetry && <button className="btn-ghost" onClick={onRetry} data-testid="error-retry-button">Retry</button>}
  </div>
);

export const LoadingRows = ({ rows = 4, className }) => (
  <div className={cn("space-y-2", className)} data-testid="loading-state">
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="h-14 animate-pulse rounded-lg bg-[#f1efe9]" style={{ animationDelay: `${i * 90}ms` }} />
    ))}
  </div>
);

const blobCache = new Map();

export function useMediaUrl(media) {
  const [url, setUrl] = useState(media?.external_url || blobCache.get(media?.id) || "");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!media || media.external_url || blobCache.has(media.id)) {
      setUrl(media?.external_url || blobCache.get(media?.id) || "");
      return;
    }
    let alive = true;
    api.get(`/media/${media.id}/file`, { responseType: "blob" })
      .then((r) => {
        const u = URL.createObjectURL(r.data);
        blobCache.set(media.id, u);
        if (alive) setUrl(u);
      })
      .catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, [media]);
  return { url, failed };
}

export const MediaThumb = ({ media, className, controls = false }) => {
  const { url, failed } = useMediaUrl(media);
  if (!media) return null;
  if (failed) return <div className={cn("flex items-center justify-center bg-[#f1efe9]", className)}><ImageOff className="h-4 w-4 text-[#A8A29E]" /></div>;
  if (!url) return <div className={cn("animate-pulse bg-[#f1efe9]", className)} />;
  if (media.kind === "video")
    return controls ? <video src={url} controls className={cn("bg-black object-cover", className)} /> : (
      <div className={cn("relative bg-black", className)}>
        <video src={url} muted className="h-full w-full object-cover opacity-90" />
        <Film className="absolute bottom-2 left-2 h-4 w-4 text-white" />
      </div>
    );
  return <img src={url} alt={media.filename} className={cn("object-cover", className)} loading="lazy" />;
};

export const Avatar = ({ name = "?", src, size = 32 }) =>
  src ? <img src={src} alt={name} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} /> : (
    <span className="inline-flex shrink-0 items-center justify-center rounded-full bg-[#EBDDD8] font-serif text-[#6B3A42]" style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {name.replace("@", "").charAt(0).toUpperCase()}
    </span>
  );
