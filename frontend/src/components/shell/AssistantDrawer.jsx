import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useLocation } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUp, Check, Code2, Copy, CornerDownLeft, ImagePlus, Loader2, MessageSquare, Paperclip, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { api, authHeaders, mediaFileUrl, streamAssistant } from "@/lib/api";
import { useAssistant } from "@/context/WorkspaceContext";

const QUICK = [
  { label: "Make it shorter", text: "Make it shorter" },
  { label: "3 stronger hooks", text: "Give me 3 stronger hooks" },
  { label: "Suggest hashtags", text: "Suggest hashtags" },
  { label: "Generate an image", text: "Generate a clean social media image for this brand: a bold product hero on a soft gradient, square 1:1", mode: "image" },
  { label: "Search the web", text: "Search the web for what's trending in our niche this week and summarize 5 post ideas" },
];

const splitPost = (text = "") => {
  const m = text.match(/<post>([\s\S]*?)(<\/post>|$)/);
  return { post: m ? m[1].trim() : "", rest: text.replace(/<post>[\s\S]*?(<\/post>|$)/, "").trim() };
};

const fileToAttachment = (file) => new Promise((resolve, reject) => {
  if (!file.type.startsWith("image/")) return reject(new Error("Only images can be attached"));
  if (file.size > 4 * 1024 * 1024) return reject(new Error("Keep attachments under 4 MB"));
  const reader = new FileReader();
  reader.onload = () => {
    const dataUrl = String(reader.result || "");
    const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;
    resolve({ mime_type: file.type, data: base64, preview: dataUrl, name: file.name });
  };
  reader.onerror = () => reject(new Error("Could not read image"));
  reader.readAsDataURL(file);
});

function ArtifactCard({ art, onInsert }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(art.content || "");
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      toast.error("Could not copy");
    }
  };

  if (art.type === "image") {
    const src = art.media_id
      ? `${mediaFileUrl(art.media_id)}`
      : art.preview_data_url || null;
    return (
      <div className="overflow-hidden rounded-xl border border-[#e4e4e7] bg-white" data-testid="assistant-artifact-image">
        {src ? (
          <AuthenticatedImage src={src} alt={art.title || "Generated"} className="max-h-64 w-full object-cover" />
        ) : (
          <div className="flex h-32 items-center justify-center text-xs text-[#71717a]">Image saved to library</div>
        )}
        <div className="flex items-center gap-2 px-3 py-2 text-[11px] text-[#52525b]">
          <ImagePlus className="h-3.5 w-3.5" />
          <span className="truncate font-medium text-[#18181b]">{art.title || art.filename || "Generated image"}</span>
          {art.media_id && <span className="ml-auto text-[#a1a1aa]">Saved to Media</span>}
        </div>
      </div>
    );
  }

  if (art.type === "post") {
    return (
      <div className="rounded-lg border border-[#e4e4e7] bg-white p-3" data-testid="assistant-artifact-post">
        <p className="whitespace-pre-wrap text-[13px]">{art.content}</p>
        <div className="mt-2 flex gap-2">
          {onInsert && (
            <button className="btn-ghost text-[#4c3f91]" onClick={() => onInsert(art.content)} data-testid="assistant-insert-button">
              <CornerDownLeft className="h-3.5 w-3.5" /> Insert into editor
            </button>
          )}
          <button className="btn-ghost" onClick={copy}>{copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} Copy</button>
        </div>
      </div>
    );
  }

  if (art.type === "html") {
    return (
      <div className="overflow-hidden rounded-xl border border-[#e4e4e7] bg-white" data-testid="assistant-artifact-html">
        <div className="flex items-center gap-2 border-b border-[#f4f4f5] px-3 py-2 text-[11px] text-[#52525b]">
          <Code2 className="h-3.5 w-3.5" />
          <span className="font-medium text-[#18181b]">{art.title || "HTML preview"}</span>
          <button className="btn-ghost ml-auto h-7 px-2" onClick={copy}>{copied ? "Copied" : "Copy"}</button>
        </div>
        <iframe
          title={art.title || "preview"}
          sandbox=""
          srcDoc={art.content}
          className="h-48 w-full bg-white"
        />
      </div>
    );
  }

  if (art.type === "code" || art.type === "code_result" || art.type === "markdown") {
    return (
      <div className="overflow-hidden rounded-xl border border-[#e4e4e7] bg-[#0c0c0d] text-[#f4f4f5]" data-testid={`assistant-artifact-${art.type}`}>
        <div className="flex items-center gap-2 border-b border-white/10 px-3 py-2 text-[11px] text-white/70">
          <Code2 className="h-3.5 w-3.5" />
          <span>{art.title || (art.type === "code_result" ? "Result" : art.language || art.type)}</span>
          <button className="btn-ghost ml-auto h-7 px-2 text-white/80 hover:text-white" onClick={copy}>{copied ? "Copied" : "Copy"}</button>
        </div>
        <pre className="max-h-56 overflow-auto p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap">{art.content}</pre>
      </div>
    );
  }

  return null;
}

