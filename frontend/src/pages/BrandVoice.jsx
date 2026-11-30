import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Loader2, Plus, Save, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { useRefresh, useVoice } from "@/lib/queries";
import { LoadingRows, PageHeader } from "@/components/common";
import { useWorkspace } from "@/context/WorkspaceContext";

function TagField({ label, hint, values, onChange, testId, tone = "neutral" }) {
  const [draft, setDraft] = useState("");
  const add = () => { const v = draft.trim(); if (v && !values.includes(v)) onChange([...values, v]); setDraft(""); };
  return (
    <div>
      <label className="eyebrow mb-1 block text-[10px]">{label}</label>
      {hint && <p className="mb-2 text-xs text-[#A8A29E]">{hint}</p>}
      <div className="flex flex-wrap gap-1.5 rounded-lg border border-[#DDD5CA] bg-white/80 p-2">
        {values.map((v) => (
          <span key={v} className={`chip ${tone === "avoid" ? "border-[#F4CFC7] bg-[#FCEDEA] text-[#8A3324]" : ""}`}>
            {v}<button onClick={() => onChange(values.filter((x) => x !== v))} aria-label={`Remove ${v}`}><X className="h-3 w-3" /></button>
          </span>
        ))}
        <input value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(); } }} onBlur={add}
          className="min-w-[120px] flex-1 bg-transparent px-1 text-[13px] outline-none" placeholder="Type and press Enter" data-testid={testId} />
      </div>
    </div>
  );
}

const EMPTY = { name: "", description: "", personality: [], tone: "", audience: "", vocabulary: [], avoid: [], examples: [] };

export default function BrandVoice() {
  const { data, isLoading } = useVoice();
  const { canEdit } = useWorkspace();
  const refresh = useRefresh();
  const [v, setV] = useState(EMPTY);
  const [example, setExample] = useState("");
  const [traits, setTraits] = useState(null);
  useEffect(() => { if (data) setV({ ...EMPTY, ...data }); }, [data]);
  const set = (k) => (val) => setV((s) => ({ ...s, [k]: val }));

  const save = useMutation({
    mutationFn: (body) => api.put("/voice", body),
    onSuccess: () => { toast.success("Brand voice saved"); refresh("voice"); }, onError: (e) => toast.error(errorMessage(e)),
  });
  const analyze = useMutation({
    mutationFn: async () => { await api.put("/voice", v); return api.post("/ai/voice/analyze").then((r) => r.data); },
    onSuccess: (out) => {
      setTraits(out.traits);
      setV((s) => ({ ...s, personality: out.personality || s.personality, tone: out.tone || s.tone,
        vocabulary: [...new Set([...s.vocabulary, ...(out.vocabulary || [])])], avoid: [...new Set([...s.avoid, ...(out.avoid || [])])] }));
      toast.success("Voice learned from your examples — review and save");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const addExample = () => { if (example.trim()) { set("examples")([...v.examples, example.trim()]); setExample(""); } };

  if (isLoading) return <div className="p-8"><LoadingRows /></div>;
  return (
    <div className="mx-auto max-w-5xl px-5 py-8 sm:px-8" data-testid="voice-page">
      <PageHeader eyebrow="Content" title="Brand Voice" description="How your brand sounds. Every AI draft, rewrite and reply in Postry follows this guide.">
        <button className="btn-primary" disabled={!canEdit || save.isPending} onClick={() => save.mutate(v)} data-testid="voice-save-button"><Save className="h-3.5 w-3.5" /> Save voice</button>
      </PageHeader>
      <div className="grid gap-8 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label className="eyebrow mb-1 block text-[10px]">Brand name</label><input className="field" value={v.name} onChange={(e) => set("name")(e.target.value)} data-testid="voice-name-input" /></div>
            <div><label className="eyebrow mb-1 block text-[10px]">Audience</label><input className="field" value={v.audience} onChange={(e) => set("audience")(e.target.value)} placeholder="Who are you talking to?" data-testid="voice-audience-input" /></div>
          </div>
          <div><label className="eyebrow mb-1 block text-[10px]">Brand description</label>
            <textarea className="field resize-none" rows={3} value={v.description} onChange={(e) => set("description")(e.target.value)} placeholder="What you do, what you believe, what makes you different." data-testid="voice-description-input" /></div>
          <div><label className="eyebrow mb-1 block text-[10px]">Tone</label>
            <input className="field" value={v.tone} onChange={(e) => set("tone")(e.target.value)} placeholder="e.g. Calm, specific and quietly confident" data-testid="voice-tone-input" /></div>
          <TagField label="Personality" values={v.personality} onChange={set("personality")} testId="voice-personality-input" />
          <TagField label="Vocabulary we use" values={v.vocabulary} onChange={set("vocabulary")} testId="voice-vocabulary-input" />
          <TagField label="Expressions to avoid" tone="avoid" values={v.avoid} onChange={set("avoid")} testId="voice-avoid-input" hint="Words, emojis or clichés the AI must never use." />
        </div>
        <aside className="space-y-4">
          <div className="ai-ring rounded-xl bg-white/85 p-5">
            <div className="text-[15px] font-semibold">Writing examples</div>
            <p className="mt-1 text-xs text-[#78716C]">Paste posts you're proud of. Postry learns line length, openings and word choice from them.</p>
            <textarea className="field mt-3 resize-none text-[13px]" rows={4} value={example} onChange={(e) => setExample(e.target.value)} placeholder="Paste a past post…" data-testid="voice-example-input" />
            <div className="mt-2 flex gap-2">
              <button className="btn-secondary" onClick={addExample} disabled={!example.trim()} data-testid="voice-add-example-button"><Plus className="h-3.5 w-3.5" /> Add</button>
              <button className="btn-ai" onClick={() => analyze.mutate()} disabled={!v.examples.length || analyze.isPending || !canEdit} data-testid="voice-analyze-button">
                {analyze.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />} Learn my voice</button>
            </div>
            {traits && (
              <dl className="mt-4 space-y-1.5 border-t border-[#F4EFEA] pt-3 text-xs" data-testid="voice-traits">
                {Object.entries(traits).map(([k, val]) => <div key={k}><dt className="text-[#A8A29E] capitalize">{k.replace("_", " ")}</dt><dd className="font-medium text-[#1C1917]">{val}</dd></div>)}
              </dl>
            )}
          </div>
          <ul className="space-y-2" data-testid="voice-examples-list">
            {v.examples.map((ex, i) => (
              <li key={i} className="group relative rounded-lg border border-[#EBE3DA] bg-white/70 p-3 pr-8 text-xs leading-relaxed text-[#44403C]">
                <p className="line-clamp-4 whitespace-pre-wrap">{ex}</p>
                <button onClick={() => set("examples")(v.examples.filter((_, j) => j !== i))} className="absolute right-2 top-2 opacity-0 transition-opacity group-hover:opacity-100" data-testid={`voice-remove-example-${i}`}><X className="h-3.5 w-3.5" /></button>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}
