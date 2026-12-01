import { useEffect, useRef, useState } from "react";
import HlsImport from "hls.js";
import { Film } from "lucide-react";
import { cn } from "@/lib/utils";

const Hls = HlsImport?.default || HlsImport;

export function isHlsUrl(url = "") {
  const u = String(url).toLowerCase().split("?")[0];
  return u.endsWith(".m3u8") || u.includes("/playlist");
}

/** Same-origin stream proxy so Bluesky HLS / X mp4 play inside Postry. */
export function mediaStreamUrl(url = "") {
  const raw = String(url || "").trim();
  if (!raw) return "";
  if (raw.startsWith("/api/viral/stream")) return raw;
  if (raw.startsWith("blob:") || raw.startsWith("data:")) return raw;
  return `/api/viral/stream?url=${encodeURIComponent(raw)}`;
}

export default function InlineVideo({
  src,
  poster,
  className,
  autoPlay = false,
  controls = true,
  preload = "metadata",
  "data-testid": testId = "inline-video",
}) {
  const videoRef = useRef(null);
  const hlsRef = useRef(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const video = videoRef.current;
    const original = (src || "").trim();
    const url = mediaStreamUrl(original);
    setError("");
    if (!video || !url) return undefined;

    let cancelled = false;
    const cleanup = () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      video.removeAttribute("src");
      try { video.load(); } catch (_) { /* ignore */ }
    };

    cleanup();

    const onError = () => {
      if (!cancelled && video.getAttribute("src")) setError("Couldn’t play this video here.");
    };
    const onPlaying = () => { if (!cancelled) setError(""); };
    video.addEventListener("error", onError);
    video.addEventListener("playing", onPlaying);
    video.addEventListener("loadeddata", onPlaying);

    const useHls = isHlsUrl(original) || isHlsUrl(url);
    if (useHls) {
      if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = url;
      } else if (Hls?.isSupported?.()) {
        const hls = new Hls({
          enableWorker: false,
          lowLatencyMode: false,
          backBufferLength: 30,
        });
        hlsRef.current = hls;
        hls.loadSource(url);
        hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (!cancelled && autoPlay) video.play().catch(() => {});
        });
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (!cancelled && data?.fatal) {
            setError("Couldn’t play this video here.");
            try { hls.destroy(); } catch (_) { /* ignore */ }
            hlsRef.current = null;
          }
        });
      } else {
        setError("This browser can’t play streamed video.");
      }
    } else {
      video.src = url;
    }

    if (autoPlay && !useHls) {
      video.play().catch(() => {});
    }

    return () => {
      cancelled = true;
      video.removeEventListener("error", onError);
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("loadeddata", onPlaying);
      cleanup();
    };
  }, [src, autoPlay]);

  if (!src) {
    return (
      <div className={cn("grid place-items-center bg-black text-white/70", className)} data-testid={`${testId}-empty`}>
        <Film className="h-6 w-6" />
      </div>
    );
  }

  return (
    <div className={cn("relative bg-black", className)}>
      <video
        ref={videoRef}
        poster={poster || undefined}
        controls={controls}
        playsInline
        preload={preload}
        className="h-full w-full bg-black object-contain"
        data-testid={testId}
      />
      {error && (
        <div className="absolute inset-0 grid place-items-center bg-black/70 px-4 text-center text-sm text-white" data-testid={`${testId}-error`}>
          {error}
        </div>
      )}
    </div>
  );
}
