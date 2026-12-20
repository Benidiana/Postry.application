import { useRef, useState } from "react";
import { Film, ImagePlus, Loader2, UploadCloud, X } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { MediaThumb } from "@/components/common";
import { cn } from "@/lib/utils";

const ACCEPT = "image/*,video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm";

export function formatBytes(size) {
  const n = Number(size) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDuration(seconds) {
  const n = Number(seconds);
  if (!Number.isFinite(n) || n <= 0) return "";
  const whole = Math.round(n);
  const m = Math.floor(whole / 60);
  const s = whole % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function readVideoDuration(file) {
  return new Promise((resolve) => {
    if (!file?.type?.startsWith("video/") && !/\.(mp4|mov|webm)$/i.test(file?.name || "")) {
      resolve(null);
      return;
    }
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) ? video.duration : null;
      URL.revokeObjectURL(url);
      resolve(duration);
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    video.src = url;
  });
}

function allowedFile(file) {
  const name = (file?.name || "").toLowerCase();
  const type = (file?.type || "").toLowerCase();
  if (type.startsWith("image/")) return true;
  if (type.startsWith("video/")) return true;
  return /\.(mp4|mov|webm|jpg|jpeg|png|webp|gif)$/.test(name);
}

export default function StudioMedia({ attached, locked, onAttach, onRemove, onOpenLibrary }) {
  const input = useRef(null);
  const replaceId = useRef(null);
  const [drag, setDrag] = useState(false);
  const [uploading, setUploading] = useState(false);

  const uploadFiles = async (list, { replace } = {}) => {
    const files = [...list].filter(allowedFile);
    if (!files.length) {
      toast.error("Upload an image or a video (.mp4, .mov, .webm).");
      return;
    }
    setUploading(true);
    try {
      const uploaded = [];
      for (const file of files.slice(0, replace ? 1 : 10)) {
        const duration = await readVideoDuration(file);
        const form = new FormData();
        form.append("file", file);
        if (duration) form.append("duration", String(duration));
        uploaded.push((await api.post("/media/upload", form)).data);
      }
      onAttach(uploaded, replace);
      toast.success(uploaded.length > 1 ? `${uploaded.length} files uploaded` : "File uploaded");
    } catch (e) {
      toast.error(errorMessage(e, "Could not upload that file"));
    } finally {
      setUploading(false);
      replaceId.current = null;
    }
  };

  return (
    <div className="space-y-3" data-testid="studio-media-panel">
      {!locked && (
        <div
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); uploadFiles(e.dataTransfer.files); }}
          className={cn("rounded-lg border border-dashed px-4 py-4 text-sm", drag ? "border-[#6e56cf] bg-[#f6f3fd]" : "border-[#e4e4e7] bg-[#fafafa]")}
          data-testid="studio-media-dropzone"
        >
          <div className="flex flex-wrap items-center gap-2">
            <UploadCloud className="h-4 w-4 text-[#71717a]" />
            <span className="text-[#3f3f46]">Drop a video or image here, or</span>
            <button type="button" className="btn-ghost" disabled={uploading} onClick={() => input.current?.click()} data-testid="studio-upload-media-button">
              {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />} Upload from device
            </button>
            <button type="button" className="btn-ghost" disabled={uploading} onClick={onOpenLibrary} data-testid="studio-add-media-button">
              Add from library
            </button>
          </div>
          <p className="mt-2 text-xs text-[#71717a]">MP4, MOV, WEBM, and images. Files stay in your library and can be posted to TikTok with FILE_UPLOAD.</p>
          <input
            ref={input}
            type="file"
            accept={ACCEPT}
            multiple
            className="hidden"
            data-testid="studio-file-input"
            onChange={(e) => {
              const replace = replaceId.current;
              uploadFiles(e.target.files, { replace });
              e.target.value = "";
            }}
          />
        </div>
      )}

      {attached.length > 0 && (
        <div className="space-y-3" data-testid="studio-attached-media">
          {attached.map((m) => (
            <div key={m.id} className="overflow-hidden rounded-lg border border-[#ececee] bg-white" data-testid={`studio-media-preview-${m.id}`}>
              {m.kind === "video" ? (
                <MediaThumb media={m} controls className="max-h-72 w-full bg-black object-contain" />
              ) : (
                <MediaThumb media={m} className="max-h-72 w-full object-contain" />
              )}
              <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs text-[#71717a]">
                {m.kind === "video" ? <Film className="h-3.5 w-3.5" /> : <ImagePlus className="h-3.5 w-3.5" />}
                <span className="font-medium text-[#18181b]">{m.filename || "Attachment"}</span>
                <span>{formatBytes(m.size)}</span>
                {m.kind === "video" && formatDuration(m.duration) && <span>{formatDuration(m.duration)}</span>}
                {!locked && (
                  <span className="ml-auto flex gap-1">
                    <button
                      type="button"
                      className="btn-ghost"
                      data-testid={`studio-replace-media-${m.id}`}
                      onClick={() => { replaceId.current = m.id; input.current?.click(); }}
                    >
                      Replace
                    </button>
                    <button type="button" className="btn-ghost" onClick={() => onRemove(m.id)} data-testid={`studio-remove-media-${m.id}`}>
                      <X className="h-3 w-3" /> Remove
                    </button>
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
