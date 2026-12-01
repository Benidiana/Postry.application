import { useEffect, useRef, useState } from "react";
import Hls from "hls.js";
import { Film } from "lucide-react";
import { cn } from "@/lib/utils";

export function isHlsUrl(url = "") {
  const u = String(url).toLowerCase();
  return u.includes(".m3u8") || u.includes("/playlist");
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
    const url = (src || "").trim();
    setError("");
    if (!video || !url) return undefined;

    const cleanup = () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      video.removeAttribute("src");
      video.load();
    };

    cleanup();

    const onError = () => setError("Couldn’t play this video here.");
    video.addEventListener("error", onError);

    if (isHlsUrl(url)) {
      if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = url;
      } else if (Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
          backBufferLength: 30,
        });
        hlsRef.current = hls;
        hls.loadSource(url);
        hls.attachMedia(video);
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (data?.fatal) {
            setError("Couldn’t play this video here.");
            hls.destroy();
            hlsRef.current = null;
          }
        });
      } else {
        setError("This browser can’t play streamed video.");
      }
    } else {
      video.src = url;
    }

    if (autoPlay) {
      video.play().catch(() => {});
    }

    return () => {
      video.removeEventListener("error", onError);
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
        className="h-full max-h-inherit w-full bg-black object-contain"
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
