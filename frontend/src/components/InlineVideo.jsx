import { useEffect, useRef, useState } from "react";
import HlsImport from "hls.js";
import { Film, Play } from "lucide-react";
import { claimPlayback, releasePlayback } from "@/lib/videoPlayback";
import { cn } from "@/lib/utils";

const Hls = HlsImport?.default || HlsImport;

export function isHlsUrl(url = "") {
  const u = String(url).toLowerCase().split("?")[0];
  return u.endsWith(".m3u8") || u.includes("/playlist");
}

const PROXY_HOSTS = new Set([
  "video.bsky.app",
  "cdn.bsky.app",
  "video.twimg.com",
  "pbs.twimg.com",
  "abs.twimg.com",
  "ton.twitter.com",
  "storage.googleapis.com",
  "i.ytimg.com",
  "img.youtube.com",
]);
const PROXY_SUFFIXES = [
  ".bsky.app",
  ".twimg.com",
  ".twitter.com",
  ".x.com",
  ".ytimg.com",
  ".ggpht.com",
  ".googleusercontent.com",
  ".fbcdn.net",
  ".facebook.com",
  ".cdninstagram.com",
  ".threads.net",
  ".threads.com",
  ".licdn.com",
  ".tiktokcdn.com",
  ".tiktokcdn-us.com",
  ".tiktokcdn-eu.com",
  ".tiktok.com",
  ".mastodon.social",
  ".mstdn.social",
];

export function isYoutubeEmbed(url = "") {
  const raw = String(url || "").toLowerCase();
  return raw.includes("youtube.com/embed/") || raw.includes("youtube.com/watch") || raw.includes("youtu.be/");
}

export function isTiktokEmbed(url = "") {
  const raw = String(url || "").toLowerCase();
  return raw.includes("tiktok.com/player/") || raw.includes("tiktok.com/embed/");
}

export function isImageLikeMedia(url = "") {
  const raw = String(url || "").toLowerCase().split("?")[0];
  return /\.(jpg|jpeg|png|webp|gif|image)$/.test(raw) || raw.includes("tiktokcdn") || raw.includes("/origin.image");
}

export function shouldProxyMedia(url = "") {
  try {
    const parsed = new URL(String(url || "").trim());
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return PROXY_HOSTS.has(host) || PROXY_SUFFIXES.some((suffix) => host.endsWith(suffix));
  } catch (_) {
    return false;
  }
}

/** Same-origin stream proxy so Bluesky HLS / X mp4 / network CDNs play inside Postry. */
export function mediaStreamUrl(url = "") {
  const raw = String(url || "").trim();
  if (!raw) return "";
  if (raw.startsWith("/api/viral/stream")) return raw;
  if (raw.startsWith("blob:") || raw.startsWith("data:")) return raw;
  if (!shouldProxyMedia(raw)) return raw;
  return `/api/viral/stream?url=${encodeURIComponent(raw)}`;
}

async function attachSource(video, original, hlsRef) {
  const url = mediaStreamUrl(original);
  if (!url) return false;

  if (hlsRef.current) {
    hlsRef.current.destroy();
    hlsRef.current = null;
  }
  video.removeAttribute("src");
  try { video.load(); } catch (_) { /* ignore */ }

  const useHls = isHlsUrl(original) || isHlsUrl(url);
  if (useHls) {
    if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = url;
      return true;
    }
    if (Hls?.isSupported?.()) {
      const hls = new Hls({
        enableWorker: false,
        lowLatencyMode: false,
        backBufferLength: 30,
      });
      hlsRef.current = hls;
      await new Promise((resolve, reject) => {
        hls.loadSource(url);
        hls.attachMedia(video);
        const onParsed = () => {
          hls.off(Hls.Events.MANIFEST_PARSED, onParsed);
          hls.off(Hls.Events.ERROR, onError);
          resolve();
        };
        const onError = (_event, data) => {
          if (!data?.fatal) return;
          hls.off(Hls.Events.MANIFEST_PARSED, onParsed);
          hls.off(Hls.Events.ERROR, onError);
          reject(new Error("Couldn’t play this video here."));
        };
        hls.on(Hls.Events.MANIFEST_PARSED, onParsed);
        hls.on(Hls.Events.ERROR, onError);
      });
      return true;
    }
    throw new Error("This browser can’t play streamed video.");
  }

  video.src = url;
  return true;
}

