import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { BookOpen, Bookmark, CalendarDays, ChevronDown, ExternalLink, GraduationCap, Heart, MessageCircle, Pencil, Play, RefreshCw, Repeat2, SlidersHorizontal, Sparkles, TrendingUp, X } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { fmtDateTime } from "@/lib/constants";
import { useChannels, useMedia, usePosts } from "@/lib/queries";
import { EmptyState, LoadingRows, MediaThumb, PageHeader, PlatformGlyph, SampleBadge, StatusPill } from "@/components/common";

// Professionally organised filters, collapsed by default into one tiny
// bar so the Feed itself is visible as soon as the page opens. Opening
// the bar shows My Feed (no filter) on its own row, then every field
// under one of five labelled groups, in a fixed order. Picking a field
// (or My Feed / Clear) closes the bar again.
const FIELD_GROUPS = [
  ["Technology & Science", ["tech_ai", "engineering", "science", "energy_climate"]],
  ["Business & Money", ["business_startups", "marketing_growth", "finance_investing", "ecommerce_products", "real_estate"]],
  ["Health & Life", ["medicine", "lifestyle_wellness", "fitness_sports"]],
  ["Industry & World", ["automobile", "agriculture", "law_policy", "news_commentary"]],
  ["Creative & Culture", ["design_creativity", "education", "entertainment_culture", "travel_food"]],
];

const TABS = [["today", "Today", Sparkles], ["weekly", "Weekly trends", TrendingUp], ["career", "Career plan", GraduationCap]];

// Card media, like daily news: video plays in the card, image fills it.
function CardMedia({ media, lead, title }) {
  const [playing, setPlaying] = useState(false);
  if (!media || media.type === "none") return null;
  const cls = lead ? "aspect-[16/9] w-full" : "aspect-[16/9] w-full sm:aspect-auto sm:h-full sm:min-h-[168px]";
  if (media.type === "video" && playing && media.embed_url) {
    return <iframe title={title} src={`${media.embed_url}?autoplay=1`} allow="autoplay; encrypted-media" allowFullScreen className={`${cls} bg-black`} />;
  }
  if (media.type === "video" && playing && media.video_url) {
    return <video src={media.video_url} poster={media.image_url || undefined} controls autoPlay className={`${cls} bg-black object-cover`} />;
  }
  return (
    <button type="button" onClick={() => media.type === "video" && setPlaying(true)}
      className={`relative block overflow-hidden bg-[#1d1830] ${cls}`} aria-label={media.type === "video" ? "Play video" : title}>
      {media.image_url
        ? <img src={media.image_url} alt="" loading="lazy" className="h-full w-full object-cover" />
        : <span className="flex h-full min-h-[168px] items-center justify-center text-[#c9c4dd]"><Play className="h-8 w-8" /></span>}
      {media.type === "video" && (
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/55 text-white"><Play className="ml-0.5 h-5 w-5" /></span>
          <span className="absolute bottom-2.5 left-2.5 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">Video</span>
        </span>
      )}
    </button>
  );
}

function Unit({ u, i, saved, onSave, onDismiss }) {
  const nav = useNavigate();
  const lead = u.kind === "lead";
  const hasMedia = u.media && u.media.type !== "none";
  return (
    <motion.article initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i * 0.04, 0.4) }}
      className="lumen-card overflow-hidden" data-testid="feed-unit">
      {lead && hasMedia && <CardMedia media={u.media} lead title={u.headline} />}
      <div className={hasMedia && !lead ? "sm:grid sm:grid-cols-[240px_1fr]" : ""}>
        {hasMedia && !lead && <CardMedia media={u.media} title={u.headline} />}
        <div className="p-5">
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-[#f3f0fb] px-2.5 py-1 text-[11px] font-semibold text-[#4c3f91]">{u.field_label}</span>
            <span className="text-[11px] text-[#a1a1aa]">{u.source}</span>
            <span className="ml-auto flex items-center gap-1">
              <button className="btn-ghost px-1.5" title={saved ? "Saved" : "Save"} onClick={onSave} data-testid="feed-save">
                <Bookmark className={`h-4 w-4 ${saved ? "fill-[#6e56cf] text-[#6e56cf]" : "text-[#a1a1aa]"}`} />
              </button>
              <button className="btn-ghost px-1.5" title="Not for me" onClick={onDismiss} data-testid="feed-dismiss">
                <X className="h-4 w-4 text-[#a1a1aa]" />
              </button>
              {u.url && <a href={u.url} target="_blank" rel="noreferrer" className="px-1 text-[#6e56cf]"><ExternalLink className="h-3.5 w-3.5" /></a>}
            </span>
          </div>
          <h3 className={`mt-3 font-semibold leading-snug text-[#18181b] ${lead ? "text-[20px]" : "text-[15px]"}`}>{u.headline}</h3>
          {u.why_it_matters && <p className="mt-1.5 text-sm leading-relaxed text-[#4d4855]">{u.why_it_matters}</p>}
          {u.post_idea && (
            <div className="mt-3 flex items-start gap-2 rounded-xl bg-[#faf9f7] px-3.5 py-2.5 text-[13px] text-[#18181b]">
              <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#6e56cf]" />
              <span className="flex-1">{u.post_idea}</span>
              <button className="btn-ghost shrink-0 text-xs" onClick={() => nav("/studio")}>Draft it</button>
            </div>
          )}
        </div>
      </div>
    </motion.article>
  );
}

