import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ChevronDown, Clock3, Menu, Ruler, Sparkles, SquareStack } from "lucide-react";
import { useAuthMode } from "@/context/AuthMode";
import { useMarketingScroll } from "@/motion/MarketingLenis";
import { cn } from "@/lib/utils";

/** Marketing page that never redirects signed-in users into the workspace. */
const MARKETING = "/welcome";

/** Jump to a landing section; works from / , /welcome, and /tools. */
function useLandingJump() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const scroll = useMarketingScroll();
  return (sectionId, onPick) => (e) => {
    e.preventDefault();
    onPick?.();
    const go = () => {
      const el = document.getElementById(sectionId);
      if (el && scroll?.scrollTo) scroll.scrollTo(el, { offset: -12 });
      else el?.scrollIntoView({ behavior: "smooth", block: "start" });
      if (`#${sectionId}` !== window.location.hash) {
        window.history.replaceState(null, "", `#${sectionId}`);
      }
    };
    if (pathname === "/" || pathname === "" || pathname === MARKETING) {
      go();
      return;
    }
    navigate({ pathname: MARKETING, hash: sectionId });
  };
}

export const BRAND = "#6e56cf";

export const FREE_TOOLS = [
  { slug: "hooks", title: "Hook studio", body: "A topic becomes three openings.", icon: Sparkles, hue: "violet", featured: true },
  { slug: "length", title: "Length desk", body: "See what still fits on every network.", icon: Ruler, hue: "rose" },
  { slug: "preview", title: "Post frame", body: "Read the caption the way a feed will.", icon: SquareStack, hue: "sky" },
  { slug: "slots", title: "Slot picker", body: "Two times worth posting, for the network you pick.", icon: Clock3, hue: "sunset" },
];

function Mark() {
  return (
    <span className="pl-mark" aria-hidden="true" style={{ display: "grid", placeItems: "center", borderRadius: 6, background: BRAND, color: "#f6f1ea", fontFamily: '"Instrument Serif", Georgia, serif', fontSize: 16, lineHeight: 1 }}>P</span>
  );
}

function useMenu(hoverable) {
  const reduce = useReducedMotion();
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  const closeTimer = useRef(null);
  const hover = hoverable && typeof window !== "undefined" && window.matchMedia("(hover: hover) and (min-width: 768px)").matches;
  const clear = () => { if (closeTimer.current) clearTimeout(closeTimer.current); };
  const show = () => { clear(); setOpen(true); };
  const hide = () => { if (!hover) return; clear(); closeTimer.current = setTimeout(() => setOpen(false), 160); };
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") setOpen(false); };
    const onDown = (e) => { if (wrap.current && !wrap.current.contains(e.target)) setOpen(false); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("pointerdown", onDown); clear(); };
  }, []);
  return { open, setOpen, wrap, hover, show, hide, reduce };
}

function ToolPreview({ slug, active }) {
  const reduce = useReducedMotion();
  if (slug === "hooks") {
    return (
      <div className={cn("pl-tool-preview", active && "is-live")} aria-hidden="true">
        {["The question that closed the deal", "What week two taught us", "Price as a filter"].map((line, i) => (
          <span key={line} className="pl-tool-hook" style={{ animationDelay: reduce ? "0ms" : `${i * 120}ms` }}>{line}</span>
        ))}
      </div>
    );
  }
  if (slug === "length") {
    return (
      <div className={cn("pl-tool-preview", active && "is-live")} aria-hidden="true">
        {[
          ["LinkedIn", 78],
          ["X", 42],
          ["Instagram", 64],
        ].map(([label, w]) => (
          <div key={label} className="pl-tool-bar-row">
            <em>{label}</em>
            <i><b style={{ ["--w"]: `${w}%`, width: reduce ? `${w}%` : undefined }} /></i>
          </div>
        ))}
      </div>
    );
  }
  if (slug === "preview") {
    return (
      <div className={cn("pl-tool-preview pl-tool-frame", active && "is-live")} aria-hidden="true">
        <span className="pl-tool-frame-avatar" />
        <p>Your price is a filter.</p>
      </div>
    );
  }
  return (
    <div className={cn("pl-tool-preview pl-tool-slots", active && "is-live")} aria-hidden="true">
      <span>Tue · 9:12</span>
      <span className="is-hot">Thu · 18:40</span>
    </div>
  );
}

