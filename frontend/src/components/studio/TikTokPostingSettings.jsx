import { AlertCircle, Loader2 } from "lucide-react";
import { Avatar } from "@/components/common";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

export const PRIVACY_LABELS = {
  PUBLIC_TO_EVERYONE: "Everyone",
  MUTUAL_FOLLOW_FRIENDS: "Friends",
  FOLLOWER_OF_CREATOR: "Followers",
  SELF_ONLY: "Only me",
};

export function tiktokPublishErrors({ post, attached, creator, loading, error }) {
  const out = [];
  if (loading) out.push("Loading TikTok posting settings.");
  if (error) out.push(error);
  if (creator && creator.can_post === false) out.push(creator.posting_limit_message || "This TikTok account cannot post right now. Try again later.");
  if (!post.tiktok_post_mode) out.push("Choose Direct Post to TikTok or Send to TikTok Drafts.");
  const video = attached.find((m) => m.kind === "video");
  if (video && creator?.max_video_post_duration_sec && video.duration && video.duration > creator.max_video_post_duration_sec) {
    out.push(`This video is ${Math.round(video.duration)}s. TikTok allows up to ${creator.max_video_post_duration_sec}s for this account.`);
  }
  if (post.tiktok_post_mode === "direct") {
    if (!post.tiktok_privacy) out.push("Choose a TikTok privacy level before publishing.");
    if (post.tiktok_disclose_commercial && !post.tiktok_brand_organic && !post.tiktok_brand_content) {
      out.push("Indicate whether this content promotes yourself, a third party, or both.");
    }
    if (post.tiktok_brand_content && post.tiktok_privacy === "SELF_ONLY") {
      out.push("Branded content visibility cannot be set to private.");
    }
  }
  return out;
}

function Interaction({ id, label, checked, disabled, hint, onChange }) {
  return (
    <label className={cn("flex items-start gap-2 text-sm", disabled && "opacity-50")} title={hint || undefined}>
      <Checkbox
        checked={checked}
        disabled={disabled}
        onCheckedChange={(v) => onChange(!!v)}
        data-testid={id}
        className="mt-0.5"
      />
      <span>
        {label}
        {disabled && hint && <span className="mt-0.5 block text-xs text-[#71717a]">{hint}</span>}
      </span>
    </label>
  );
}

