import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { Bookmark, ChevronDown, ExternalLink, GraduationCap, Heart, MessageCircle, Pencil, Play, RefreshCw, Repeat2, SlidersHorizontal, Sparkles, TrendingUp, X } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { fmtDateTime } from "@/lib/constants";
import { useChannels, useMedia, usePosts } from "@/lib/queries";
import { EmptyState, LoadingRows, MediaThumb, PlatformGlyph, SampleBadge, StatusPill } from "@/components/common";

/* Editorial Feed — illustration-led magazine layout.
   Fine-line SVG system: #1d1830 ink, #6e56cf / #f1edfd violet accents
   on #faf9f7 warm stone. Instrument Serif (upright) headlines,
   Instrument Sans UI. Inline font styles are deliberate: workspace.css
   forces [class*="font-serif"] to sans, so serif is set by style. */
const SERIF = { fontFamily: "'Instrument Serif', Georgia, serif", fontStyle: "normal", fontWeight: 400 };
const SANS = { fontFamily: "'Instrument Sans', -apple-system, 'Segoe UI', sans-serif" };
const INK = "#1d1830", VIOLET = "#6e56cf", VIOLET_SOFT = "#f1edfd", STONE = "#faf9f7";

// Professionally organised filters, collapsed by default into one tiny
// bar so the Feed itself is visible as soon as the page opens.
const FIELD_GROUPS = [
  ["Technology & Science", ["tech_ai", "engineering", "science", "energy_climate"]],
  ["Business & Money", ["business_startups", "marketing_growth", "finance_investing", "ecommerce_products", "real_estate"]],
  ["Health & Life", ["medicine", "lifestyle_wellness", "fitness_sports"]],
  ["Industry & World", ["automobile", "agriculture", "law_policy", "news_commentary"]],
  ["Creative & Culture", ["design_creativity", "education", "entertainment_culture", "travel_food"]],
];
const TABS = [["today", "Today", Sparkles], ["weekly", "Weekly trends", TrendingUp], ["career", "Career plan", GraduationCap]];

/* ---- Fine-line illustration system: one motif per field (all 20),
   3 deterministic variations chosen by hashing the headline, so the
   same story always gets the same illustration. ---- */
const hashOf = (s = "") => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; };