function FeaturesMenu({ onPick }) {
  const { open, setOpen, wrap, hover, show, hide, reduce } = useMenu(true);
  const [preview, setPreview] = useState("hooks");
  const featured = FREE_TOOLS.find((t) => t.featured) || FREE_TOOLS[0];
  const rest = FREE_TOOLS.filter((t) => t.slug !== featured.slug);
  const activeTool = FREE_TOOLS.find((t) => t.slug === preview) || featured;
  const ActiveIcon = activeTool.icon;

  return (
    <div className="pl-products pl-features" ref={wrap} onMouseEnter={hover ? show : undefined} onMouseLeave={hide}>
      <button
        type="button"
        className={cn("pl-products-trigger", open && "is-open")}
        aria-expanded={open}
        aria-controls="features-menu"
        data-testid="landing-tools-trigger"
        onClick={() => {
          if (hover) setOpen(true);
          else setOpen((v) => !v);
        }}
      >
        Features <ChevronDown size={14} strokeWidth={2.25} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            id="features-menu"
            role="region"
            aria-label="Features"
            data-testid="landing-tools-menu"
            className="pl-mega pl-mega-features"
            initial={reduce ? false : { opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? undefined : { opacity: 0, y: 4, scale: 0.985 }}
            transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
          >
            <ul className="pl-feat-grid">
              <li className="pl-feat-hero">
                <Link
                  to={`/tools/${activeTool.slug}`}
                  data-testid={`landing-tool-link-${featured.slug}`}
                  className={cn("pl-feat-hero-card", `is-${activeTool.hue}`)}
                  onMouseEnter={() => setPreview(featured.slug)}
                  onFocus={() => setPreview(featured.slug)}
                  onClick={() => { setOpen(false); onPick?.(); }}
                >
                  <span className={cn("pl-tool-swatch", `is-${activeTool.hue}`)}>
                    <ActiveIcon size={22} strokeWidth={2} />
                  </span>
                  <div className="pl-feat-hero-copy">
                    <strong>{activeTool.title}</strong>
                    <small>{activeTool.body}</small>
                    <ToolPreview slug={activeTool.slug} active key={activeTool.slug} />
                    <span className="pl-feat-hero-cta">Try free →</span>
                  </div>
                </Link>
              </li>
              {rest.map((tool) => (
                <li key={tool.slug}>
                  <Link
                    to={`/tools/${tool.slug}`}
                    data-testid={`landing-tool-link-${tool.slug}`}
                    className={cn("pl-feat-item", preview === tool.slug && "is-active")}
                    onMouseEnter={() => setPreview(tool.slug)}
                    onFocus={() => setPreview(tool.slug)}
                    onClick={() => { setOpen(false); onPick?.(); }}
                  >
                    <span className={cn("pl-tool-swatch is-sm", `is-${tool.hue}`)}>
                      <tool.icon size={16} strokeWidth={2} />
                    </span>
                    <span className="pl-tool-copy">
                      <strong>{tool.title}</strong>
                      <small>{tool.body}</small>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function EnterLink({ plan, className, testId, children }) {
  const { dev } = useAuthMode();
  const to = dev ? "/home" : `/sign-up${plan ? `?plan=${plan}` : ""}`;
  return (
    <Link
      to={to}
      className={className}
      data-testid={testId}
      onClick={() => (plan ? localStorage.setItem("postry.plan-intent", plan) : localStorage.removeItem("postry.plan-intent"))}
    >
      {children}
    </Link>
  );
}

export default function SiteHeader() {
  const { dev } = useAuthMode();
  const jump = useLandingJump();
  const [menu, setMenu] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return (
    <header className={cn("pl-header", scrolled && "is-scrolled")}>
      <div className="pl-header-inner">
        <Link to="/" className="pl-logo" aria-label="Postry home"><Mark /> Postry</Link>
        <nav className="pl-nav" aria-label="Main">
          <FeaturesMenu />
          <a href={`${MARKETING}#products`} data-testid="landing-products-trigger" onClick={jump("products")}>Products</a>
          <a href={`${MARKETING}#demo`} onClick={jump("demo")}>Try it</a>
          <a href={`${MARKETING}#visibility`} onClick={jump("visibility")}>Visibility</a>
          <a href={`${MARKETING}#pricing`} onClick={jump("pricing")}>Pricing</a>
        </nav>
        <div className="pl-header-actions">
          <Link to={dev ? "/home" : "/sign-in"} className="pl-login" data-testid="landing-sign-in-link">{dev ? "Open workspace" : "Log in"}</Link>
          <EnterLink plan="starter" className="pl-btn" testId="landing-get-started-button">Start for $1</EnterLink>
          <button className="pl-menu" aria-label="Open menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)}><Menu size={20} /></button>
        </div>
      </div>
      {menu && (
        <nav className="pl-mobile-nav">
          <FeaturesMenu onPick={() => setMenu(false)} />
          <a href={`${MARKETING}#products`} data-testid="landing-products-trigger-mobile" onClick={jump("products", () => setMenu(false))}>Products</a>
          <a href={`${MARKETING}#demo`} onClick={jump("demo", () => setMenu(false))}>Try it</a>
          <a href={`${MARKETING}#visibility`} onClick={jump("visibility", () => setMenu(false))}>Visibility</a>
          <a href={`${MARKETING}#pricing`} onClick={jump("pricing", () => setMenu(false))}>Pricing</a>
          <Link to={dev ? "/home" : "/sign-in"} onClick={() => setMenu(false)}>{dev ? "Open workspace" : "Log in"}</Link>
        </nav>
      )}
    </header>
  );
}