function AuthenticatedImage({ src, alt, className }) {
  const [url, setUrl] = useState(src.startsWith("data:") ? src : "");
  useEffect(() => {
    if (src.startsWith("data:")) {
      setUrl(src);
      return undefined;
    }
    let revoked = false;
    let objectUrl = "";
    (async () => {
      try {
        const res = await fetch(src, { headers: await authHeaders() });
        if (!res.ok) throw new Error("load failed");
        const blob = await res.blob();
        objectUrl = URL.createObjectURL(blob);
        if (!revoked) setUrl(objectUrl);
      } catch {
        if (!revoked) setUrl("");
      }
    })();
    return () => {
      revoked = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src]);
  if (!url) return <div className={`flex items-center justify-center bg-[#f4f4f5] text-xs text-[#71717a] ${className}`}>Loading…</div>;
  return <img src={url} alt={alt} className={className} />;
}

const Bubble = ({ m, onInsert }) => {
  const { post, rest } = m.role === "assistant" ? splitPost(m.text || "") : { post: "", rest: m.text };
  const artifacts = m.artifacts || [];
  if (m.role === "user") {
    return (
      <div className="ml-10 space-y-1">
        <div className="rounded-xl rounded-tr-sm bg-[#6e56cf] px-3.5 py-2.5 text-[13px] text-[#ffffff]">{m.text}</div>
        {m.attachment_count > 0 && (
          <div className="text-right text-[10px] text-[#a1a1aa]">{m.attachment_count} image{m.attachment_count > 1 ? "s" : ""} attached</div>
        )}
      </div>
    );
  }
  return (
    <div className="space-y-2 text-[13px] leading-relaxed text-[#18181b]">
      {rest && <p className="whitespace-pre-wrap">{rest}</p>}
      {post && !artifacts.some((a) => a.type === "post") && (
        <ArtifactCard art={{ type: "post", content: post }} onInsert={onInsert} />
      )}
      {artifacts.map((art, i) => (
        <ArtifactCard key={`${art.type}-${art.media_id || i}-${art.title || ""}`} art={art} onInsert={onInsert} />
      ))}
      {!!m.sources?.length && (
        <div className="rounded-lg border border-[#ececee] bg-[#fafafa] px-3 py-2 text-[11px] text-[#52525b]" data-testid="assistant-sources">
          <div className="mb-1 font-medium text-[#18181b]">Sources</div>
          <ul className="space-y-1">
            {m.sources.slice(0, 6).map((s, i) => (
              <li key={s.uri || s.title || i} className="truncate">
                {s.uri ? <a href={s.uri} target="_blank" rel="noreferrer" className="text-[#4c3f91] hover:underline">{s.title || s.uri}</a> : (s.title || s.query)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

export function AssistantDrawer() {
  const { open, setOpen, pageContext } = useAssistant();
  const loc = useLocation();
  const qc = useQueryClient();
  const [input, setInput] = useState("");
  const [live, setLive] = useState(null);
  const [liveArts, setLiveArts] = useState([]);
  const [liveSources, setLiveSources] = useState([]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [attachments, setAttachments] = useState([]);
  const fileRef = useRef(null);
  const endRef = useRef(null);
  const { data: history = [] } = useQuery({ queryKey: ["assistant"], queryFn: () => api.get("/ai/assistant/history").then((r) => r.data), enabled: open });

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") { e.preventDefault(); setOpen((o) => !o); }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [history, live, liveArts]);
  useEffect(() => { if (window.innerWidth < 768) setOpen(false); }, [loc.pathname, setOpen]);

  const addFiles = async (files) => {
    try {
      const next = [];
      for (const f of Array.from(files || []).slice(0, 4 - attachments.length)) {
        next.push(await fileToAttachment(f));
      }
      if (next.length) setAttachments((a) => [...a, ...next].slice(0, 4));
    } catch (e) {
      toast.error(e.message);
    }
  };

  const send = async (text, mode = "") => {
    const message = (text ?? input).trim();
    if ((!message && !attachments.length) || busy) return;
    const atts = attachments.map(({ mime_type, data }) => ({ mime_type, data }));
    setInput(""); setAttachments([]); setBusy(true);
    setLiveArts([]); setLiveSources([]); setStatus("");
    qc.setQueryData(["assistant"], (h = []) => [...h, {
      id: `u${Date.now()}`,
      role: "user",
      text: message || "(attached image)",
      attachment_count: atts.length,
    }]);
    setLive("");
    try {
      await streamAssistant(
        "/ai/assistant/stream",
        { message, page: pageContext.page, context: pageContext.text, mode, attachments: atts },
        {
          onDelta: (full) => setLive(full),
          onArtifact: (_a, all) => setLiveArts([...all]),
          onSources: (s) => setLiveSources(s),
          onStatus: (s) => setStatus(s),
        },
      );
      qc.invalidateQueries({ queryKey: ["media"] });
    } catch (e) {
      const msg = e?.message || "Ask Postry failed";
      toast.error(msg);
      qc.setQueryData(["assistant"], (h = []) => [...h, {
        id: `e${Date.now()}`,
        role: "assistant",
        text: `I couldn’t answer that: ${msg}`,
      }]);
    }
    setLive(null); setLiveArts([]); setLiveSources([]); setStatus(""); setBusy(false);
    qc.invalidateQueries({ queryKey: ["assistant"] });
  };

  const clear = async () => { await api.delete("/ai/assistant/history"); qc.invalidateQueries({ queryKey: ["assistant"] }); };

  return (
    <AnimatePresence>
      {open && (
        <motion.aside
          initial={{ x: "100%", opacity: 0.5 }} animate={{ x: 0, opacity: 1 }} exit={{ x: "100%", opacity: 0 }} transition={{ type: "spring", damping: 30, stiffness: 300 }}
          className="fixed bottom-3 right-3 top-3 z-50 flex w-[calc(100%-24px)] max-w-[440px] flex-col rounded-2xl border border-[#ececee] bg-[#ffffff]/90 shadow-[0_24px_60px_rgba(28,25,23,0.12)] backdrop-blur-2xl"
          data-testid="ai-assistant-drawer-panel"
        >
          <div className="flex items-center gap-2 border-b border-[#ececee] px-4 py-3">
            <MessageSquare className="h-4 w-4 text-[#71717a]" />
            <span className="text-[15px] font-semibold">Ask Postry</span>
            <span className="rounded border border-[#ececee] px-1.5 font-mono text-[10px] text-[#a1a1aa]">⌘J</span>
            <button className="btn-ghost ml-auto h-8 w-8 justify-center" onClick={clear} title="Clear conversation" data-testid="assistant-clear-button"><Trash2 className="h-3.5 w-3.5" /></button>
            <button className="btn-ghost h-8 w-8 justify-center" onClick={() => setOpen(false)} data-testid="assistant-close-button"><X className="h-4 w-4" /></button>
          </div>
          {pageContext.page && (
            <div className="border-b border-[#f4f4f5] px-4 py-2 text-[11px] text-[#71717a]" data-testid="assistant-context-label">
              Working with: <span className="font-medium text-[#18181b]">{pageContext.page}</span>{pageContext.text ? " · current text attached" : ""}
            </div>
          )}
          <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
            {!history.length && live === null && (
              <div className="space-y-3 pt-6">
                <p className="text-lg font-semibold tracking-tight leading-snug text-[#18181b]">Ask anything.</p>
                <p className="text-[13px] text-[#71717a]">
                  Chat, Google Search, code execution, vision, image generation, and artifacts — powered by free Google Gemini when your key is set.
                </p>
              </div>
            )}
            {history.map((m) => <Bubble key={m.id} m={m} onInsert={pageContext.onInsert} />)}
            {live !== null && (
              <div className="space-y-2" data-testid="assistant-streaming">
                {status && (
                  <div className="flex items-center gap-1.5 text-[11px] text-[#71717a]">
                    <Loader2 className="h-3 w-3 animate-spin" /> {status}
                  </div>
                )}
                {(splitPost(live).rest || splitPost(live).post) && (
                  <div className="typing-caret whitespace-pre-wrap text-[13px] leading-relaxed text-[#18181b]">
                    {splitPost(live).rest || splitPost(live).post}
                  </div>
                )}
                {liveArts.map((art, i) => <ArtifactCard key={`live-${i}-${art.type}`} art={art} onInsert={pageContext.onInsert} />)}
                {!!liveSources.length && <Bubble m={{ role: "assistant", text: "", sources: liveSources }} />}
              </div>
            )}
            <div ref={endRef} />
          </div>
          <div className="flex flex-wrap gap-1.5 px-4 pb-2">
            {QUICK.map((q) => (
              <button key={q.label} className="chip hover:border-[#e4e4e7] hover:text-[#4c3f91]" onClick={() => send(q.text, q.mode || "")} disabled={busy}>
                {q.label}
              </button>
            ))}
          </div>
          {!!attachments.length && (
            <div className="flex flex-wrap gap-2 px-4 pb-2">
              {attachments.map((a, i) => (
                <div key={a.name + i} className="relative h-14 w-14 overflow-hidden rounded-lg border border-[#e4e4e7]">
                  <img src={a.preview} alt="" className="h-full w-full object-cover" />
                  <button
                    type="button"
                    className="absolute right-0.5 top-0.5 rounded-full bg-black/60 p-0.5 text-white"
                    onClick={() => setAttachments((list) => list.filter((_, idx) => idx !== i))}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
          <form onSubmit={(e) => { e.preventDefault(); send(); }} className="m-3 mt-1 flex items-end gap-2 rounded-xl border border-[#e4e4e7] bg-white p-2 focus-within:border-[#4c3f91]">
            <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
            <button type="button" className="btn-ghost h-8 w-8 justify-center p-0" title="Attach image" onClick={() => fileRef.current?.click()} disabled={busy || attachments.length >= 4} data-testid="assistant-attach-button">
              <Paperclip className="h-4 w-4" />
            </button>
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              rows={2}
              placeholder="Ask anything, generate an image, or attach a photo…"
              data-testid="assistant-input"
              onPaste={(e) => {
                const files = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
                if (files.length) { e.preventDefault(); addFiles(files); }
              }}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
              className="flex-1 resize-none bg-transparent px-1 text-[13px] outline-none placeholder:text-[#a1a1aa]"
            />
            <button type="submit" disabled={busy || (!input.trim() && !attachments.length)} className="btn-primary h-8 w-8 justify-center p-0" data-testid="assistant-send-button"><ArrowUp className="h-4 w-4" /></button>
          </form>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