// Motif paths drawn in a 320x200 viewBox, centred near (160,100).
const MOTIFS = {
  tech_ai: ["M160 42 L196 100 L160 158 L124 100 Z", "M124 100 H196", "M160 42 V158"],
  engineering: ["M96 158 V84 L160 52 L224 84 V158", "M96 116 H224", "M132 158 V116 M188 158 V116", "M160 52 V34"],
  science: ["M138 38 H182 M150 38 V86 L112 152 a10 10 0 0 0 9 14 h78 a10 10 0 0 0 9-14 L170 86 V38", "M126 128 H194", "M146 146 h.1 M172 138 h.1"],
  energy_climate: ["M160 44 a34 34 0 1 0 0 68 a34 34 0 1 0 0-68", "M160 22 V36 M160 120 V134 M98 78 h14 M208 78 h14 M116 34 l10 10 M194 112 l10 10 M204 34 l-10 10 M126 112 l-10 10", "M84 168 q24-14 48 0 t48 0 t48 0 t48 0"],
  business_startups: ["M104 158 L196 62 q26-8 34 2 q2 10-8 30 L128 166 q-18 4-26-2 q-2-8 2-6", "M128 140 q-22 4-30 26 q22-4 36-18", "M188 84 a10 10 0 1 0 .1 0"],
  marketing_growth: ["M92 164 V138 M132 164 V116 M172 164 V92 M212 164 V66", "M84 128 L140 100 L178 110 L232 52", "M214 50 h20 v20"],
  finance_investing: ["M160 44 a56 56 0 1 0 .1 0", "M160 76 V132 M182 92 q-4-14-22-14 q-20 0-20 16 q0 14 20 18 q20 4 20 18 q0 16-20 16 q-18 0-22-14"],
  ecommerce_products: ["M96 78 h128 l-12 72 a12 12 0 0 1-12 10 H120 a12 12 0 0 1-12-10 Z", "M132 78 a28 28 0 0 1 56 0", "M128 112 h64"],
  real_estate: ["M84 108 L160 48 L236 108", "M104 92 V164 H216 V92", "M144 164 V124 h32 v40", "M122 108 h.1 M198 108 h.1"],
  medicine: ["M108 132 L188 52 a26 26 0 0 1 37 37 L145 169 a26 26 0 0 1-37-37 Z", "M126 114 L206 70", "M84 176 h34 l10-16 14 28 10-12 h84"],
  lifestyle_wellness: ["M160 158 q-52-8-66-52 q44 4 66 34 q22-30 66-34 q-14 44-66 52", "M160 158 V96", "M160 96 q-26-20-20-48 q28 8 20 48 q-8-40 20-48 q6 28-20 48"],
  fitness_sports: ["M72 100 H248", "M92 74 V126 M116 62 V138 M204 62 V138 M228 74 V126", "M116 100 H204"],
  automobile: ["M76 138 q4-34 34-40 l18-26 a14 14 0 0 1 12-6 h44 a14 14 0 0 1 12 7 l16 25 q30 6 34 40", "M72 138 h176 v20 H72 Z", "M112 158 a16 16 0 1 0 .1 0 M208 158 a16 16 0 1 0 .1 0", "M128 98 h64"],
  agriculture: ["M160 168 V84", "M160 116 q-40 2-52-34 q38-2 52 34 M160 96 q40 2 52-34 q-38-2-52 34", "M160 84 q-18-26 0-48 q18 22 0 48", "M84 176 q24-12 48 0 t48 0 t48 0 t48 0"],
  law_policy: ["M160 40 V164 M104 164 h112", "M84 66 H236", "M104 66 L76 116 a28 14 0 0 0 56 0 Z M216 66 L188 116 a28 14 0 0 0 56 0 Z", "M160 40 a8 8 0 1 0 .1 0"],
  news_commentary: ["M92 52 h116 v112 H92 Z", "M208 84 h24 v66 a14 14 0 0 1-14 14 h-10", "M108 76 h84 M108 96 h84 M108 116 h56", "M108 62 h.1"],
  design_creativity: ["M196 44 l28 28-96 96-38 10 10-38 Z", "M178 62 l28 28", "M84 176 q38-18 76 0 t76 0"],
  education: ["M160 66 q-34-20-68-12 V158 q34-8 68 12 q34-20 68-12 V54 q-34-8-68 12", "M160 66 V170", "M108 84 q26-6 40 4 M172 88 q14-10 40-4"],
  entertainment_culture: ["M84 60 h152 v96 H84 Z", "M84 84 h152 M108 60 v24 M140 60 v24 M180 60 v24 M212 60 v24 M108 132 v24 M140 132 v24 M180 132 v24 M212 132 v24", "M148 96 l36 20-36 20 Z"],
  travel_food: ["M160 44 a56 56 0 1 0 .1 0", "M104 100 h112 M160 44 q34 28 34 56 q0 28-34 56 q-34-28-34-56 q0-28 34-56", "M118 62 q42 18 84 0 M118 138 q42-18 84 0"],
};
const FALLBACK = MOTIFS.news_commentary;
// Weekly trends carry field_label without the field id — map labels back.
const LABEL_TO_FIELD = {
  "AI": "tech_ai", "Automobile Industry": "automobile", "Medicine": "medicine",
  "Business & Startups": "business_startups", "Marketing & Growth": "marketing_growth",
  "Finance & Investing": "finance_investing", "Education": "education",
  "Design & Creativity": "design_creativity", "E-commerce & Products": "ecommerce_products",
  "Lifestyle & Wellness": "lifestyle_wellness", "Entertainment & Culture": "entertainment_culture",
  "Travel & Food": "travel_food", "Fitness & Sports": "fitness_sports",
  "News & Commentary": "news_commentary", "Engineering": "engineering",
  "Energy & Climate": "energy_climate", "Real Estate": "real_estate",
  "Law & Policy": "law_policy", "Agriculture & Food Tech": "agriculture",
  "Science & Space": "science",
};