export default function TikTokPostingSettings({ post, setPost, creator, loading, error, locked, attached }) {
  const direct = post.tiktok_post_mode === "direct";
  const photoOnly = attached.length > 0 && !attached.some((m) => m.kind === "video");
  const brandedPrivate = !!post.tiktok_brand_content;
  const commercialMissing = post.tiktok_disclose_commercial && !post.tiktok_brand_organic && !post.tiktok_brand_content;
  const labelNote = post.tiktok_brand_content
    ? "Your photo/video will be labeled as 'Paid partnership'"
    : post.tiktok_brand_organic
      ? "Your photo/video will be labeled as 'Promotional content'"
      : "";

  const set = (patch) => setPost((p) => ({ ...p, ...patch }));

  return (
    <section className="lumen-card mt-4 space-y-4 p-4" data-testid="studio-tiktok-settings">
      <div>
        <div className="eyebrow mb-1 text-[10px]">TikTok</div>
        <h2 className="text-base font-semibold tracking-tight">TikTok Posting Settings</h2>
      </div>

      {loading && (
        <p className="flex items-center gap-2 text-sm text-[#71717a]" data-testid="studio-tiktok-creator-loading">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading creator info from TikTok…
        </p>
      )}
      {error && (
        <p className="flex items-start gap-2 text-sm text-[#8A4A24]" data-testid="studio-tiktok-creator-error">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {error}
        </p>
      )}
      {creator && (
        <div className="flex items-center gap-3" data-testid="studio-tiktok-creator">
          <Avatar name={creator.creator_nickname || creator.creator_username || "TikTok"} src={creator.creator_avatar_url} size={36} />
          <div>
            <div className="text-sm font-medium text-[#18181b]">{creator.creator_nickname || "TikTok creator"}</div>
            <div className="text-xs text-[#71717a]">
              {creator.creator_username ? `@${creator.creator_username}` : "Connected TikTok account"}
              {creator.max_video_post_duration_sec ? ` · max ${creator.max_video_post_duration_sec}s` : ""}
            </div>
          </div>
        </div>
      )}
      {creator?.can_post === false && (
        <p className="rounded-lg border border-[#e4e4e7] bg-[#f4f4f5]/70 p-3 text-xs text-[#8A4A24]" data-testid="studio-tiktok-cannot-post">
          {creator.posting_limit_message || "This TikTok account cannot post right now. Try again later."}
        </p>
      )}

      <fieldset className="space-y-2" disabled={locked}>
        <legend className="text-[12px] text-[#71717a]">Publish destination</legend>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="radio"
            name="tiktok-destination"
            checked={post.tiktok_post_mode === "direct"}
            onChange={() => set({ tiktok_post_mode: "direct" })}
            data-testid="studio-tiktok-mode-direct"
          />
          Direct Post to TikTok
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="radio"
            name="tiktok-destination"
            checked={post.tiktok_post_mode === "inbox"}
            onChange={() => set({ tiktok_post_mode: "inbox", tiktok_privacy: "" })}
            data-testid="studio-tiktok-mode-inbox"
          />
          Send to TikTok Drafts / Inbox
        </label>
      </fieldset>

      {direct && (
        <>
          <label className="block text-[12px] text-[#71717a]">
            Privacy level
            <select
              className="field mt-1 block max-w-xs"
              value={post.tiktok_privacy || ""}
              disabled={locked}
              onChange={(e) => set({ tiktok_privacy: e.target.value })}
              data-testid="studio-tiktok-privacy"
            >
              <option value="">Select who can watch</option>
              {(creator?.privacy_level_options || []).map((level) => {
                const blocked = brandedPrivate && level === "SELF_ONLY";
                return (
                  <option key={level} value={level} disabled={blocked} title={blocked ? "Branded content visibility cannot be set to private." : undefined}>
                    {PRIVACY_LABELS[level] || level}{blocked ? " (unavailable for branded content)" : ""}
                  </option>
                );
              })}
            </select>
          </label>
          {brandedPrivate && (
            <p className="text-xs text-[#71717a]" data-testid="studio-tiktok-branded-privacy-note">
              Branded content visibility cannot be set to private.
            </p>
          )}

          <div className="space-y-2">
            <div className="text-[12px] text-[#71717a]">Interactions</div>
            <Interaction
              id="studio-tiktok-allow-comment"
              label="Allow Comment"
              checked={!!post.tiktok_allow_comment}
              disabled={locked || !!creator?.comment_disabled}
              hint={creator?.comment_disabled ? "Comments are disabled in this TikTok account's settings." : ""}
              onChange={(v) => set({ tiktok_allow_comment: v })}
            />
            {!photoOnly && (
              <>
                <Interaction
                  id="studio-tiktok-allow-duet"
                  label="Allow Duet"
                  checked={!!post.tiktok_allow_duet}
                  disabled={locked || !!creator?.duet_disabled}
                  hint={creator?.duet_disabled ? "Duets are disabled in this TikTok account's settings." : ""}
                  onChange={(v) => set({ tiktok_allow_duet: v })}
                />
                <Interaction
                  id="studio-tiktok-allow-stitch"
                  label="Allow Stitch"
                  checked={!!post.tiktok_allow_stitch}
                  disabled={locked || !!creator?.stitch_disabled}
                  hint={creator?.stitch_disabled ? "Stitches are disabled in this TikTok account's settings." : ""}
                  onChange={(v) => set({ tiktok_allow_stitch: v })}
                />
              </>
            )}
          </div>

          <div className="space-y-2">
            <label className="flex items-center justify-between gap-3 text-sm">
              <span>Disclose commercial content</span>
              <Switch
                checked={!!post.tiktok_disclose_commercial}
                disabled={locked}
                onCheckedChange={(v) => set({
                  tiktok_disclose_commercial: !!v,
                  tiktok_brand_organic: v ? post.tiktok_brand_organic : false,
                  tiktok_brand_content: v ? post.tiktok_brand_content : false,
                })}
                data-testid="studio-tiktok-commercial-toggle"
              />
            </label>
            {post.tiktok_disclose_commercial && (
              <div className="space-y-2 rounded-lg border border-[#ececee] p-3" title={commercialMissing ? "You need to indicate if your content promotes yourself, a third party, or both." : undefined} data-testid="studio-tiktok-commercial-options">
                <label className="flex items-start gap-2 text-sm">
                  <Checkbox checked={!!post.tiktok_brand_organic} disabled={locked} onCheckedChange={(v) => set({ tiktok_brand_organic: !!v })} data-testid="studio-tiktok-your-brand" className="mt-0.5" />
                  <span>Your Brand<span className="mt-0.5 block text-xs text-[#71717a]">You are promoting yourself or your own business.</span></span>
                </label>
                <label className="flex items-start gap-2 text-sm">
                  <Checkbox
                    checked={!!post.tiktok_brand_content}
                    disabled={locked || post.tiktok_privacy === "SELF_ONLY"}
                    onCheckedChange={(v) => set({ tiktok_brand_content: !!v, tiktok_privacy: v && post.tiktok_privacy === "SELF_ONLY" ? "" : post.tiktok_privacy })}
                    data-testid="studio-tiktok-branded-content"
                    className="mt-0.5"
                  />
                  <span>
                    Branded Content
                    <span className="mt-0.5 block text-xs text-[#71717a]">You are promoting another brand or a third party.</span>
                    {post.tiktok_privacy === "SELF_ONLY" && <span className="mt-0.5 block text-xs text-[#8A4A24]">Branded content visibility cannot be set to private.</span>}
                  </span>
                </label>
                {labelNote && <p className="text-xs text-[#3f3f46]" data-testid="studio-tiktok-label-note">{labelNote}</p>}
                {commercialMissing && <p className="text-xs text-[#8A4A24]">You need to indicate if your content promotes yourself, a third party, or both.</p>}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}

export function TikTokConsent({ branded }) {
  return (
    <p className="text-xs leading-5 text-[#71717a]" data-testid="studio-tiktok-consent">
      By posting, you agree to TikTok&apos;s{" "}
      {branded ? (
        <>
          <a className="underline" href="https://www.tiktok.com/legal/page/global/bc-policy/en" target="_blank" rel="noreferrer">Branded Content Policy</a>
          {" "}and{" "}
        </>
      ) : null}
      <a className="underline" href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en" target="_blank" rel="noreferrer">Music Usage Confirmation</a>
    </p>
  );
}