export default function InlineVideo({
  src,
  poster,
  className,
  autoPlay = false,
  controls = true,
  preload = "metadata",
  overlayPlay = false,
  fit = false,
  "data-testid": testId = "inline-video",
}) {
  const videoRef = useRef(null);
  const hlsRef = useRef(null);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    const original = (src || "").trim();
    setError("");
    setReady(false);
    setPlaying(false);
    if (!video || !original) return undefined;

    let cancelled = false;
    (async () => {
      try {
        await attachSource(video, original, hlsRef);
        if (!cancelled) setReady(true);
        if (!cancelled && autoPlay && !overlayPlay) {
          claimPlayback(video);
          await video.play();
          if (!cancelled) setPlaying(true);
        }
      } catch (err) {
        if (!cancelled) setError(err?.message || "Couldn’t play this video here.");
      }
    })();

    const onPlay = () => {
      claimPlayback(video);
      setPlaying(true);
      setError("");
    };
    const onPause = () => {
      setPlaying(false);
      releasePlayback(video);
    };
    const onEnded = () => {
      setPlaying(false);
      releasePlayback(video);
    };
    const onError = () => {
      if (video.getAttribute("src") || hlsRef.current) setError("Couldn’t play this video here.");
    };

    video.addEventListener("play", onPlay);
    video.addEventListener("pause", onPause);
    video.addEventListener("ended", onEnded);
    video.addEventListener("error", onError);

    return () => {
      cancelled = true;
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("ended", onEnded);
      video.removeEventListener("error", onError);
      releasePlayback(video);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      video.removeAttribute("src");
      try { video.load(); } catch (_) { /* ignore */ }
    };
  }, [src, autoPlay, overlayPlay]);

  const startPlayback = async (event) => {
    event?.preventDefault?.();
    event?.stopPropagation?.();
    const video = videoRef.current;
    if (!video) return;
    setError("");
    try {
      if (!ready) await attachSource(video, src, hlsRef);
      claimPlayback(video);
      await video.play();
      setPlaying(true);
      setReady(true);
    } catch (err) {
      setError(err?.message || "Couldn’t play this video here.");
    }
  };

  if (!src) {
    return (
      <div className={cn("grid place-items-center bg-black text-white/70", className)} data-testid={`${testId}-empty`}>
        <Film className="h-6 w-6" />
      </div>
    );
  }

  return (
    <div
      className={cn(
        "relative overflow-hidden bg-black",
        fit && "aspect-video w-full",
        className,
      )}
    >
      <video
        ref={videoRef}
        poster={poster || undefined}
        controls={controls && (!overlayPlay || playing)}
        playsInline
        preload={preload}
        className={cn(
          "bg-black object-contain",
          fit ? "absolute inset-0 h-full w-full" : "h-full w-full",
        )}
        data-testid={testId}
      />
      {overlayPlay && !playing && !error && (
        <button
          type="button"
          onClick={startPlayback}
          className="absolute inset-0 z-10 grid place-items-center bg-black/20 transition-colors hover:bg-black/30"
          aria-label="Play video"
          data-testid={`${testId}-play`}
        >
          <span className="grid h-11 w-11 place-items-center rounded-full bg-black/55 text-white shadow-sm ring-1 ring-white/25">
            <Play className="ml-0.5 h-5 w-5 fill-current" />
          </span>
        </button>
      )}
      {error && (
        <div className="absolute inset-0 z-20 grid place-items-center bg-black/70 px-4 text-center text-sm text-white" data-testid={`${testId}-error`}>
          {error}
        </div>
      )}
    </div>
  );
}