function EditorialIllustration({ field, headline = "", className = "" }) {
  const variant = hashOf(headline || field || "") % 3;
  const paths = MOTIFS[field] || MOTIFS[LABEL_TO_FIELD[field]] || FALLBACK;
  return (
    <svg viewBox="0 0 320 200" role="img" aria-label="" className={className}
      style={{ background: STONE, display: "block", width: "100%", height: "100%" }}>
      <circle cx={variant === 1 ? 196 : 160} cy="100" r="62" fill={VIOLET_SOFT} />
      {variant === 0 && <ellipse cx="160" cy="100" rx="118" ry="42" fill="none" stroke={INK} strokeWidth="1" strokeDasharray="2 5" transform="rotate(-14 160 100)" />}
      {variant === 1 && <g stroke={INK} strokeWidth="1"><path d="M52 176 h216" /><path d="M66 176 v-22 M86 176 v-34 M234 176 v-28 M254 176 v-16" /></g>}
      {variant === 2 && <g fill={VIOLET}><circle cx="66" cy="52" r="3" /><circle cx="256" cy="66" r="4" /><circle cx="238" cy="150" r="3" /><path d="M84 150 h12 M90 144 v12 M244 40 h12 M250 34 v12" stroke={INK} strokeWidth="1.2" /></g>}
      <g fill="none" stroke={INK} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        {paths.map((d, i) => <path key={i} d={d} />)}
      </g>
      <circle cx={variant === 2 ? 84 : 248} cy="46" r="5" fill={VIOLET} />
      <path d="M44 182 h232" stroke={INK} strokeWidth="1" />
    </svg>
  );
}

// Video keeps its real, playable thumbnail — never replaced by art.
function CardMedia({ media, title, tall }) {
  const [playing, setPlaying] = useState(false);
  if (!media || media.type !== "video") return null;
  const cls = tall ? "h-full min-h-[260px] w-full" : "aspect-[16/9] w-full";
  if (playing && media.embed_url) {
    return <iframe title={title} src={`${media.embed_url}?autoplay=1`} allow="autoplay; encrypted-media" allowFullScreen className={`${cls} bg-black`} />;
  }
  if (playing && media.video_url) {
    return <video src={media.video_url} poster={media.image_url || undefined} controls autoPlay className={`${cls} bg-black object-cover`} />;
  }
  return (
    <button type="button" onClick={() => setPlaying(true)}
      className={`relative block overflow-hidden bg-[#1d1830] ${cls}`} aria-label="Play video">
      {media.image_url
        ? <img src={media.image_url} alt="" loading="lazy" className="h-full w-full object-cover" />
        : <span className="flex h-full min-h-[168px] items-center justify-center text-[#c9c4dd]"><Play className="h-8 w-8" /></span>}
      <span className="absolute inset-0 flex items-center justify-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/55 text-white"><Play className="ml-0.5 h-5 w-5" /></span>
        <span className="absolute bottom-2.5 left-2.5 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">Video</span>
      </span>
    </button>
  );
}
const isVideo = (u) => u?.media?.type === "video";

function Actions({ u, saved, onSave, onDismiss }) {
  return (
    <span className="ml-auto flex items-center gap-1">
      <button className="btn-ghost px-1.5" title={saved ? "Saved" : "Save"} onClick={onSave} data-testid="feed-save">
        <Bookmark className={`h-4 w-4 ${saved ? "fill-[#6e56cf] text-[#6e56cf]" : "text-[#a1a1aa]"}`} />
      </button>
      <button className="btn-ghost px-1.5" title="Not for me" onClick={onDismiss} data-testid="feed-dismiss">
        <X className="h-4 w-4 text-[#a1a1aa]" />
      </button>
      {u.url && <a href={u.url} target="_blank" rel="noreferrer" className="px-1 text-[#6e56cf]" aria-label="Open source"><ExternalLink className="h-3.5 w-3.5" /></a>}
    </span>
  );
}

