import { useState } from "react";
import { Heart, MessageCircle, Repeat2, Send, ThumbsUp, Bookmark } from "lucide-react";
import { Avatar, MediaThumb, PlatformGlyph } from "@/components/common";
import { LIMITS } from "@/lib/constants";

const Fold = ({ text, at }) => {
  const [open, setOpen] = useState(false);
  if (!text) return <span className="text-[#a1a1aa]">Your caption will appear here…</span>;
  if (open || text.length <= at) return <span className="whitespace-pre-wrap">{text}</span>;
  return (
    <span className="whitespace-pre-wrap">
      {text.slice(0, at).trimEnd()}…{" "}
      <button className="font-medium text-[#71717a] hover:underline" onClick={() => setOpen(true)} data-testid="preview-see-more">see more</button>
    </span>
  );
};

const Media = ({ media, className }) =>
  media?.length ? <MediaThumb media={media[0]} className={className} /> : null;

export function PostPreview({ platform, text, media = [], author = { name: "Your brand", handle: "@yourbrand" } }) {
  const over = text.length > (LIMITS[platform] || 99999);
  const shell = "overflow-hidden rounded-xl border border-[#ececee] bg-white text-[13px] text-[#18181b]";

  if (platform === "instagram")
    return (
      <div className={shell} data-testid="preview-instagram">
        <div className="flex items-center gap-2 p-3"><Avatar name={author.name} size={28} /><span className="font-semibold">{author.handle?.replace("@", "")}</span></div>
        {media.length ? <Media media={media} className="aspect-square w-full" /> : <div className="flex aspect-square w-full items-center justify-center bg-[#f4f4f5] text-xs text-[#a1a1aa]">Instagram needs an image or video</div>}
        <div className="flex gap-3 p-3 pb-1"><Heart className="h-5 w-5" /><MessageCircle className="h-5 w-5" /><Send className="h-5 w-5" /><Bookmark className="ml-auto h-5 w-5" /></div>
        <div className="px-3 pb-3"><span className="font-semibold">{author.handle?.replace("@", "")} </span><Fold text={text} at={125} /></div>
      </div>
    );

  if (platform === "x" || platform === "bluesky" || platform === "threads")
    return (
      <div className={`${shell} flex gap-3 p-4`} data-testid={`preview-${platform}`}>
        <Avatar name={author.name} size={36} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5"><span className="font-semibold">{author.name}</span><span className="text-[#71717a]">{author.handle} · now</span><PlatformGlyph platform={platform} size={14} className="ml-auto" /></div>
          <div className="mt-1 whitespace-pre-wrap leading-relaxed">{text || <span className="text-[#a1a1aa]">What's happening?</span>}</div>
          <Media media={media} className="mt-3 aspect-video w-full rounded-xl" />
          <div className="mt-3 flex justify-between pr-8 text-[#71717a]"><MessageCircle className="h-4 w-4" /><Repeat2 className="h-4 w-4" /><Heart className="h-4 w-4" /></div>
        </div>
      </div>
    );

  return (
    <div className={shell} data-testid={`preview-${platform}`}>
      <div className="flex items-center gap-2.5 p-4 pb-2">
        <Avatar name={author.name} size={40} />
        <div><div className="font-semibold leading-tight">{author.name}</div><div className="text-[11px] text-[#71717a]">Now · Public</div></div>
        <PlatformGlyph platform={platform} size={16} className="ml-auto" />
      </div>
      <div className="px-4 pb-3 leading-relaxed"><Fold text={text} at={210} /></div>
      <Media media={media} className="aspect-[1.91/1] w-full" />
      <div className="flex justify-around border-t border-[#ececee] py-2 text-[12px] text-[#52525b]">
        <span className="flex items-center gap-1"><ThumbsUp className="h-4 w-4" />Like</span>
        <span className="flex items-center gap-1"><MessageCircle className="h-4 w-4" />Comment</span>
        <span className="flex items-center gap-1"><Repeat2 className="h-4 w-4" />Repost</span>
        <span className="flex items-center gap-1"><Send className="h-4 w-4" />Send</span>
      </div>
      {over && <div className="bg-[#f4f4f5] px-4 py-1.5 text-[11px] text-[#18181b]">Over the {LIMITS[platform]} character limit</div>}
    </div>
  );
}

export const CharGauge = ({ count, platform }) => {
  const limit = LIMITS[platform] || 3000;
  const pct = Math.min(1, count / limit);
  const over = count > limit;
  const r = 9, c = 2 * Math.PI * r;
  return (
    <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#71717a]" data-testid={`char-gauge-${platform}`}>
      <svg width="22" height="22" viewBox="0 0 22 22">
        <circle cx="11" cy="11" r={r} fill="none" stroke="#ececee" strokeWidth="2" />
        <circle cx="11" cy="11" r={r} fill="none" stroke={over ? "#18181b" : pct > 0.85 ? "#52525b" : "#71717a"} strokeWidth="2"
          strokeDasharray={c} strokeDashoffset={c * (1 - pct)} transform="rotate(-90 11 11)" style={{ transition: "stroke-dashoffset .25s ease" }} />
      </svg>
      <span className={over ? "text-[#18181b]" : ""}>{count}/{limit}</span>
    </span>
  );
};
