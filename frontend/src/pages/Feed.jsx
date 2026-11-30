import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { Heart, MessageCircle, Repeat2 } from "lucide-react";
import { fmtDateTime } from "@/lib/constants";
import { useChannels, useMedia, usePosts } from "@/lib/queries";
import { EmptyState, LoadingRows, MediaThumb, PageHeader, PlatformGlyph, SampleBadge, StatusPill } from "@/components/common";

export default function Feed() {
  const [status, setStatus] = useState("published,scheduled,failed");
  const [channel, setChannel] = useState("");
  const { data: channels = [] } = useChannels();
  const { data: media = [] } = useMedia();
  const { data: posts, isLoading } = usePosts(new URLSearchParams({ status, channel_id: channel }).toString());
  const nav = useNavigate();
  const sorted = [...(posts || [])].sort((a, b) => (b.scheduled_at || "").localeCompare(a.scheduled_at || ""));

  return (
    <div className="mx-auto max-w-3xl px-5 py-8 sm:px-8" data-testid="feed-page">
      <PageHeader eyebrow="Social Studio" title="Social Feed" description="Everything your workspace has put out, and what's on the way." />
      <div className="mb-6 flex flex-wrap gap-2">
        {[["published,scheduled,failed", "Everything"], ["published", "Published"], ["scheduled", "Scheduled"], ["failed", "Failed"]].map(([k, l]) => (
          <button key={k} className="chip" data-active={status === k} onClick={() => setStatus(k)} data-testid={`feed-filter-${l.toLowerCase()}`}>{l}</button>
        ))}
        <select value={channel} onChange={(e) => setChannel(e.target.value)} className="field ml-auto w-48 py-1.5 text-xs" data-testid="feed-channel-filter">
          <option value="">All channels</option>{channels.map((c) => <option key={c.id} value={c.id}>{c.display_name} · {c.platform}</option>)}
        </select>
      </div>
      {isLoading ? <LoadingRows rows={4} /> : !sorted.length ? <EmptyState title="Your feed is quiet" body="Published and scheduled posts appear here." /> : (
        <div className="space-y-5">
          {sorted.map((p, i) => {
            const chs = p.channel_ids.map((id) => channels.find((c) => c.id === id)).filter(Boolean);
            const m = media.filter((x) => p.media_ids.includes(x.id));
            return (
              <motion.article key={p.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i * 0.04, 0.4) }}
                className="lumen-card overflow-hidden" data-testid={`feed-post-${p.id}`}>
                <div className="flex items-center gap-3 px-5 pt-4">
                  <div className="flex -space-x-1.5">{chs.map((c) => <PlatformGlyph key={c.id} platform={c.platform} size={26} className="ring-2 ring-white" />)}</div>
                  <div className="min-w-0 flex-1"><div className="truncate text-[13px] font-semibold">{chs.map((c) => c.display_name).filter((v, j, a) => a.indexOf(v) === j).join(", ")}</div>
                    <div className="font-mono text-[10px] text-[#a1a1aa]">{fmtDateTime(p.scheduled_at)}</div></div>
                  <SampleBadge show={p.is_sample} /><StatusPill status={p.status} />
                </div>
                <p className="whitespace-pre-wrap px-5 py-3 text-sm leading-relaxed text-[#18181b]">{p.caption}</p>
                {m.length > 0 && <MediaThumb media={m[0]} className="aspect-[16/9] w-full" />}
                {p.status === "failed" && <div className="mx-5 mb-3 rounded-md bg-[#f4f4f5] px-3 py-2 text-xs text-[#18181b]">{p.deliveries?.find((d) => d.error)?.error}</div>}
                <div className="flex items-center gap-5 border-t border-[#f4f4f5] px-5 py-2.5 text-xs text-[#71717a]">
                  {p.engagement ? (<>
                    <span className="flex items-center gap-1"><Heart className="h-3.5 w-3.5" />{p.engagement.likes}</span>
                    <span className="flex items-center gap-1"><MessageCircle className="h-3.5 w-3.5" />{p.engagement.comments}</span>
                    <span className="flex items-center gap-1"><Repeat2 className="h-3.5 w-3.5" />{p.engagement.shares}</span>
                  </>) : <span>{p.status === "published" ? "Engagement data not available for this channel" : "Not published yet"}</span>}
                  {p.status !== "published" && <button className="btn-ghost ml-auto" onClick={() => nav(`/studio?post=${p.id}`)} data-testid={`feed-edit-${p.id}`}>Open in Studio</button>}
                </div>
              </motion.article>
            );
          })}
        </div>
      )}
    </div>
  );
}