function PostIdea({ u, lead }) {
  const nav = useNavigate();
  if (!u.post_idea) return null;
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl bg-[#faf9f7] px-4 py-3">
      <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#6e56cf]">
        <Sparkles className="h-3 w-3" /> Post idea
      </span>
      <span className="min-w-0 flex-1 text-[14px] leading-snug text-[#1d1830]" style={SERIF}>{u.post_idea}</span>
      <button onClick={() => nav("/studio")} data-testid="feed-draft"
        className={lead ? "rounded-full bg-[#6e56cf] px-4 py-2 text-xs font-semibold text-white" : "text-xs font-semibold text-[#6e56cf]"}>
        Draft it →
      </button>
    </div>
  );
}

function Eyebrow({ u }) {
  return (
    <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#6e56cf]">
      {u.field_label}{u.source ? <span className="font-semibold text-[#8a8494]"> · {u.source}</span> : null}
    </p>
  );
}

function LeadStory({ u, saved, onSave, onDismiss }) {
  return (
    <motion.article initial={false} animate={{ opacity: 1, y: 0 }}
      className="lumen-card overflow-hidden" data-testid="feed-unit">
      <div className="grid md:grid-cols-2">
        <div className="min-h-[220px]">
          {isVideo(u) ? <CardMedia media={u.media} title={u.headline} tall />
            : <EditorialIllustration field={u.field} headline={u.headline} />}
        </div>
        <div className="flex flex-col p-6 sm:p-8">
          <div className="flex items-start gap-2"><Eyebrow u={u} /><Actions u={u} saved={saved} onSave={onSave} onDismiss={onDismiss} /></div>
          <h3 className="mt-3 text-[30px] leading-[1.12] text-[#1d1830] sm:text-[34px]" style={SERIF}>{u.headline}</h3>
          {u.why_it_matters && (
            <p className="mt-3 text-sm leading-relaxed text-[#4d4855]">
              <strong className="text-[#1d1830]">Why it matters:</strong> {u.why_it_matters}
            </p>
          )}
          <PostIdea u={u} lead />
        </div>
      </div>
    </motion.article>
  );
}

// Magazine cards: illustrated, typographic (every third), or real video.
function Unit({ u, i, saved, onSave, onDismiss }) {
  const typographic = !isVideo(u) && i % 3 === 1;
  return (
    <motion.article initial={false} animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(i * 0.04, 0.4) }}
      className={`lumen-card flex flex-col overflow-hidden ${typographic ? "border-t-4 border-t-[#6e56cf]" : ""}`}
      data-testid="feed-unit">
      {isVideo(u) ? <CardMedia media={u.media} title={u.headline} />
        : !typographic && (
          <div className="aspect-[16/10]"><EditorialIllustration field={u.field} headline={u.headline} /></div>
        )}
      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-start gap-2"><Eyebrow u={u} /><Actions u={u} saved={saved} onSave={onSave} onDismiss={onDismiss} /></div>
        {typographic && <span className="mt-2 text-[34px] leading-none text-[#6e56cf]" style={SERIF}>“</span>}
        <h3 className={`mt-2 leading-snug text-[#1d1830] ${typographic ? "text-[26px]" : "text-[22px]"}`} style={SERIF}>{u.headline}</h3>
        {u.why_it_matters && (
          <p className="mt-2 text-sm leading-relaxed text-[#4d4855]">
            <strong className="text-[#1d1830]">Why it matters:</strong> {u.why_it_matters}
          </p>
        )}
        <div className="mt-auto"><PostIdea u={u} /></div>
      </div>
    </motion.article>
  );
}

const store = (k, v) => { try { v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v); } catch { /* private mode */ } };
const readSet = (k) => { try { return new Set(JSON.parse(localStorage.getItem(k) || "[]")); } catch { return new Set(); } };
const num = (i) => String(i + 1).padStart(2, "0");

