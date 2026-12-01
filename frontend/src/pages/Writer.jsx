import { useCallback, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Bold, Check, Hash, Italic, Layers, Loader2, Maximize2, Minimize2, Quote, RotateCcw, Save } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage, streamAI } from "@/lib/api";
import { FORMATS, PLATFORM_META, TONES } from "@/lib/constants";
import { applyToSelection, FORMATTERS } from "@/lib/format";
import { useAIStatus, useChannels, useRefresh } from "@/lib/queries";
import { PlatformChip } from "@/components/common";
import { CharGauge, PostPreview } from "@/components/common/PostPreview";
import { Switch } from "@/components/ui/switch";
import { useAssistantContext, useWorkspace } from "@/context/WorkspaceContext";
import AiTextLoader from "@/motion/AiTextLoader";

const PLATFORMS = ["linkedin", "x", "instagram", "threads", "bluesky", "facebook"];
const REFINE = [["rewrite", "Rewrite", RotateCcw], ["shorten", "Shorten", Minimize2], ["expand", "Expand", Maximize2], ["hook", "Stronger hook", Quote], ["polish", "Polish", Check]];
const LOADER_GENERATE = ["Generating content…", "Reading your brief…", "Drafting in your voice…"];
const LOADER_HOOK = ["Finding a stronger opening…", "Refining your text…"];
const LOADER_REFINE = ["Refining your text…", "Processing your request…"];

