import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { Bell, Check, ChevronDown, Eye, Feather, Heart, MessageCircle, Plus, Repeat2, Rocket, Search, SlidersHorizontal, Sparkles, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { fmtAgo } from "@/lib/constants";
import { useRefresh } from "@/lib/queries";
import { Avatar, EmptyState, LoadingRows, PageHeader, PlatformGlyph, SampleBadge } from "@/components/common";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAssistant, useAssistantContext, useWorkspace } from "@/context/WorkspaceContext";
import { cn } from "@/lib/utils";

const compact = (n) => Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(n);
const FORMAT_LABEL = { lead_magnet: "Lead magnets", launch: "Launch posts", thread: "Threads", story: "Stories", list: "Lists", question: "Questions", hot_take: "Hot takes" };
const FILTERS = {
  min_views: { label: "views", options: [[0, "Any views"], [2000, "2K+ views"], [10000, "10K+ views"], [100000, "100K+ views"], [500000, "500K+ views"]] },
  days: { label: "date", options: [[0, "Any date"], [1, "Last 24 hours"], [7, "Last 7 days"], [30, "Last 30 days"]] },
  max_followers: { label: "followers", options: [[0, "Any followers"], [5000, "Under 5K followers"], [25000, "Under 25K followers"], [100000, "Under 100K followers"]] },
  min_score: { label: "viral score", options: [[0, "Any viral score"], [5, "5x+ followers"], [20, "20x+ followers"], [100, "100x+ followers"]] },
};
const SORTS = [["newest", "Newest first"], ["views", "Most views"], ["score", "Highest viral score"], ["likes", "Most likes"]];
const EMPTY = { keywords: [], authors: [], sort: "newest", min_views: 0, days: 0, max_followers: 0, min_score: 0, formats: [], notify_enabled: false, notify_min: 2 };

const labelOf = (key, v) => FILTERS[key].options.find(([x]) => x === v)?.[1];