function CareerCard({ index, title, sub, field, children }) {
  return (
    <section className="lumen-card p-6 sm:p-7">
      <div className="flex items-start justify-between">
        <span className="text-[34px] leading-none text-[#6e56cf]" style={SERIF}>{num(index)}</span>
        <span className="h-14 w-20 overflow-hidden rounded-xl border border-[#f0eef6]">
          <EditorialIllustration field={field} headline={title} />
        </span>
      </div>
      <h3 className="mt-5 text-[26px] leading-tight text-[#1d1830]" style={SERIF}>{title}</h3>
      <p className="mt-1 text-[13px] text-[#8a8494]">{sub}</p>
      <div className="mt-4">{children}</div>
    </section>
  );
}
const LetterList = ({ items }) => (
  <ul>
    {(items || []).map((x, i) => (
      <li key={i} className="flex gap-4 border-t border-[#f0eef6] py-3 text-sm leading-relaxed text-[#2b2735]">
        <span className="text-[#6e56cf]" style={SERIF}>{String.fromCharCode(97 + i)}</span>{x}
      </li>
    ))}
  </ul>
);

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
  const lead = units.find((u) => u.kind === "lead") || units[0];
  const rest = units.filter((u) => u !== lead);
  const todayLabel = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  const unitProps = (u) => ({
    saved: saved.has(u.headline),
    onSave: () => toggleIn(saved, setSaved, "postry-feed-saved", u.headline),
    onDismiss: () => toggleIn(dismissed, setDismissed, "postry-feed-dismissed", u.headline),
  });

  return (
    <div className="mx-auto max-w-6xl px-5 py-6 sm:px-8 sm:py-8" style={SANS} data-testid="feed-page">
      {/* Masthead */}
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[#e6e2f2] pb-5">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#6e56cf]">Feed · Free AI</p>
          <h1 className="mt-2 text-[42px] leading-none text-[#1d1830] sm:text-[52px]" style={SERIF}>Your daily Feed</h1>
          <p className="mt-2 text-sm text-[#71717a]">
            {tab === "career" ? "Weekly trends become a plan: keep up, upgrade, courses to take."
              : "News, trends and post ideas from your interests, written daily."}
          </p>
        </div>
        <div className="text-left sm:text-right">
          <p className="text-[13px] font-bold tracking-wide text-[#1d1830]">{daily?.day || todayLabel}</p>
          <p className="mt-0.5 text-[12px] text-[#8a8494]">Morning edition</p>
        </div>
      </header>

      {/* Tabs */}
      <div className="mb-3 mt-5 flex flex-wrap items-center gap-2">
        <div className="flex rounded-full border border-[#e6e2f2] bg-white p-1">
          {TABS.map(([k, l, Icon]) => (
            <button key={k} onClick={() => setTab(k)} data-testid={`feed-tab-${k}`} aria-pressed={tab === k}
              className={`whitespace-nowrap rounded-full px-3 py-2 text-[12px] sm:px-4 sm:text-[13px] font-semibold ${tab === k ? "bg-[#1d1830] text-white" : "text-[#71717a]"}`}>
              <Icon className="mr-1.5 hidden h-3.5 w-3.5 sm:inline" />{l}
            </button>
          ))}
        </div>
        <button className="btn-ghost ml-auto rounded-full border border-[#e6e2f2] bg-white px-4 py-2 text-xs"
          onClick={() => load(true)} disabled={busy} data-testid="feed-regenerate">
          <RefreshCw className={`mr-1 inline h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />Regenerate
        </button>
      </div>

      {/* Tiny filter bar */}
      {daily?.all_fields && (
        <section className="lumen-card mb-3 overflow-hidden" data-testid="feed-fields" aria-label="Filter by field">
          <div className="flex items-center">
            <button type="button" aria-expanded={filtersOpen} aria-controls="feed-filter-panel"
              onClick={() => setFiltersOpen(!filtersOpen)} data-testid="feed-filter-toggle"
              className="flex min-w-0 flex-1 items-center gap-2 px-3.5 py-2.5 text-left">
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-[#6e56cf]" />
              <span className="text-[13px] font-semibold text-[#18181b]">Filter</span>
              <span className="truncate rounded-full bg-[#f1edfd] px-2.5 py-0.5 text-[12px] font-semibold text-[#4c3f91]">
                {field ? daily.all_fields.find((f) => f.id === field)?.label : "My Feed"}
              </span>
              {!field && prompt && <span className="hidden min-w-0 flex-1 truncate text-[12px] text-[#8a8494] lg:inline">{prompt}</span>}
              <span className="ml-auto shrink-0 text-[12px] text-[#a1a1aa]">20 fields</span>
              <ChevronDown className={`h-4 w-4 shrink-0 text-[#a1a1aa] transition-transform ${filtersOpen ? "rotate-180" : ""}`} />
            </button>
            {field && <button className="btn-ghost mr-2 shrink-0 text-xs" onClick={() => chooseField("")}>Clear filter</button>}
          </div>
          {filtersOpen && (
            <div id="feed-filter-panel" className="border-t border-[#f0eef6] px-4 pb-4 pt-3">
              <button aria-pressed={!field} onClick={() => chooseField("")}
                className={`flex w-full items-center gap-2.5 rounded-xl border px-3.5 py-2 text-left ${!field ? "border-[#6e56cf] bg-[#f1edfd]" : "border-[#e3e0ee] bg-white"}`}>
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

      {/* Feed prompt */}
      {!field && tab === "today" && (
        <div className="lumen-card mb-4 px-3.5 py-2.5" data-testid="feed-prompt">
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
          {/* Morning Briefing — In this issue */}
          {(daily?.briefing || units.length > 0) && (
            <section className="lumen-card mb-8 overflow-hidden border-l-4 border-l-[#6e56cf]" data-testid="feed-briefing">
              <div className="grid md:grid-cols-[1.3fr_1fr_1fr_1fr]">
                <div className="p-6">
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#6e56cf]">Morning briefing · In this issue</p>
                  <h2 className="mt-2 text-[28px] leading-tight text-[#1d1830]" style={SERIF}>Three stories worth your morning</h2>
                  {daily?.briefing && <p className="mt-2 text-sm leading-relaxed text-[#4d4855]">{daily.briefing}</p>}
                </div>
                {units.slice(0, 3).map((u, i) => (
                  <div key={u.headline} className="flex flex-col border-t border-[#f0eef6] p-6 md:border-l md:border-t-0">
                    <span className="text-[30px] leading-none text-[#6e56cf]" style={SERIF}>{num(i)}</span>
                    <p className="mt-3 flex-1 text-[17px] leading-snug text-[#1d1830]" style={SERIF}>{u.headline}</p>
                    <span className="mt-4 w-fit rounded-full bg-[#f1edfd] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[#4c3f91]">{u.field_label}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {lead && (
            <>
              <div className="mb-4 flex items-baseline justify-between">
                <h2 className="text-[24px] text-[#1d1830]" style={SERIF}>Lead story
                  <span className="ml-3 align-middle text-[10px] font-bold uppercase tracking-[0.16em] text-[#6e56cf]" style={SANS}>01 · Today</span>
                </h2>
              </div>
              <LeadStory u={lead} {...unitProps(lead)} />
            </>
          )}

          {rest.length > 0 && (
            <>
              <div className="mb-4 mt-10 flex items-baseline justify-between">
                <h2 className="text-[24px] text-[#1d1830]" style={SERIF}>More in this issue</h2>
                <span className="text-[12px] text-[#8a8494]">Stories {num(1)} — {num(rest.length)}</span>
              </div>
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {rest.map((u, i) => <Unit key={u.headline} u={u} i={i} {...unitProps(u)} />)}
              </div>
            </>
          )}
          {!units.length && <EmptyState title="Quiet today" body="No headlines found yet — try Regenerate." />}
        </>
      ) : tab === "weekly" ? (
        <>
          <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-[28px] text-[#1d1830]" style={SERIF}>Weekly trends</h2>
            <span className="text-[12px] text-[#8a8494]">Week of {weekly?.week_of} · newest trends in your fields</span>
          </div>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {(weekly?.trends || []).map((t, i) => (
              <motion.article key={i} initial={false} animate={{ opacity: 1, y: 0 }}
                className="lumen-card flex flex-col overflow-hidden">
                {t.media?.type === "video"
                  ? <CardMedia media={t.media} title={t.trend} />
                  : <div className="aspect-[16/10]"><EditorialIllustration field={t.field || t.field_label} headline={t.trend} /></div>}
                <div className="flex flex-1 flex-col p-5">
                  <div className="flex items-center justify-between">
                    <span className="text-[24px] leading-none text-[#6e56cf]" style={SERIF}>{num(i)}</span>
                    <span className="rounded-full bg-[#f1edfd] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[#4c3f91]">{t.field_label}</span>
                  </div>
                  <h3 className="mt-3 text-[22px] leading-snug text-[#1d1830]" style={SERIF}>{t.trend}</h3>
                  {t.signal && <p className="mt-2 text-sm leading-relaxed text-[#4d4855]">{t.signal}</p>}
                  {t.opportunity && (
                    <p className="mt-auto pt-4 text-[13px] leading-relaxed text-[#4c3f91]">
                      <span className="font-bold uppercase tracking-[0.12em] text-[10px]">Opportunity · </span>{t.opportunity}
                    </p>
                  )}
                </div>
              </motion.article>
            ))}
          </div>
          {!(weekly?.trends || []).length && <EmptyState title="No trends yet" body="Try Regenerate to build this week's trends." />}
        </>
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          <CareerCard index={0} title="Keep up" sub="Weekly habits that keep you current" field="energy_climate">
            <LetterList items={plan.keep_up} />
          </CareerCard>
          <CareerCard index={1} title="Upgrade" sub="Skills next, in order" field="marketing_growth">
            <LetterList items={plan.upgrade} />
          </CareerCard>
          <CareerCard index={2} title="Relevant courses" sub="Matched to this week's trends in your Feed" field="education">
            <div>
              {(plan.courses || []).map((c, i) => (
                <div key={i} className="border-t border-[#f0eef6] py-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[19px] leading-snug text-[#1d1830]" style={SERIF}>{c.title}</span>
                    {c.provider && <span className="rounded-full bg-[#f1edfd] px-2.5 py-0.5 text-[11px] font-semibold text-[#4c3f91]">{c.provider}</span>}
                    {c.time && <span className="rounded-full border border-[#e6e2f2] px-2.5 py-0.5 text-[11px] text-[#71717a]">{c.time}</span>}
                  </div>
                  {c.why && <p className="mt-1 text-[13px] text-[#4d4855]"><strong className="text-[#1d1830]">Why now:</strong> {c.why}</p>}
                </div>
              ))}
            </div>
          </CareerCard>
          <CareerCard index={3} title="Next 30 days" sub="A four-week plan built from your fields" field="news_commentary">
            <ul>
              {(plan.next_30_days || []).map((x, i) => (
                <li key={i} className="flex gap-4 border-t border-[#f0eef6] py-3 text-sm leading-relaxed text-[#2b2735]">
                  <span className="shrink-0 text-[10px] font-bold uppercase tracking-[0.14em] text-[#6e56cf]">Week {i + 1}</span>{x}
                </li>
              ))}
            </ul>
          </CareerCard>
        </div>
      )}

      {/* Your posts — unchanged behaviour, editorial heading */}
      {sorted.length > 0 && (
        <>
          <h2 className="mb-4 mt-12 text-[24px] text-[#1d1830]" style={SERIF}>Your posts</h2>
          <div className="grid gap-5 lg:grid-cols-2">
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