export default function Writer() {
  const nav = useNavigate();
  const refresh = useRefresh();
  const { canEdit } = useWorkspace();
  const { data: ai } = useAIStatus();
  const { data: channels = [] } = useChannels();
  const [platform, setPlatform] = useState("linkedin");
  const [tone, setTone] = useState("On-brand");
  const [format, setFormat] = useState("Single post");
  const [useVoice, setUseVoice] = useState(true);
  const loc = useLocation();
  const [brief, setBrief] = useState(loc.state?.brief || "");
  const [text, setText] = useState("");
  const [history, setHistory] = useState([]);
  const [streaming, setStreaming] = useState(false);
  const [streamAction, setStreamAction] = useState("generate");
  const [instruction, setInstruction] = useState("");
  const [variants, setVariants] = useState(null);
  const [tags, setTags] = useState(null);
  const [savedId, setSavedId] = useState(null);
  const ref = useRef(null);

  const setWithHistory = useCallback((next) => { setHistory((h) => [...h.slice(-19), text]); setText(next); }, [text]);
  useAssistantContext(`AI Writer (${PLATFORM_META[platform].name})`, text || brief, setWithHistory);

  const run = async (action) => {
    if (streaming) return;
    setStreamAction(action);
    setStreaming(true);
    const prev = text;
    setHistory((h) => [...h.slice(-19), prev]);
    try {
      const out = await streamAI("/ai/write/stream", { action, brief, text: prev, instruction, platform, tone, format, use_voice: useVoice }, (full) => setText(full));
      setText(out.trim());
      if (action === "custom") setInstruction("");
    } catch (e) {
      toast.error(e.message);
      setText(prev);
    }
    setStreaming(false);
  };

  const loaderMessages = streamAction === "generate"
    ? LOADER_GENERATE
    : streamAction === "hook"
      ? LOADER_HOOK
      : LOADER_REFINE;
  const undo = () => { if (!history.length) return; setText(history[history.length - 1]); setHistory((h) => h.slice(0, -1)); };

  const variantsM = useMutation({ mutationFn: () => api.post("/ai/variants", { text, brief, platform, count: 3 }).then((r) => r.data.variants), onSuccess: setVariants, onError: (e) => toast.error(errorMessage(e)) });
  const tagsM = useMutation({ mutationFn: () => api.post("/ai/hashtags", { text: text || brief, platform }).then((r) => r.data.hashtags), onSuccess: setTags, onError: (e) => toast.error(errorMessage(e)) });
  const save = useMutation({
    mutationFn: () => {
      const body = { caption: text, channel_ids: channels.filter((c) => c.platform === platform && c.status !== "paused").map((c) => c.id) };
      return (savedId ? api.patch(`/posts/${savedId}`, body) : api.post("/posts", { ...body, source: "writer" })).then((r) => r.data);
    },
    onSuccess: (p) => setSavedId(p.id),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const saveDraft = async (handoff) => {
    const post = await save.mutateAsync();
    refresh("posts", "overview");
    if (handoff) nav(`/studio?post=${post.id}`);
    else toast.success("Saved to drafts");
  };
  const fmt = (kind) => {
    const next = applyToSelection(ref.current, text, FORMATTERS[kind]);
    if (next === null) return toast("Select some text to format");
    setWithHistory(next);
  };

  return (
    <div className="grid h-full lg:grid-cols-[300px_minmax(0,1fr)_380px]" data-testid="writer-page">
      <aside className="space-y-6 overflow-y-auto border-r border-[#ececee] bg-[#fafafa]/50 p-5">
        <div><div className="eyebrow mb-1">Content</div><h1 className="text-2xl font-semibold tracking-tight">AI Writer</h1></div>
        {ai && !ai.configured && <p className="rounded-md bg-[#f4f4f5] p-3 text-xs text-[#18181b]" data-testid="writer-ai-unavailable">AI isn’t configured yet. Add a free Google AI Studio key as GOOGLE_AI_API_KEY on the server, or write manually.</p>}
        <div>
          <label className="eyebrow mb-2 block text-[10px]">Brief</label>
          <textarea value={brief} onChange={(e) => setBrief(e.target.value)} rows={6} className="field resize-none text-[13px] leading-relaxed" data-testid="writer-brief-input"
            placeholder="What do you want to say? Paste call notes, a link summary, a rough idea…" />
        </div>
        <div>
          <label className="eyebrow mb-2 block text-[10px]">Platform</label>
          <div className="flex flex-wrap gap-1.5">{PLATFORMS.map((p) => <PlatformChip key={p} platform={p} active={platform === p} onClick={() => setPlatform(p)} testId={`writer-platform-toggle-${p}`} />)}</div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div><label className="eyebrow mb-2 block text-[10px]">Tone</label>
            <select value={tone} onChange={(e) => setTone(e.target.value)} className="field py-1.5 text-xs" data-testid="writer-tone-select">{TONES.map((t) => <option key={t}>{t}</option>)}</select></div>
          <div><label className="eyebrow mb-2 block text-[10px]">Format</label>
            <select value={format} onChange={(e) => setFormat(e.target.value)} className="field py-1.5 text-xs" data-testid="writer-format-select">{FORMATS.map((t) => <option key={t}>{t}</option>)}</select></div>
        </div>
        <label className="flex items-center justify-between rounded-lg border border-[#ececee] bg-white/70 px-3 py-2.5 text-xs">
          <span><span className="font-medium">Use Brand Voice</span><br /><span className="text-[#71717a]">Write like your past posts</span></span>
          <Switch checked={useVoice} onCheckedChange={setUseVoice} data-testid="writer-voice-switch" />
        </label>
        <button className="btn-ai w-full justify-center py-2.5" onClick={() => run("generate")} disabled={!canEdit || streaming || !brief.trim()} data-testid="writer-generate-button">
          {text ? "Generate again" : "Generate draft"}
        </button>
        {streaming ? (
          <AiTextLoader active tone="workspace" messages={loaderMessages} className="mt-3" />
        ) : null}
      </aside>

      <section className="flex min-h-[520px] flex-col bg-[#ffffff]">
        <div className="flex flex-wrap items-center gap-1 border-b border-[#ececee] px-4 py-2">
          <button className="btn-ghost h-8 w-8 justify-center" onClick={() => fmt("bold")} title="Bold (unicode)" data-testid="writer-format-bold"><Bold className="h-3.5 w-3.5" /></button>
          <button className="btn-ghost h-8 w-8 justify-center" onClick={() => fmt("italic")} title="Italic (unicode)" data-testid="writer-format-italic"><Italic className="h-3.5 w-3.5" /></button>
          <span className="mx-1 h-5 w-px bg-[#ececee]" />
          {REFINE.map(([a, l, I]) => (
            <button key={a} className="btn-ghost" disabled={!text.trim() || streaming || !canEdit} onClick={() => run(a)} data-testid={`writer-action-${a}`}><I className="h-3.5 w-3.5" />{l}</button>
          ))}
          <button className="btn-ghost" disabled={streaming || variantsM.isPending || (!text && !brief) || !canEdit} onClick={() => variantsM.mutate()} data-testid="writer-variants-button">
            {variantsM.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Layers className="h-3.5 w-3.5" />} Versions</button>
          <button className="btn-ghost" disabled={streaming || tagsM.isPending || (!text && !brief) || !canEdit} onClick={() => tagsM.mutate()} data-testid="writer-hashtags-button">
            {tagsM.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Hash className="h-3.5 w-3.5" />} Hashtags</button>
          <button className="btn-ghost ml-auto" disabled={!history.length || streaming} onClick={undo} data-testid="writer-undo-button"><RotateCcw className="h-3.5 w-3.5" /> Undo</button>
        </div>
        <div className="relative flex-1 px-6 py-6 sm:px-10">
          <textarea ref={ref} value={text} onChange={(e) => setText(e.target.value)} readOnly={streaming} data-testid="writer-editor"
            placeholder="Your draft appears here. Write directly, or generate from a brief."
            className={`h-full min-h-[300px] w-full resize-none bg-transparent font-serif text-[19px] leading-[1.7] text-[#18181b] outline-none placeholder:text-[#a1a1aa] ${streaming ? "typing-caret" : ""}`} />
        </div>
        <AnimatePresence>
          {tags && (
            <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="flex flex-wrap gap-1.5 border-t border-[#ececee] px-6 py-3" data-testid="writer-hashtag-list">
              {tags.map((t, i) => <button key={`${t}-${i}`} className="chip hover:border-[#e4e4e7]" onClick={() => setWithHistory(`${text.trimEnd()} ${t}`)}>{t}</button>)}
              <button className="btn-ghost" onClick={() => setTags(null)}>Dismiss</button>
            </motion.div>
          )}
          {variants && (
            <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="grid gap-2 border-t border-[#ececee] bg-[#ffffff] p-4 md:grid-cols-3" data-testid="writer-variants-list">
              {variants.map((v, i) => (
                <button key={i} onClick={() => { setWithHistory(v.text); setVariants(null); }} className="rounded-lg border border-[#ececee] bg-white p-3 text-left transition-shadow hover:shadow-md" data-testid={`writer-variant-${i}`}>
                  <span className="eyebrow text-[9px] text-[#1b1b1a]">{v.angle}</span><p className="mt-1 line-clamp-5 text-xs text-[#3f3f46]">{v.text}</p>
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
        <div className="flex flex-wrap items-center gap-2 border-t border-[#ececee] px-4 py-3">
          <input value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="Tell AI what to change… e.g. ‘end with a question’" className="field max-w-sm flex-1 py-1.5 text-xs" data-testid="writer-instruction-input"
            onKeyDown={(e) => e.key === "Enter" && instruction.trim() && text.trim() && run("custom")} />
          <button className="btn-ghost" onClick={() => run("custom")} disabled={!instruction.trim() || !text.trim() || streaming} data-testid="writer-instruction-apply">Apply</button>
          <CharGauge count={text.length} platform={platform} />
          <button className="btn-secondary ml-auto" disabled={!text.trim() || save.isPending || !canEdit} onClick={() => saveDraft(false)} data-testid="writer-save-draft-button"><Save className="h-3.5 w-3.5" /> Save draft</button>
          <button className="btn-primary" disabled={!text.trim() || save.isPending || !canEdit} onClick={() => saveDraft(true)} data-testid="writer-handoff-button">Schedule <ArrowRight className="h-3.5 w-3.5" /></button>
        </div>
      </section>

      <aside className="hidden space-y-3 overflow-y-auto border-l border-[#ececee] bg-[#fafafa]/50 p-5 lg:block" data-testid="writer-preview-panel">
        <div className="eyebrow">Live preview · {PLATFORM_META[platform].name}</div>
        <PostPreview platform={platform} text={text} author={{ name: channels.find((c) => c.platform === platform)?.display_name || "Your brand", handle: channels.find((c) => c.platform === platform)?.handle || "@yourbrand" }} />
      </aside>
    </div>
  );
}
