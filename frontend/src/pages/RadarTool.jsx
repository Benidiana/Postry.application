import { useMemo, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { cn } from "@/lib/utils";
import PostryLogo from "@/components/brand/PostryLogo";
import "@/radar.css";

const TOOLS = [
  {
    slug: "listening",
    title: "Social Listening",
    kicker: "Topic radar",
    blurb: "Watch keywords, your brand and competitors. Scan the conversation, then shape a take in your voice — outside the workspace.",
  },
  {
    slug: "monitoring",
    title: "Media Monitoring",
    kicker: "Mentions & news",
    blurb: "Surface mentions and stories that name you or your niche, so nothing important slips while you’re writing.",
  },
  {
    slug: "ratings",
    title: "Social content ratings",
    kicker: "Post score",
    blurb: "Rank posts by engagement and novelty. Keep the strong ones as references for this week’s drafts.",
  },
  {
    slug: "feedback",
    title: "Customer Feedback Analytics",
    kicker: "Themes from replies",
    blurb: "Cluster public reply language into themes. Use the pattern as an opener you’d put your name on.",
  },
];

const LISTENING_SEED = [
  { who: "@mira · LinkedIn", text: "We stopped discounting. Revenue held. The people who left were never going to refer anyone.", tag: "Brand", sentiment: "pos" },
  { who: "@noah · X", text: "Everyone’s talking about ‘voice’ tools. Most still write like a press release.", tag: "Niche", sentiment: "mix" },
  { who: "@fieldwork · Bluesky", text: "Three roasters, one rule: if you can’t taste it, don’t write it.", tag: "Competitor", sentiment: "pos" },
  { who: "@lena · X", text: "Another AI that promises ‘your voice’ and ships generic hooks.", tag: "Brand", sentiment: "neg" },
];

const MONITOR_SEED = [
  { source: "Mention · LinkedIn", title: "Tagged you on a client win thread", body: "“@you nailed the brief — this is the post that closed the renewal.”", when: "2h" },
  { source: "News · TechBrief", title: "Creators ditch blank-box writers", body: "Weekly drafting tools that start from notes are picking up among boutique studios.", when: "5h" },
  { source: "Mention · X", title: "Quote-posted your Friday take", body: "“This is the opposite of engagement bait.”", when: "Yesterday" },
  { source: "News · Operator Digest", title: "Price as a filter", body: "Operators are writing more candidly about who they refuse to serve.", when: "Yesterday" },
];

const RATING_SEED = [
  { title: "Cheap customers ask for the most", score: 92, why: "Sharp opener · high saves · reusable take", channel: "X" },
  { title: "I posted every day for a year. Most of it was filler.", score: 88, why: "Story + number · comment magnet", channel: "LinkedIn" },
  { title: "Excited to announce our new AI-powered…", score: 31, why: "Template tone · low dwell", channel: "LinkedIn" },
  { title: "Behind the quote: three rounds, one blunt email", score: 79, why: "Specific scene · shareable", channel: "Instagram" },
];

const FEEDBACK_SEED = [
  "“Can you make Thursday shorter?”",
  "“This still sounds like a brochure.”",
  "“Love the price-as-filter line — more of that.”",
  "“When do you post? Mornings get buried for us.”",
  "“Clients ask what changed after we stopped discounting.”",
  "“Too many emojis in the draft.”",
];

function sentimentClass(s) {
  if (s === "pos") return "is-pos";
  if (s === "neg") return "is-neg";
  return "is-mix";
}

function Shell({ children, active }) {
  return (
    <div className="rd">
      <header className="rd-nav">
        <div className="w">
          <a className="rd-logo" href="/welcome.html" aria-label="Postry home"><PostryLogo variant="lockup" tone="light" size={32} decorative /></a>
          <nav className="rd-nav-links" aria-label="Radar tools">
            {TOOLS.map((t) => (
              <Link key={t.slug} to={`/radar/${t.slug}`} className={cn(active === t.slug && "is-on")}>
                {t.title}
              </Link>
            ))}
          </nav>
          <div className="rd-nav-actions">
            <a className="btn gl sm" href="/welcome.html#radar">All Radar</a>
            <a className="btn cr sm" href="/welcome.html">Marketing</a>
          </div>
        </div>
      </header>
      <main className="rd-main">
        <div className="w">{children}</div>
      </main>
    </div>
  );
}

function ListeningTool() {
  const [q, setQ] = useState("voice · pricing · competitor");
  const [ran, setRan] = useState(true);
  const [draft, setDraft] = useState("");
  const hits = useMemo(() => {
    const terms = q.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    if (!terms.length) return LISTENING_SEED;
    return LISTENING_SEED.filter((row) => terms.some((t) => `${row.text} ${row.tag}`.toLowerCase().includes(t)));
  }, [q]);

  return (
    <>
      <p className="rd-lab">Radar · Social Listening</p>
      <div className="rd-hero">
        <div>
          <h1>Hear the topic. <em>Write the take.</em></h1>
          <p className="rd-sub">Scan brand, niche and competitor language. Nothing here posts to a network — it’s a public listening desk.</p>
        </div>
        <div className="rd-panel">
          <h3>Query</h3>
          <p className="hint">Try brand, niche, or a competitor phrase.</p>
          <div className="rd-field">
            <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Listening query" data-testid="radar-listening-query" />
            <button type="button" className="btn cr" data-testid="radar-listening-run" onClick={() => setRan(true)}>Scan</button>
          </div>
          <div className="rd-chips">
            {["voice", "pricing", "discounting", "competitor"].map((c) => (
              <button key={c} type="button" className={cn("rd-chip", q.includes(c) && "is-on")} onClick={() => setQ(c)}>{c}</button>
            ))}
          </div>
        </div>
      </div>
      <div className="rd-panel">
        <h3>Conversation</h3>
        <p className="hint">{ran ? `${hits.length} matching posts` : "Run a scan to load sample conversation."}</p>
        {!ran || !hits.length ? (
          <div className="rd-empty">No matches in this sample set. Broaden the query.</div>
        ) : (
          <div className="rd-list">
            {hits.map((row) => (
              <article key={row.text} className="rd-item">
                <b>{row.who}</b>
                <p>{row.text}</p>
                <div className="meta">
                  <span className="rd-pill">{row.tag}</span>
                  <span className={cn("rd-pill", sentimentClass(row.sentiment))}>{row.sentiment}</span>
                  <button
                    type="button"
                    className="btn gl sm"
                    onClick={() => setDraft(`People are saying: “${row.text}”\n\nMy take: `)}
                  >
                    Draft from this
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
        <div className={cn("rd-out", !draft && "is-empty")} data-testid="radar-listening-draft">
          {draft || "Pick a post and draft a take here."}
        </div>
      </div>
    </>
  );
}

function MonitoringTool() {
  const [filter, setFilter] = useState("all");
  const rows = MONITOR_SEED.filter((r) => filter === "all" || r.source.toLowerCase().includes(filter));
  return (
    <>
      <p className="rd-lab">Radar · Media Monitoring</p>
      <div className="rd-hero">
        <div>
          <h1>Mentions and stories, <em>in one desk.</em></h1>
          <p className="rd-sub">Sample monitoring feed — channel tags and news blurbs you can triage before you write.</p>
        </div>
        <div className="rd-panel">
          <h3>Filters</h3>
          <p className="hint">Switch between mentions and news.</p>
          <div className="rd-chips">
            {[
              ["all", "All"],
              ["mention", "Mentions"],
              ["news", "News"],
            ].map(([id, label]) => (
              <button key={id} type="button" className={cn("rd-chip", filter === id && "is-on")} onClick={() => setFilter(id)} data-testid={`radar-monitor-${id}`}>
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="rd-list">
        {rows.map((row) => (
          <article key={row.title} className="rd-item">
            <b>{row.title}</b>
            <p>{row.body}</p>
            <div className="meta">
              <span className="rd-pill">{row.source}</span>
              <span>{row.when}</span>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}

function RatingsTool() {
  const [min, setMin] = useState(70);
  const rows = RATING_SEED.filter((r) => r.score >= min).sort((a, b) => b.score - a.score);
  return (
    <>
      <p className="rd-lab">Radar · Social content ratings</p>
      <div className="rd-hero">
        <div>
          <h1>Score what is <em>worth keeping.</em></h1>
          <p className="rd-sub">Rate sample posts the way Viral scoring would — high scores become references, low scores stay ignored.</p>
        </div>
        <div className="rd-panel">
          <h3>Minimum score</h3>
          <p className="hint">Drag to hide weak posts.</p>
          <input
            type="range"
            min={0}
            max={100}
            value={min}
            onChange={(e) => setMin(+e.target.value)}
            aria-label="Minimum score"
            data-testid="radar-ratings-min"
            style={{ width: "100%", accentColor: "#09090B" }}
          />
          <div className="rd-score" style={{ marginTop: 12 }}>{min}+</div>
        </div>
      </div>
      <div className="rd-list">
        {rows.map((row) => (
          <article key={row.title} className="rd-item">
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline" }}>
              <b>{row.title}</b>
              <span className="rd-score" style={{ fontSize: 22 }}>{row.score}</span>
            </div>
            <p>{row.why}</p>
            <div className="meta">
              <span className="rd-pill">{row.channel}</span>
              <span>{row.score >= 80 ? "Save as reference" : "Maybe later"}</span>
            </div>
          </article>
        ))}
        {!rows.length && <div className="rd-empty">Nothing clears this bar. Lower the minimum score.</div>}
      </div>
    </>
  );
}

function FeedbackTool() {
  const [extra, setExtra] = useState("");
  const themes = useMemo(() => {
    const bag = [...FEEDBACK_SEED, extra].join(" ").toLowerCase();
    const rules = [
      { id: "Length", hit: /short|shorter|long|length/ },
      { id: "Voice", hit: /voice|brochure|generic|emoji/ },
      { id: "Pricing stories", hit: /price|discount|filter/ },
      { id: "Timing", hit: /morning|post|timing|buried/ },
      { id: "Proof", hit: /client|renewal|changed|win/ },
    ];
    return rules
      .map((r) => ({ ...r, n: (bag.match(r.hit) || []).length }))
      .filter((r) => r.n > 0)
      .sort((a, b) => b.n - a.n);
  }, [extra]);

  const opener = themes[0]
    ? `Theme this week: ${themes[0].id}.\n\nPeople keep asking about it in replies — so the post should open there, not with a soft intro.`
    : "Add a reply snippet to see themes.";

  return (
    <>
      <p className="rd-lab">Radar · Customer Feedback Analytics</p>
      <div className="rd-hero">
        <div>
          <h1>Themes from the <em>people who reply.</em></h1>
          <p className="rd-sub">Paste a reply or skim the sample set. We cluster language into themes you can open a draft with.</p>
        </div>
        <div className="rd-panel">
          <h3>Add a reply</h3>
          <p className="hint">Optional — merges with the sample feedback set.</p>
          <div className="rd-field">
            <textarea
              value={extra}
              onChange={(e) => setExtra(e.target.value)}
              placeholder="“Can you make Thursday shorter?”"
              aria-label="Reply snippet"
              data-testid="radar-feedback-input"
            />
          </div>
        </div>
      </div>
      <div className="rd-panel">
        <h3>Themes</h3>
        <div className="rd-chips" style={{ marginTop: 8 }}>
          {themes.length ? themes.map((t) => (
            <span key={t.id} className="rd-chip is-on">{t.id} · {t.n}</span>
          )) : <span className="rd-chip">No themes yet</span>}
        </div>
        <div className="rd-list" style={{ marginTop: 12 }}>
          {FEEDBACK_SEED.map((line) => (
            <article key={line} className="rd-item"><p>{line}</p></article>
          ))}
        </div>
        <div className="rd-out" data-testid="radar-feedback-opener">{opener}</div>
      </div>
    </>
  );
}

const ROOMS = {
  listening: ListeningTool,
  monitoring: MonitoringTool,
  ratings: RatingsTool,
  feedback: FeedbackTool,
};

export default function RadarTool() {
  const { tool } = useParams();
  if (!tool || !ROOMS[tool]) return <Navigate to="/radar/listening" replace />;
  const meta = TOOLS.find((t) => t.slug === tool);
  const Room = ROOMS[tool];
  return (
    <Shell active={tool}>
      <Room />
      <div className="rd-foot">
        <span>{meta?.kicker} · Public Radar tool · nothing is posted</span>
        <a className="btn gl sm" href="/welcome.html#radar">Back to Radar overview</a>
      </div>
    </Shell>
  );
}

export { TOOLS as RADAR_PUBLIC_TOOLS };
