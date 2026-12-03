import { useMemo, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { useAuthMode } from "@/context/AuthMode";
import SiteHeader, { RADAR_TOOLS } from "@/components/marketing/SiteChrome";
import { PlatformGlyph } from "@/components/common";
import { cn } from "@/lib/utils";
import "@/landing.css";

const NETWORK_KEYS = { LinkedIn: "linkedin", X: "x", Instagram: "instagram", Bluesky: "bluesky" };

const NETWORKS = ["LinkedIn", "X", "Instagram", "Bluesky"];

const SLOTS = {
  LinkedIn: { days: [1, 2, 3], row: "am", why: "Weekday mornings, before the feed fills with company news." },
  X: { days: [1, 2, 3, 4], row: "pm", why: "Late afternoon, when people are between one tab and the next." },
  Instagram: { days: [2, 4], row: "pm", why: "Midweek evenings, when the scroll slows down." },
  Bluesky: { days: [0, 1, 2, 3], row: "am", why: "Morning, while the smaller feed is still quiet." },
};

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const ROWS = [
  { key: "am", label: "9:00" },
  { key: "pm", label: "17:30" },
];

function SlotPicker() {
  const [network, setNetwork] = useState("LinkedIn");
  const [picked, setPicked] = useState(null);
  const advice = SLOTS[network];
  const chosen = useMemo(() => {
    if (!picked) return null;
    const [day, row] = picked.split(":");
    return { day: DAYS[+day], row: ROWS.find((r) => r.key === row)?.label, hit: advice.days.includes(+day) && advice.row === row };
  }, [picked, advice]);

  return (
    <section>
      <p className="pl-kicker">Slot picker</p>
      <h1 className="pl-h2">Two times worth posting.</h1>
      <p className="pl-products-blurb">Pick a network. We highlight the slots that usually clear the noise — kept under Radar because timing is part of listening.</p>
      <div className="pl-tool-networks" role="tablist" aria-label="Network">
        {NETWORKS.map((n) => (
          <button
            key={n}
            type="button"
            role="tab"
            aria-selected={network === n}
            className={cn(network === n && "is-on")}
            onClick={() => { setNetwork(n); setPicked(null); }}
            data-testid={`tool-slot-network-${NETWORK_KEYS[n]}`}
          >
            <PlatformGlyph platform={NETWORK_KEYS[n]} size={14} /> {n}
          </button>
        ))}
      </div>
      <div className="pl-slot-grid" data-testid="tool-slot-grid">
        {DAYS.map((day, di) => (
          <div key={day} className="pl-slot-col">
            <span>{day}</span>
            {ROWS.map((row) => {
              const id = `${di}:${row.key}`;
              const hot = advice.days.includes(di) && advice.row === row.key;
              return (
                <button
                  key={id}
                  type="button"
                  className={cn("pl-slot-cell", hot && "is-hot", picked === id && "is-on")}
                  onClick={() => setPicked(id)}
                  data-testid={`tool-slot-${di}-${row.key}`}
                >
                  {row.label}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <p className="pl-slot-why" data-testid="tool-slot-why">
        {chosen
          ? `${chosen.day} at ${chosen.row}. ${chosen.hit ? advice.why : "Open, if you already know this one should go then."}`
          : advice.why}
      </p>
    </section>
  );
}

export default function FreeTool() {
  const { tool } = useParams();
  const { dev } = useAuthMode();

  if (tool && tool !== "slots") {
    return <Navigate to="/tools/slots" replace />;
  }

  return (
    <div className="pl">
      <SiteHeader />
      <main className="pl-wrap pl-tool-page">
        <nav className="pl-tool-crumb" aria-label="Radar">
          {RADAR_TOOLS.map((t) => (
            t.slug === "slots" ? (
              <Link key={t.slug} to="/tools/slots" className="is-on" data-testid={`tool-nav-${t.slug}`}>{t.title}</Link>
            ) : (
              <a key={t.slug} href={t.href} data-testid={`tool-nav-${t.slug}`}>{t.title}</a>
            )
          ))}
        </nav>
        <SlotPicker />
        <p className="pl-tool-note">
          Slot picker is free on this page. The other Radar tools open in the workspace
          {dev ? " from Home." : " after you sign up."}
          {" "}
          <Link to={dev ? "/home" : "/sign-up?plan=starter"}>
            {dev ? "Open workspace" : "Start for $1"}
          </Link>
        </p>
      </main>
    </div>
  );
}
