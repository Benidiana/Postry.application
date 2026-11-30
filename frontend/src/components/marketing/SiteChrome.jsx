import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  CalendarDays, ChevronDown, ClipboardCheck, Clock3, Feather, Flame, FolderOpen, Inbox, LayoutList, ListChecks, Menu, MessagesSquare, Mic2, PenSquare, Radio, Recycle, Ruler, Sparkles, SquareStack,
} from "lucide-react";
import { useAuthMode } from "@/context/AuthMode";
import { cn } from "@/lib/utils";

export const BRAND = "#6e56cf";

export const FREE_TOOLS = [
  { slug: "hooks", title: "Hook studio", body: "A topic becomes three openings.", icon: Sparkles, hue: "violet" },
  { slug: "length", title: "Length desk", body: "See what still fits on every network.", icon: Ruler, hue: "rose" },
  { slug: "preview", title: "Post frame", body: "Read the caption the way a feed will.", icon: SquareStack, hue: "sky" },
  { slug: "slots", title: "Slot picker", body: "Two times worth posting, for the network you pick.", icon: Clock3, hue: "sunset" },
];

const PRODUCTS = [
  { group: "Write", items: [
    { href: "/#demo", title: "AI Writer", body: "A rough note becomes a post in your voice.", icon: Feather },
    { href: "/#how", title: "Brand Voice", body: "Line length, openings, and the words you never use.", icon: Mic2 },
    { href: "/#how", title: "Weekly drafts", body: "A post for every day you publish, waiting on Monday.", icon: ListChecks },
    { href: "/#how", title: "Repurpose", body: "One piece, rewritten for each platform.", icon: Recycle },
  ] },
  { group: "Publish", items: [
    { href: "/#how", title: "Publishing Studio", body: "One composer. A caption for every channel.", icon: PenSquare },
    { href: "/#how", title: "Calendar", body: "The week, laid out before you keep, edit, or skip.", icon: CalendarDays },
    { href: "/#how", title: "Queue", body: "What is scheduled, in the order it goes out.", icon: LayoutList },
    { href: "/#compare", title: "Approvals", body: "An owner signs off before a post goes live.", icon: ClipboardCheck },
  ] },
  { group: "Engage", items: [
    { href: "/#compare", title: "Unified Inbox", body: "DMs and comments from every channel, together.", icon: Inbox },
    { href: "/#compare", title: "Community", body: "Reply, flag, or hide a comment without leaving.", icon: MessagesSquare },
    { href: "/#how", title: "Channels", body: "Bluesky publishes today. The others connect as they open.", icon: Radio },
    { href: "/#how", title: "Viral Library", body: "Posts that worked, saved so the next one can borrow the shape.", icon: Flame },
    { href: "/#how", title: "Content Library", body: "Photos and clips you can attach again.", icon: FolderOpen },
  ] },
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

function ProductsMenu({ onPick }) {
  const { open, setOpen, wrap, hover, show, hide, reduce } = useMenu(true);
  return (
    <div className="pl-products" ref={wrap} onMouseEnter={hover ? show : undefined} onMouseLeave={hide}>
      <button type="button" className={cn("pl-products-trigger", open && "is-open")} aria-expanded={open} aria-controls="products-menu" data-testid="landing-products-trigger" onClick={() => setOpen((v) => !v)}>
        Products <ChevronDown size={14} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            id="products-menu"
            role="region"
            aria-label="Products"
            data-testid="landing-products-menu"
            className="pl-mega"
            initial={reduce ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? undefined : { opacity: 0, y: 6 }}
            transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
          >
            <a className="pl-mega-lead" href="/#how" onClick={() => { setOpen(false); onPick?.(); }}>
              <span>How it works</span>
              <em>From a rough note to a week of posts.</em>
            </a>
            <div className="pl-mega-grid">
              {PRODUCTS.map((col) => (
                <div key={col.group}>
                  <p className="pl-mega-label">{col.group}</p>
                  <ul>
                    {col.items.map((item) => (
                      <li key={item.title}>
                        <a href={item.href} onClick={() => { setOpen(false); onPick?.(); }}>
                          <item.icon size={16} />
                          <span><strong>{item.title}</strong><small>{item.body}</small></span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ToolsMenu({ onPick }) {
  const { open, setOpen, wrap, hover, show, hide, reduce } = useMenu(true);
  return (
    <div className="pl-products" ref={wrap} onMouseEnter={hover ? show : undefined} onMouseLeave={hide}>
      <button type="button" className={cn("pl-products-trigger", open && "is-open")} aria-expanded={open} aria-controls="tools-menu" data-testid="landing-tools-trigger" onClick={() => setOpen((v) => !v)}>
        Tools <ChevronDown size={14} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            id="tools-menu"
            role="region"
            aria-label="Free tools"
            data-testid="landing-tools-menu"
            className="pl-mega pl-mega-tools"
            initial={reduce ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? undefined : { opacity: 0, y: 6 }}
            transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
          >
            <Link className="pl-mega-lead" to="/#tools" onClick={() => { setOpen(false); onPick?.(); }}>
              <span>Free tools</span>
              <em>Use them here. No account, no workspace.</em>
            </Link>
            <div className="pl-tool-menu">
              {FREE_TOOLS.map((tool) => (
                <Link key={tool.slug} to={`/tools/${tool.slug}`} data-testid={`landing-tool-link-${tool.slug}`} onClick={() => { setOpen(false); onPick?.(); }}>
                  <span className={cn("pl-tool-swatch", `is-${tool.hue}`)}><tool.icon size={16} /></span>
                  <span><strong>{tool.title}</strong><small>{tool.body}</small></span>
                </Link>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function EnterLink({ className, testId, children }) {
  const { dev } = useAuthMode();
  const to = dev ? "/home" : "/sign-up";
  return <Link to={to} className={className} data-testid={testId}>{children}</Link>;
}

export default function SiteHeader() {
  const { dev } = useAuthMode();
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
          <ProductsMenu />
          <ToolsMenu />
          <a href="/#demo">Try it</a>
          <a href="/#pricing">Pricing</a>
        </nav>
        <div className="pl-header-actions">
          <Link to={dev ? "/home" : "/sign-in"} className="pl-login" data-testid="landing-sign-in-link">{dev ? "Open workspace" : "Log in"}</Link>
          <EnterLink className="pl-btn" testId="landing-get-started-button">Start free</EnterLink>
          <button className="pl-menu" aria-label="Open menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)}><Menu size={20} /></button>
        </div>
      </div>
      {menu && (
        <nav className="pl-mobile-nav">
          <ProductsMenu onPick={() => setMenu(false)} />
          <ToolsMenu onPick={() => setMenu(false)} />
          <a href="/#demo" onClick={() => setMenu(false)}>Try it</a>
          <a href="/#pricing" onClick={() => setMenu(false)}>Pricing</a>
          <Link to={dev ? "/home" : "/sign-in"} onClick={() => setMenu(false)}>{dev ? "Open workspace" : "Log in"}</Link>
        </nav>
      )}
    </header>
  );
}