const store = (k, v) => { try { v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v); } catch { /* private mode */ } };
const readSet = (k) => { try { return new Set(JSON.parse(localStorage.getItem(k) || "[]")); } catch { return new Set(); } };

export default function Feed() {
  const [tab, setTab] = useState("today");
  const [field, setField] = useState(""); // "" = no filter = Muse Feed stream
  const [filtersOpen, setFiltersOpen] = useState(false); // tiny bar by default
  const [daily, setDaily] = useState(null);
  const [weekly, setWeekly] = useState(null);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState("");
  const [prompt, setPrompt] = useState("");
  const [editingPrompt, setEditingPrompt] = useState(false);
  const [saved, setSaved] = useState(() => readSet("postry-feed-saved"));
  const [dismissed, setDismissed] = useState(() => readSet("postry-feed-dismissed"));
  const { data: channels = [] } = useChannels();
  const { data: media = [] } = useMedia();
  const { data: posts } = usePosts(new URLSearchParams({ status: "published,scheduled,failed", channel_id: "" }).toString());
  const nav = useNavigate();
  const sorted = [...(posts || [])].sort((a, b) => (b.scheduled_at || "").localeCompare(a.scheduled_at || "")).slice(0, 5);

  const load = async (regen = false) => {
    setBusy(true); setFailed("");
    try {
      const q = field ? `?field=${field}` : "";
      const [{ data: d }, { data: w }] = await Promise.all([
        regen ? api.post(`/feed/today/regenerate${q}`) : api.get(`/feed/today${q}`),
        regen ? api.post("/feed/weekly/regenerate") : api.get("/feed/weekly"),
      ]);
      setDaily(d); setWeekly(w); setPrompt(d.prompt || "");
    } catch (e) { setFailed(errorMessage(e, "Couldn't load your Feed.")); }
    finally { setBusy(false); }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [field]);

  const savePrompt = async () => {
    try {
      await api.put("/feed/prompt", { prompt });
      setEditingPrompt(false);
      if (!field) load(true); // new prompt reshapes the default stream
    } catch (e) { setFailed(errorMessage(e, "Couldn't save your Feed prompt.")); }
  };
  const toggleIn = (set, setSet, key, id) => {
    const next = new Set(set); next.has(id) ? next.delete(id) : next.add(id);
    setSet(next); store(key, JSON.stringify([...next].slice(-200)));
  };

  const chooseField = (id) => { setField(id); setFiltersOpen(false); };
  const plan = weekly?.career_plan || {};
  const units = (daily?.units || []).filter((u) => !dismissed.has(u.headline));
  return (
    <div className="mx-auto max-w-3xl px-5 py-5 sm:px-8 sm:py-6" data-testid="feed-page">
      <PageHeader eyebrow="Feed · Free AI" title="Your daily Feed"
        description="News, trends and post ideas from your interests, written daily." />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {TABS.map(([k, l, Icon]) => (
          <button key={k} className="chip" data-active={tab === k} onClick={() => setTab(k)} data-testid={`feed-tab-${k}`}>
            <Icon className="mr-1 inline h-3.5 w-3.5" />{l}
          </button>
        ))}
        <button className="btn-ghost ml-auto text-xs" onClick={() => load(true)} disabled={busy} data-testid="feed-regenerate">
          <RefreshCw className={`mr-1 inline h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />Regenerate
        </button>
      </div>

      {daily?.all_fields && (
        <section className="lumen-card mb-3 overflow-hidden" data-testid="feed-fields" aria-label="Filter by field">
          <div className="flex items-center">
            <button type="button" aria-expanded={filtersOpen} aria-controls="feed-filter-panel"
              onClick={() => setFiltersOpen(!filtersOpen)} data-testid="feed-filter-toggle"
              className="flex min-w-0 flex-1 items-center gap-2 px-3.5 py-2 text-left">
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-[#6e56cf]" />
              <span className="text-[13px] font-semibold text-[#18181b]">Filter</span>
              <span className="truncate rounded-full bg-[#f3f0fb] px-2.5 py-0.5 text-[12px] font-semibold text-[#4c3f91]">
                {field ? daily.all_fields.find((f) => f.id === field)?.label : "My Feed"}
              </span>
              <span className="ml-auto hidden text-[12px] text-[#a1a1aa] sm:inline">20 fields</span>
              <ChevronDown className={`h-4 w-4 shrink-0 text-[#a1a1aa] transition-transform ${filtersOpen ? "rotate-180" : ""}`} />
            </button>
            {field && <button className="btn-ghost mr-2 shrink-0 text-xs" onClick={() => chooseField("")}>Clear filter</button>}
          </div>
          {filtersOpen && (
            <div id="feed-filter-panel" className="border-t border-[#f0eef6] px-4 pb-4 pt-3">
              <button aria-pressed={!field} onClick={() => chooseField("")}
                className={`flex w-full items-center gap-2.5 rounded-xl border px-3.5 py-2 text-left ${!field ? "border-[#6e56cf] bg-[#f3f0fb]" : "border-[#e3e0ee] bg-white"}`}>
                <Sparkles className="h-4 w-4 shrink-0 text-[#6e56cf]" />
                <span className="text-[13px] font-semibold text-[#18181b]">My Feed</span>
                <span className="truncate text-[12px] text-[#71717a]">No filter — written from your interests and Feed prompt</span>
              </button>
              <div className="mt-3 grid gap-x-6 gap-y-3.5 sm:grid-cols-2">
                {FIELD_GROUPS.map(([group, ids]) => (
                  <div key={group} role="group" aria-label={group}>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#8a8494]">{group}</p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {ids.map((id) => daily.all_fields.find((f) => f.id === id)).filter(Boolean).map((f) => (
                        <button key={f.id} className="chip" aria-pressed={field === f.id} data-active={field === f.id}
                          onClick={() => chooseField(field === f.id ? "" : f.id)}>{f.label}</button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {!field && tab === "today" && (
        <div className="lumen-card mb-3 px-3.5 py-2.5" data-testid="feed-prompt">
          {editingPrompt ? (
            <>
              <label className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#6e56cf]">Your Feed prompt</label>
              <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={3} maxLength={600}
                placeholder="e.g. AI tools for small creators, EV prices in Europe, one medicine breakthrough a day. Keep it practical, always a post angle."
                className="mt-2 w-full rounded-xl border border-[#e3e0ee] px-3.5 py-2.5 text-sm text-[#18181b]" />
              <div className="mt-2 flex gap-2">
                <button className="btn-primary text-xs" onClick={savePrompt}>Save & rebuild Feed</button>
                <button className="btn-ghost text-xs" onClick={() => setEditingPrompt(false)}>Cancel</button>
              </div>
            </>
          ) : (
            <button className="flex w-full items-center gap-2 text-left text-[13px] text-[#4d4855]" onClick={() => setEditingPrompt(true)}>
              <Sparkles className="h-4 w-4 shrink-0 text-[#6e56cf]" />
              <span className="min-w-0 flex-1 truncate">{prompt || "Tell your Feed what to watch — topics, tone, what to skip."}</span>
              <Pencil className="h-3.5 w-3.5 shrink-0 text-[#a1a1aa]" />
            </button>
          )}
        </div>
      )}

      {failed && <p className="mb-4 text-sm text-[#b42318]">{failed}</p>}
      {busy && !daily ? <LoadingRows rows={4} /> : tab === "today" ? (
        <>
          {daily?.briefing && (
            <div className="lumen-card mb-4 border-l-4 border-l-[#6e56cf] px-4 py-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#6e56cf]">Morning briefing · {daily.day}</p>
              <p className="mt-1.5 text-sm leading-relaxed text-[#18181b]">{daily.briefing}</p>
            </div>
          )}
          <div className="space-y-4">
            {units.map((u, i) => (
              <Unit key={u.headline} u={u} i={i} saved={saved.has(u.headline)}
                onSave={() => toggleIn(saved, setSaved, "postry-feed-saved", u.headline)}
                onDismiss={() => toggleIn(dismissed, setDismissed, "postry-feed-dismissed", u.headline)} />
            ))}
          </div>
          {!units.length && <EmptyState title="Quiet today" body="No headlines found yet — try Regenerate." />}
        </>
      ) : tab === "weekly" ? (
        <div className="space-y-4">
          <p className="flex items-center gap-2 text-sm text-[#71717a]"><CalendarDays className="h-4 w-4" />Week of {weekly?.week_of} · newest trends in your fields</p>
          {(weekly?.trends || []).map((t, i) => (
            <motion.article key={i} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="lumen-card overflow-hidden">
              {t.media && t.media.type !== "none" && <CardMedia media={t.media} lead title={t.trend} />}
              <div className="p-5">
                <span className="rounded-full bg-[#f3f0fb] px-2.5 py-1 text-[11px] font-semibold text-[#4c3f91]">{t.field_label}</span>
                <h3 className="mt-3 text-[15px] font-semibold text-[#18181b]">{t.trend}</h3>
                {t.signal && <p className="mt-1.5 text-sm text-[#4d4855]">{t.signal}</p>}
                {t.opportunity && <p className="mt-2 text-[13px] font-medium text-[#4c3f91]">Opportunity: {t.opportunity}</p>}
              </div>
            </motion.article>
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          {[["Keep up — weekly habits", plan.keep_up], ["Upgrade — skills next, in order", plan.upgrade], ["Next 30 days", plan.next_30_days]].map(([title, items]) => (
            <div key={title} className="lumen-card p-5">
              <h3 className="text-[15px] font-semibold text-[#18181b]">{title}</h3>
              <ul className="mt-2 space-y-1.5 text-sm text-[#4d4855]">
                {(items || []).map((x, i) => <li key={i} className="flex gap-2"><span className="text-[#6e56cf]">•</span>{x}</li>)}
              </ul>
            </div>
          ))}
          <div className="lumen-card p-5">
            <h3 className="flex items-center gap-2 text-[15px] font-semibold text-[#18181b]"><BookOpen className="h-4 w-4 text-[#6e56cf]" />Relevant courses to take</h3>
            <div className="mt-3 space-y-3">
              {(plan.courses || []).map((c, i) => (
                <div key={i} className="rounded-xl bg-[#faf9f7] px-4 py-3">
                  <div className="text-sm font-semibold text-[#18181b]">{c.title}</div>
                  <div className="mt-0.5 text-[12px] text-[#71717a]">{c.provider} · {c.time}</div>
                  {c.why && <div className="mt-1 text-[13px] text-[#4d4855]">{c.why}</div>}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {sorted.length > 0 && (
        <>
          <h2 className="mb-4 mt-10 text-sm font-semibold uppercase tracking-[0.14em] text-[#8a8494]">Your posts</h2>
          <div className="space-y-5">
            {sorted.map((p) => {
              const chs = p.channel_ids.map((id) => channels.find((c) => c.id === id)).filter(Boolean);
              const m = media.filter((x) => p.media_ids.includes(x.id));
              return (
                <article key={p.id} className="lumen-card overflow-hidden">
                  <div className="flex items-center gap-3 px-5 pt-4">
                    <div className="flex -space-x-1.5">{chs.map((c) => <PlatformGlyph key={c.id} platform={c.platform} size={26} className="ring-2 ring-white" />)}</div>
                    <div className="min-w-0 flex-1"><div className="truncate text-[13px] font-semibold">{chs.map((c) => c.display_name).join(", ")}</div>
                      <div className="font-mono text-[10px] text-[#a1a1aa]">{fmtDateTime(p.scheduled_at)}</div></div>
                    <SampleBadge show={p.is_sample} /><StatusPill status={p.status} />
                  </div>
                  <p className="whitespace-pre-wrap px-5 py-3 text-sm leading-relaxed text-[#18181b]">{p.caption}</p>
                  {m.length > 0 && <MediaThumb media={m[0]} className="aspect-[16/9] w-full" />}
                  <div className="flex items-center gap-5 border-t border-[#f4f4f5] px-5 py-2.5 text-xs text-[#71717a]">
                    {p.engagement ? (<>
                      <span className="flex items-center gap-1"><Heart className="h-3.5 w-3.5" />{p.engagement.likes}</span>
                      <span className="flex items-center gap-1"><MessageCircle className="h-3.5 w-3.5" />{p.engagement.comments}</span>
                      <span className="flex items-center gap-1"><Repeat2 className="h-3.5 w-3.5" />{p.engagement.shares}</span>
                    </>) : <span>{p.status === "published" ? "Engagement data not available for this channel" : "Not published yet"}</span>}
                    {p.status !== "published" && <button className="btn-ghost ml-auto" onClick={() => nav(`/studio?post=${p.id}`)}>Open in Studio</button>}
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