function FilterMenu({ k, value, onChange }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="chip py-1.5" data-active={value ? "true" : "false"} data-testid={`viral-filter-${k}`}>{labelOf(k, value)}<ChevronDown className="h-3 w-3" /></DropdownMenuTrigger>
      <DropdownMenuContent className="border-[#EBE3DA] bg-[#FFFDFB]">
        <DropdownMenuRadioGroup value={String(value)} onValueChange={(v) => onChange(Number(v))}>
          {FILTERS[k].options.map(([v, l]) => <DropdownMenuRadioItem key={v} value={String(v)} data-testid={`viral-filter-${k}-${v}`}>{l}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function TagInput({ values, onChange, placeholder, testId }) {
  const [d, setD] = useState("");
  const add = () => { const v = d.trim(); if (v && !values.includes(v)) onChange([...values, v]); setD(""); };
  return (
    <div className="flex flex-wrap gap-1.5 rounded-lg border border-[#DDD5CA] bg-white/80 p-2">
      {values.map((v) => <span key={v} className="chip">{v}<button onClick={() => onChange(values.filter((x) => x !== v))}><X className="h-3 w-3" /></button></span>)}
      <input value={d} onChange={(e) => setD(e.target.value)} onBlur={add} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} placeholder={placeholder} className="min-w-[120px] flex-1 bg-transparent px-1 text-[13px] outline-none" data-testid={testId} />
    </div>
  );
}

function PresetDialog({ open, setOpen, preset, onSave }) {
  const [p, setP] = useState(preset);
  useEffect(() => { if (open) setP(preset); }, [open, preset]);
  const sel = (k) => (
    <select className="field py-1.5 text-xs" value={p[k]} onChange={(e) => setP({ ...p, [k]: Number(e.target.value) })} data-testid={`viral-preset-${k}`}>
      {FILTERS[k].options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-lg border-[#EBE3DA] bg-[#FFFDFB]" data-testid="viral-preset-dialog">
        <DialogHeader><DialogTitle className="text-lg font-semibold tracking-tight font-normal">Feed preset</DialogTitle>
          <DialogDescription>Your default filters for this library. Keywords match any of the words.</DialogDescription></DialogHeader>
        <div className="space-y-3">
          <div><div className="eyebrow mb-1 text-[10px]">Keywords</div><TagInput values={p.keywords} onChange={(v) => setP({ ...p, keywords: v })} placeholder="e.g. pricing, launch, SaaS" testId="viral-preset-keywords" /></div>
          <div><div className="eyebrow mb-1 text-[10px]">Authors</div><TagInput values={p.authors} onChange={(v) => setP({ ...p, authors: v })} placeholder="@handle" testId="viral-preset-authors" /></div>
          <div className="grid grid-cols-2 gap-2">
            <select className="field py-1.5 text-xs" value={p.sort} onChange={(e) => setP({ ...p, sort: e.target.value })} data-testid="viral-preset-sort">{SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            {sel("min_views")}{sel("days")}{sel("max_followers")}{sel("min_score")}
          </div>
          <div className="flex gap-2 pt-2">
            <button className="btn-ghost" onClick={() => setP({ ...EMPTY, notify_enabled: p.notify_enabled, notify_min: p.notify_min })} data-testid="viral-preset-clear">Clear preset</button>
            <button className="btn-primary ml-auto" onClick={() => { onSave(p); setOpen(false); }} data-testid="viral-preset-save">Save preset</button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function NotifyDialog({ open, setOpen, preset, onSave }) {
  const [on, setOn] = useState(preset.notify_enabled);
  const [min, setMin] = useState(preset.notify_min);
  useEffect(() => { if (open) { setOn(preset.notify_enabled); setMin(preset.notify_min); } }, [open, preset]);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-sm border-[#EBE3DA] bg-[#FFFDFB]" data-testid="viral-notify-dialog">
        <DialogHeader><DialogTitle className="text-lg font-semibold tracking-tight font-normal">Alerts</DialogTitle>
          <DialogDescription>Get told when at least this many new posts match your preset. Your preference is saved now. Emails will start once email delivery is set up for this workspace.</DialogDescription></DialogHeader>
        <label className="flex items-center justify-between text-sm">Enable alerts<Switch checked={on} onCheckedChange={setOn} data-testid="viral-notify-switch" /></label>
        <label className="flex items-center justify-between text-sm">Minimum new posts<input type="number" min={1} max={50} value={min} onChange={(e) => setMin(Number(e.target.value))} className="field w-20 py-1" data-testid="viral-notify-min" /></label>
        <div className="flex justify-end gap-2"><button className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
          <button className="btn-primary" onClick={() => { onSave({ ...preset, notify_enabled: on, notify_min: min }); setOpen(false); }} data-testid="viral-notify-save">Save</button></div>
      </DialogContent>
    </Dialog>
  );
}

function AddDialog({ open, setOpen, onDone }) {
  const [f, setF] = useState({ platform: "x", author_name: "", author_handle: "", followers: 0, text: "", views: 0, likes: 0, reposts: 0, replies: 0, format: "story", url: "" });
  const save = useMutation({ mutationFn: () => api.post("/viral", f), onSuccess: () => { toast.success("Saved to library"); setOpen(false); onDone(); }, onError: (e) => toast.error(errorMessage(e)) });
  const num = (k, l) => <label className="text-[11px] text-[#78716C]">{l}<input type="number" min={0} className="field mt-1 py-1.5" value={f[k]} onChange={(e) => setF({ ...f, [k]: Number(e.target.value) })} data-testid={`viral-add-${k}`} /></label>;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-lg border-[#EBE3DA] bg-[#FFFDFB]" data-testid="viral-add-dialog">
        <DialogHeader><DialogTitle className="text-lg font-semibold tracking-tight font-normal">Save a post you admire</DialogTitle>
          <DialogDescription>Paste a post and the numbers you see on it. Postry works out its viral score.</DialogDescription></DialogHeader>
        <div className="grid grid-cols-2 gap-2">
          <select className="field" value={f.platform} onChange={(e) => setF({ ...f, platform: e.target.value })} data-testid="viral-add-platform"><option value="x">X</option><option value="linkedin">LinkedIn</option><option value="threads">Threads</option><option value="bluesky">Bluesky</option><option value="instagram">Instagram</option></select>
          <select className="field" value={f.format} onChange={(e) => setF({ ...f, format: e.target.value })} data-testid="viral-add-format">{Object.entries(FORMAT_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <input className="field" placeholder="Author name" value={f.author_name} onChange={(e) => setF({ ...f, author_name: e.target.value })} data-testid="viral-add-author" />
          <input className="field" placeholder="@handle" value={f.author_handle} onChange={(e) => setF({ ...f, author_handle: e.target.value })} data-testid="viral-add-handle" />
        </div>
        <textarea className="field resize-none" rows={4} placeholder="Post text" value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} data-testid="viral-add-text" />
        <div className="grid grid-cols-5 gap-2">{num("followers", "Followers")}{num("views", "Views")}{num("likes", "Likes")}{num("reposts", "Reposts")}{num("replies", "Replies")}</div>
        <button className="btn-primary justify-center" disabled={!f.text.trim() || !f.author_name.trim() || save.isPending} onClick={() => save.mutate()} data-testid="viral-add-save">Save</button>
      </DialogContent>
    </Dialog>
  );
}

function ViralCard({ p, selected, toggle, onRemove, canEdit }) {
  const outlier = p.score >= 20;
  return (
    <motion.article layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
      className={cn("lumen-card mb-4 break-inside-avoid p-4", selected && "border-[#B5707B] ring-2 ring-[#F2DADD]", outlier && "bg-gradient-to-b from-[#FBF3F3] to-white")} data-testid={`viral-card-${p.id}`}>
      <div className="flex items-center gap-2.5">
        <Checkbox checked={selected} onCheckedChange={toggle} data-testid={`viral-select-${p.id}`} />
        <Avatar name={p.author_name} size={30} />
        <div className="min-w-0 flex-1"><div className="truncate text-[13px] font-semibold">{p.author_name}</div><div className="truncate text-[11px] text-[#A8A29E]">{p.author_handle} · {compact(p.followers)} followers · {fmtAgo(p.posted_at)}</div></div>
        {p.trending && (
          <Tooltip><TooltipTrigger asChild><span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#FBF1EA] text-[#C9822F]" data-testid={`viral-trending-${p.id}`}><Rocket className="h-3.5 w-3.5" /></span></TooltipTrigger>
            <TooltipContent>Trending: {compact(p.views)} views in its first 24 hours</TooltipContent></Tooltip>
        )}
        <PlatformGlyph platform={p.platform} size={18} />
      </div>
      <p className="mt-3 whitespace-pre-wrap text-[14px] leading-relaxed text-[#292524]">{p.text}</p>
      <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-[#F4EFEA] pt-2.5 text-[11px] text-[#78716C]">
        <span className="flex items-center gap-1"><Eye className="h-3.5 w-3.5" />{compact(p.views)}</span>
        <span className="flex items-center gap-1"><Heart className="h-3.5 w-3.5" />{compact(p.likes)}</span>
        <span className="flex items-center gap-1"><Repeat2 className="h-3.5 w-3.5" />{compact(p.reposts)}</span>
        <span className="flex items-center gap-1"><MessageCircle className="h-3.5 w-3.5" />{compact(p.replies)}</span>
        <Tooltip><TooltipTrigger asChild>
          <span className={cn("rounded-full border px-1.5 font-mono", outlier ? "border-[#ECD1D5] bg-[#F7EBEB] text-[#9E4A56]" : "border-[#E7DFD5]")} data-testid={`viral-score-${p.id}`}>{p.score}x</span>
        </TooltipTrigger><TooltipContent>{compact(p.views)} views, {p.score}x the author's follower count</TooltipContent></Tooltip>
        <span className="chip py-0">{FORMAT_LABEL[p.format]}</span>
        <SampleBadge show={p.is_sample} />
        {canEdit && !p.is_sample && <button className="btn-ghost ml-auto h-6 px-1.5" onClick={onRemove} data-testid={`viral-remove-${p.id}`}><Trash2 className="h-3 w-3" /></button>}
      </div>
    </motion.article>
  );
}

export default function Viral() {
  const nav = useNavigate();
  const refresh = useRefresh();
  const { canEdit } = useWorkspace();
  const { setOpen: openAssistant } = useAssistant();
  const [qInput, setQInput] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => { const t = setTimeout(() => setQ(qInput.trim()), 300); return () => clearTimeout(t); }, [qInput]);
  const [f, setF] = useState(EMPTY);
  const [sel, setSel] = useState([]);
  const [presetOpen, setPresetOpen] = useState(false);
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const { data: preset } = useQuery({ queryKey: ["viral-preset"], queryFn: () => api.get("/viral/preset").then((r) => r.data) });
  useEffect(() => { if (preset) setF({ ...EMPTY, ...preset }); }, [preset]);

  const params = new URLSearchParams({ q, sort: f.sort, min_views: f.min_views, days: f.days, max_followers: f.max_followers, min_score: f.min_score,
    formats: f.formats.join(","), keywords: f.keywords.join(","), author: f.authors.join(",") }).toString();
  const { data: posts, isLoading } = useQuery({ queryKey: ["viral", params], queryFn: () => api.get(`/viral?${params}`).then((r) => r.data) });
  const savePreset = useMutation({ mutationFn: (p) => api.put("/viral/preset", p), onSuccess: () => { toast.success("Preset saved"); refresh("viral-preset"); }, onError: (e) => toast.error(errorMessage(e)) });
  const remove = useMutation({ mutationFn: (id) => api.delete(`/viral/${id}`), onSuccess: () => refresh("viral"), onError: (e) => toast.error(errorMessage(e)) });

  useEffect(() => { if (posts) setSel((s) => s.filter((id) => posts.some((p) => p.id === id))); }, [posts]);
  const selectedPosts = useMemo(() => (posts || []).filter((p) => sel.includes(p.id)), [posts, sel]);
  const contextText = selectedPosts.map((p) => `${p.author_handle} (${p.views} views, ${p.score}x followers, ${FORMAT_LABEL[p.format]}):\n${p.text}`).join("\n---\n");
  useAssistantContext(selectedPosts.length ? `Viral Library · ${selectedPosts.length} reference post${selectedPosts.length > 1 ? "s" : ""}` : "Viral Library", contextText, null);

  const active = [
    ...Object.keys(FILTERS).filter((k) => f[k]).map((k) => [k, labelOf(k, f[k]), () => setF({ ...f, [k]: 0 })]),
    ...f.formats.map((x) => [x, FORMAT_LABEL[x], () => setF({ ...f, formats: f.formats.filter((y) => y !== x) })]),
    ...f.keywords.map((x) => [`kw-${x}`, `“${x}”`, () => setF({ ...f, keywords: f.keywords.filter((y) => y !== x) })]),
    ...f.authors.map((x) => [`au-${x}`, x, () => setF({ ...f, authors: f.authors.filter((y) => y !== x) })]),
  ];
  const writeFrom = () => nav("/writer", { state: { brief: `Write an original post for my brand inspired by why these posts worked (structure, hook, format) without copying them:\n\n${contextText}` } });

  return (
    <TooltipProvider delayDuration={150}>
      <div className="mx-auto max-w-6xl px-5 py-8 pb-28 sm:px-8" data-testid="viral-page">
        <PageHeader eyebrow="Content" title={<>What's working <span className="text-[#9E4A56]">right now.</span></>} description="Posts that beat their author's follower count. Pick a few and let Postry explain why they worked, then write your own version.">
          <button className="btn-ghost" onClick={() => setNotifyOpen(true)} data-testid="viral-notify-button"><Bell className="h-3.5 w-3.5" /> Alerts{f.notify_enabled && <Check className="h-3 w-3 text-[#4A6B4B]" />}</button>
          <button className="btn-secondary" onClick={() => setPresetOpen(true)} data-testid="viral-preset-button"><SlidersHorizontal className="h-3.5 w-3.5" /> Feed preset</button>
          {canEdit && <button className="btn-primary" onClick={() => setAddOpen(true)} data-testid="viral-add-button"><Plus className="h-3.5 w-3.5" /> Save a post</button>}
        </PageHeader>

        <div className="relative mb-3"><Search className="absolute left-3.5 top-3.5 h-4 w-4 text-[#A8A29E]" />
          <input value={qInput} onChange={(e) => setQInput(e.target.value)} placeholder="Search the library… e.g. pricing, cold email, launch" className="field rounded-xl py-3 pl-10 text-sm" data-testid="viral-search-input" /></div>
        <div className="mb-3 flex flex-wrap items-center gap-1.5">
          {Object.keys(FILTERS).map((k) => <FilterMenu key={k} k={k} value={f[k]} onChange={(v) => setF({ ...f, [k]: v })} />)}
          <DropdownMenu>
            <DropdownMenuTrigger className="chip py-1.5" data-active={f.formats.length ? "true" : "false"} data-testid="viral-filter-formats">Formats{f.formats.length ? ` · ${f.formats.length}` : ""}<ChevronDown className="h-3 w-3" /></DropdownMenuTrigger>
            <DropdownMenuContent className="border-[#EBE3DA] bg-[#FFFDFB]">
              {Object.entries(FORMAT_LABEL).map(([k, l]) => (
                <DropdownMenuCheckboxItem key={k} checked={f.formats.includes(k)} onSelect={(e) => e.preventDefault()} data-testid={`viral-format-${k}`}
                  onCheckedChange={(c) => setF({ ...f, formats: c ? [...f.formats, k] : f.formats.filter((x) => x !== k) })}>{l}</DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <select value={f.sort} onChange={(e) => setF({ ...f, sort: e.target.value })} className="field ml-auto w-44 py-1.5 text-xs" data-testid="viral-sort-select">{SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </div>
        <div className="mb-6 flex flex-wrap items-center gap-1.5 text-[11px]" data-testid="viral-active-filters">
          <span className="eyebrow text-[10px]">Active filters</span>
          {!active.length && <span className="text-[#A8A29E]">None</span>}
          {active.map(([k, l, clear]) => <button key={k} onClick={clear} className="chip border-[#ECD1D5] bg-[#F7EBEB] py-0.5 uppercase tracking-wider text-[#9E4A56]" data-testid={`viral-active-${k}`}>{l}<X className="h-3 w-3" /></button>)}
          {active.length > 0 && <button className="btn-ghost text-[11px]" onClick={() => setF({ ...EMPTY, notify_enabled: f.notify_enabled, notify_min: f.notify_min })} data-testid="viral-reset-filters">Reset filters</button>}
        </div>

        {isLoading ? <LoadingRows rows={4} /> : !posts?.length ? (
          <EmptyState title="Nothing matches yet" body="Loosen a filter, or save posts you admire with “Save a post”. Live feeds from X and LinkedIn will appear here once their developer apps are connected." />
        ) : (
          <div className="columns-1 gap-4 md:columns-2">
            {posts.map((p) => <ViralCard key={p.id} p={p} canEdit={canEdit} selected={sel.includes(p.id)} onRemove={() => remove.mutate(p.id)}
              toggle={() => setSel((s) => (s.includes(p.id) ? s.filter((x) => x !== p.id) : [...s, p.id]))} />)}
          </div>
        )}

        <AnimatePresence>
          {sel.length > 0 && (
            <motion.div initial={{ y: 80, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 80, opacity: 0 }} transition={{ type: "spring", damping: 28, stiffness: 320 }}
              className="fixed inset-x-0 bottom-6 z-40 mx-auto flex w-fit max-w-[calc(100%-24px)] flex-wrap items-center justify-center gap-2 rounded-2xl border border-[#3A3330] bg-[#1C1917]/95 px-4 py-2.5 text-xs text-[#FAF8F5] shadow-2xl backdrop-blur" data-testid="viral-selection-bar">
              <span className="font-medium">{sel.length} selected</span>
              <button className="rounded-md px-2 py-1 hover:bg-white/10" onClick={() => setSel([])} data-testid="viral-clear-selection">Clear</button>
              <button className="flex items-center gap-1.5 rounded-lg bg-[#F7EBEB] px-3 py-1.5 font-medium text-[#8C3D49]" onClick={() => openAssistant(true)} data-testid="viral-open-assistant"><Sparkles className="h-3.5 w-3.5" /> Ask Postry about these</button>
              {canEdit && <button className="flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 font-medium text-[#1C1917]" onClick={writeFrom} data-testid="viral-write-from"><Feather className="h-3.5 w-3.5" /> Write my version</button>}
            </motion.div>
          )}
        </AnimatePresence>
        {preset && <PresetDialog open={presetOpen} setOpen={setPresetOpen} preset={f} onSave={(p) => { setF(p); savePreset.mutate(p); }} />}
        {preset && <NotifyDialog open={notifyOpen} setOpen={setNotifyOpen} preset={preset} onSave={(p) => { setF((cur) => ({ ...cur, notify_enabled: p.notify_enabled, notify_min: p.notify_min })); savePreset.mutate({ ...EMPTY, ...preset, notify_enabled: p.notify_enabled, notify_min: p.notify_min }); }} />}
        <AddDialog open={addOpen} setOpen={setAddOpen} onDone={() => refresh("viral")} />
      </div>
    </TooltipProvider>
  );
}
