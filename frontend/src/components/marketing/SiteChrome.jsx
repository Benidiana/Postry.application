import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Activity, ChevronDown, Menu, MessageSquareText, Radar, Star,
} from "lucide-react";
import { useAuthMode } from "@/context/AuthMode";
import { cn } from "@/lib/utils";
import PostryLogo from "@/components/brand/PostryLogo";

/** Exact static marketing HTML (public/welcome.html). */
const MARKETING = "/welcome.html";

/** Jump to a landing section from other public pages. */
function useLandingJump() {
  return (sectionId, onPick) => (e) => {
    e.preventDefault();
    onPick?.();
    window.location.assign(`${MARKETING}#${sectionId}`);
  };
}

export const BRAND = "#6e56cf";

/** Public Radar tools — outside the workspace. */
export const RADAR_TOOLS = [
  {
    slug: "listening",
    title: "Social Listening",
    body: "Topics, brands and competitors across X and Bluesky.",
    href: "/radar/listening",
    icon: Radar,
    hue: "violet",
    featured: true,
  },
  {
    slug: "monitoring",
    title: "Media Monitoring",
    body: "Mentions on your channels plus the news that matters.",
    href: "/radar/monitoring",
    icon: Activity,
    hue: "sky",
  },
  {
    slug: "ratings",
    title: "Social content ratings",
    body: "Score posts worth saving or drafting from.",
    href: "/radar/ratings",
    icon: Star,
    hue: "sunset",
  },
  {
    slug: "feedback",
    title: "Customer Feedback Analytics",
    body: "Themes from public replies and Community.",
    href: "/radar/feedback",
    icon: MessageSquareText,
    hue: "rose",
  },
];

function Mark() {
  return <PostryLogo variant="lockup" tone="light" size={32} decorative />;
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

function RadarMenu({ onPick }) {
  const { open, setOpen, wrap, hover, show, hide, reduce } = useMenu(true);
  const featured = RADAR_TOOLS.find((t) => t.featured) || RADAR_TOOLS[0];
  const rest = RADAR_TOOLS.filter((t) => t.slug !== featured.slug);
  const FeaturedIcon = featured.icon;

  return (
    <div className="pl-products pl-features" ref={wrap} onMouseEnter={hover ? show : undefined} onMouseLeave={hide}>
      <button
        type="button"
        className={cn("pl-products-trigger", open && "is-open")}
        aria-expanded={open}
        aria-controls="radar-menu"
        data-testid="landing-tools-trigger"
        onClick={() => {
          if (hover) setOpen(true);
          else setOpen((v) => !v);
        }}
      >
        Radar <ChevronDown size={14} strokeWidth={2.25} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            id="radar-menu"
            role="region"
            aria-label="Radar"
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
                  to={featured.href}
                  data-testid={`landing-tool-link-${featured.slug}`}
                  className={cn("pl-feat-hero-card", `is-${featured.hue}`)}
                  onClick={() => { setOpen(false); onPick?.(); }}
                >
                  <span className={cn("pl-tool-swatch", `is-${featured.hue}`)}>
                    <FeaturedIcon size={22} strokeWidth={2} />
                  </span>
                  <div className="pl-feat-hero-copy">
                    <strong>{featured.title}</strong>
                    <small>{featured.body}</small>
                    <span className="pl-feat-hero-cta">Open tool →</span>
                  </div>
                </Link>
              </li>
              {rest.map((tool) => (
                <li key={tool.slug}>
                  <Link
                    to={tool.href}
                    data-testid={`landing-tool-link-${tool.slug}`}
                    className="pl-feat-item"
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
  const to = dev ? "/home" : `/sign-up${plan ? `?plan=${plan}&interval=monthly&checkout=1` : ""}`;
  return (
    <Link
      to={to}
      className={className}
      data-testid={testId}
      onClick={() => {
        if (plan) {
          localStorage.setItem("postry.plan-intent", plan);
          localStorage.setItem("postry.interval-intent", "monthly");
        } else {
          localStorage.removeItem("postry.plan-intent");
          localStorage.removeItem("postry.interval-intent");
        }
      }}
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
        <Link to="/" className="pl-logo" aria-label="Postry home"><Mark /></Link>
        <nav className="pl-nav" aria-label="Main">
          <RadarMenu />
          <a href={`${MARKETING}#how`} data-testid="landing-products-trigger" onClick={jump("how")}>Product</a>
          <a href={`${MARKETING}#try`} onClick={jump("try")}>Try it</a>
          <a href={`${MARKETING}#tools`} onClick={jump("tools")}>Free tools</a>
          <a href={`${MARKETING}#who`} onClick={jump("who")}>Who it’s for</a>
          <a href={`${MARKETING}#pricing`} onClick={jump("pricing")}>Pricing</a>
          <a href={`${MARKETING}#faq`} onClick={jump("faq")}>FAQ</a>
        </nav>
        <div className="pl-header-actions">
          <Link to={dev ? "/home" : "/sign-in"} className="pl-login" data-testid="landing-sign-in-link">{dev ? "Open workspace" : "Log in"}</Link>
          <EnterLink plan="starter" className="pl-btn" testId="landing-get-started-button">Start for $1</EnterLink>
          <button className="pl-menu" aria-label="Open menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)}><Menu size={20} /></button>
        </div>
      </div>
      {menu && (
        <nav className="pl-mobile-nav">
          <RadarMenu onPick={() => setMenu(false)} />
          <a href={`${MARKETING}#how`} data-testid="landing-products-trigger-mobile" onClick={jump("how", () => setMenu(false))}>Product</a>
          <a href={`${MARKETING}#try`} onClick={jump("try", () => setMenu(false))}>Try it</a>
          <a href={`${MARKETING}#tools`} onClick={jump("tools", () => setMenu(false))}>Free tools</a>
          <a href={`${MARKETING}#who`} onClick={jump("who", () => setMenu(false))}>Who it’s for</a>
          <a href={`${MARKETING}#pricing`} onClick={jump("pricing", () => setMenu(false))}>Pricing</a>
          <a href={`${MARKETING}#faq`} onClick={jump("faq", () => setMenu(false))}>FAQ</a>
          <Link to={dev ? "/home" : "/sign-in"} onClick={() => setMenu(false)} data-testid="landing-sign-in-link-mobile">{dev ? "Open workspace" : "Log in"}</Link>
        </nav>
      )}
    </header>
  );
}
