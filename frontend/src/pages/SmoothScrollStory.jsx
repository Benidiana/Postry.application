import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuthMode } from "@/context/AuthMode";
import "@/smooth-scroll-story.css";

const LERP = 0.1;
const SKEW_MAX = 4;
const NAV_H = 72;

const WORK = [
  {
    id: "hooks",
    idx: "01",
    name: "Hook studio",
    discipline: "Openings in your voice",
    meta: "Free Feature, 2026",
    art: "hooks",
    ratio: "4 / 3",
    cols: "p1",
  },
  {
    id: "length",
    idx: "02",
    name: "Length desk",
    discipline: "Fit across every network",
    meta: "Free Feature, 2025",
    art: "length",
    ratio: "4 / 5",
    cols: "p2",
  },
  {
    id: "preview",
    idx: "03",
    name: "Post frame",
    discipline: "Read it the way a feed will",
    meta: "Free Feature, 2025",
    art: "preview",
    ratio: "1 / 1",
    cols: "p3",
  },
  {
    id: "slots",
    idx: "04",
    name: "Slot picker",
    discipline: "Two times worth posting",
    meta: "Free Feature, 2024",
    art: "slots",
    ratio: "3 / 2",
    cols: "p4",
  },
];

const STEPS = [
  {
    n: "i.",
    title: "Write",
    body: "A rough note becomes a draft that still sounds like you, not a template.",
  },
  {
    n: "ii.",
    title: "Plan",
    body: "A clear week lands before you open the feed, with room to keep, edit or skip.",
  },
  {
    n: "iii.",
    title: "Ship",
    body: "Post when it is ready, across the networks you use, from one studio.",
  },
];

function topIn(el, view) {
  let y = 0;
  let node = el;
  while (node && node !== view) {
    y += node.offsetTop;
    node = node.offsetParent;
  }
  return y;
}

export default function SmoothScrollStory() {
  const { dev } = useAuthMode();
  const viewRef = useRef(null);
  const spacerRef = useRef(null);
  const framesRef = useRef([]);
  const curRef = useRef(0);
  const rafRef = useRef(0);
  const smoothRef = useRef(true);
  const [smooth, setSmooth] = useState(true);
  const [status, setStatus] = useState("");
  const statusTimer = useRef(0);

  const announce = (msg) => {
    setStatus(msg);
    window.clearTimeout(statusTimer.current);
    statusTimer.current = window.setTimeout(() => setStatus(""), 2200);
  };

  useEffect(() => {
    const prev = document.title;
    document.title = "Postry · Story";
    document.documentElement.classList.add("ssi-root");
    return () => {
      document.title = prev;
      document.documentElement.classList.remove("ssi-root", "ssi-smooth");
      document.body.classList.remove("ssi-smooth");
      delete document.documentElement.dataset.ssiForceOff;
      delete document.documentElement.dataset.ssiFind;
    };
  }, []);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    if (reduce || coarse) {
      smoothRef.current = false;
      setSmooth(false);
      if (reduce) announce("Reduced motion is on: native scroll");
      else announce("Touch device: native scroll");
    }
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    const spacer = spacerRef.current;
    if (!view || !spacer) return undefined;

    const measure = () => {
      spacer.style.height = smoothRef.current ? `${view.offsetHeight}px` : "0px";
      framesRef.current = [...view.querySelectorAll(".ssi-frame")].map((f) => ({
        f,
        art: f.querySelector(".ssi-art"),
        word: f.classList.contains("word"),
        top: topIn(f, view),
        h: f.offsetHeight,
        tail: 0,
      }));
      const last = framesRef.current[framesRef.current.length - 1];
      if (last) last.tail = view.offsetHeight - (last.top + last.h);
    };

    const parallax = () => {
      const cur = curRef.current;
      const vh = window.innerHeight;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      for (const o of framesRef.current) {
        if (!o.art) continue;
        if (reduce) {
          o.art.style.transform = "translate3d(0,0,0)";
          continue;
        }
        if (o.word) {
          const dist = o.top + o.h - cur - (vh - o.tail);
          o.art.style.transform = `translate3d(0, ${Math.min(100, Math.max(0, (dist / o.h) * 70))}%, 0)`;
          continue;
        }
        const rel = (o.top - cur + o.h / 2 - vh / 2) / vh;
        if (rel < -1.4 || rel > 1.4) continue;
        o.art.style.transform = `translate3d(0, ${rel * -o.h * 0.1}px, 0)`;
      }
    };

    const tick = () => {
      const target = window.scrollY;
      const gap = target - curRef.current;
      curRef.current = smoothRef.current ? curRef.current + gap * LERP : target;
      if (Math.abs(target - curRef.current) < 0.1) curRef.current = target;
      if (smoothRef.current) {
        view.style.transform = `translate3d(0, ${-curRef.current}px, 0)`;
      } else {
        view.style.transform = "";
      }
      const skew = smoothRef.current && curRef.current !== target
        ? Math.max(-SKEW_MAX, Math.min(SKEW_MAX, gap * 0.025))
        : 0;
      view.style.setProperty("--skew", skew.toFixed(3));
      parallax();
      rafRef.current = curRef.current !== target ? requestAnimationFrame(tick) : 0;
    };

    const onScroll = () => {
      if (!rafRef.current) rafRef.current = requestAnimationFrame(tick);
    };

    const kick = () => {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
      onScroll();
    };

    const applyMode = (on) => {
      smoothRef.current = on;
      setSmooth(on);
      document.documentElement.classList.toggle("ssi-smooth", on);
      document.body.classList.toggle("ssi-smooth", on);
      if (!on) {
        view.style.transform = "";
        view.style.setProperty("--skew", "0");
      }
      measure();
      curRef.current = window.scrollY;
      kick();
    };

    rafRef.current = 0;
    applyMode(smoothRef.current);
    measure();
    curRef.current = window.scrollY;
    kick();

    const ro = new ResizeObserver(measure);
    ro.observe(view);
    window.addEventListener("scroll", onScroll, { passive: true });

    const onClick = (e) => {
      const a = e.target.closest('a[href^="#"]');
      if (!a) return;
      const id = a.getAttribute("href");
      if (!id || id === "#") return;
      const target = view.querySelector(id) || document.querySelector(id);
      if (!target) return;
      e.preventDefault();
      const y = Math.max(0, topIn(target, view) - NAV_H);
      window.scrollTo(0, y);
      history.replaceState(null, "", id);
      target.focus({ preventScroll: true });
      kick();
    };

    const onFocusIn = (e) => {
      if (!smoothRef.current) return;
      if (e.target.closest(".ssi-nav")) return;
      const t = topIn(e.target, view);
      const h = Math.min(e.target.offsetHeight, 120);
      if (t < window.scrollY + NAV_H || t + h > window.scrollY + window.innerHeight - 40) {
        window.scrollTo(0, Math.max(0, t - window.innerHeight * 0.3));
      }
    };

    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f" && smoothRef.current) {
        document.documentElement.dataset.ssiFind = "1";
        applyMode(false);
        announce("Native scroll while you search");
      }
    };

    const onWheel = () => {
      if (
        document.documentElement.dataset.ssiFind === "1"
        && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
        && !window.matchMedia("(pointer: coarse)").matches
        && document.documentElement.dataset.ssiForceOff !== "1"
      ) {
        document.documentElement.dataset.ssiFind = "";
        applyMode(true);
        announce("Smooth scroll, lerp 0.1");
      }
    };

    // expose for switch
    view.__ssiApply = applyMode;
    view.__ssiAnnounce = announce;

    document.addEventListener("click", onClick);
    document.addEventListener("focusin", onFocusIn);
    window.addEventListener("keydown", onKey);
    window.addEventListener("wheel", onWheel, { passive: true });

    if (window.location.hash) {
      const el = view.querySelector(window.location.hash);
      if (el) {
        window.scrollTo(0, Math.max(0, topIn(el, view) - NAV_H));
        el.focus({ preventScroll: true });
      }
    }

    return () => {
      ro.disconnect();
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("click", onClick);
      document.removeEventListener("focusin", onFocusIn);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("wheel", onWheel);
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
      delete view.__ssiApply;
      delete view.__ssiAnnounce;
    };
  }, []);

  const toggleSmooth = () => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const view = viewRef.current;
    if (reduce) {
      announce("Reduced motion is on: native scroll");
      return;
    }
    const next = !smoothRef.current;
    document.documentElement.dataset.ssiForceOff = next ? "" : "1";
    document.documentElement.dataset.ssiFind = "";
    view?.__ssiApply?.(next);
    announce(next ? "Smooth scroll, lerp 0.1" : "Native scroll");
  };

  return (
    <div className="ssi">
      <header className="ssi-nav">
        <a href="#top" className="ssi-logo" aria-label="Postry home">Postry<span>.</span></a>
        <nav aria-label="Primary">
          <a href="#work">Work</a>
          <a href="#method">Method</a>
          <a href="#contact">Contact</a>
        </nav>
        <button
          type="button"
          className="ssi-switch"
          aria-pressed={smooth}
          onClick={toggleSmooth}
        >
          <span className="ssi-switch-track" aria-hidden="true"><i /></span>
          Smooth scroll
        </button>
      </header>

      <p className={`ssi-status${status ? " is-on" : ""}`} role="status">{status}</p>

      <div id="view" className="ssi-view" ref={viewRef}>
        <main>
          <section className="ssi-hero" tabIndex={-1} id="top">
            <p className="ssi-eyebrow">Social media workspace · Your voice · Since Postry</p>
            <h1 className="ssi-title">
              Writing that sounds <em>like you</em><span>.</span>
            </h1>
            <div className="ssi-hero-foot">
              <p>Open it on Monday and next week’s posts are already drafted in your voice, for every platform you are on.</p>
              <p>Now booking operators who ship weekly. Start for $1.</p>
              <a href="#work">Selected work ↓</a>
            </div>
          </section>

          <section id="work" className="ssi-work" tabIndex={-1}>
            <div className="ssi-work-head">
              <h2>Selected work</h2>
              <span>2024 - 2026</span>
              <span className="ssi-count">04</span>
            </div>
            <div className="ssi-projects">
              {WORK.map((p) => (
                <figure key={p.id} className={`ssi-project ${p.cols}`}>
                  <div className="ssi-frame" style={{ aspectRatio: p.ratio }}>
                    <div className={`ssi-art is-${p.art}`} aria-hidden="true" />
                  </div>
                  <figcaption>
                    <span className="ssi-idx">{p.idx}</span>
                    <strong>{p.name}</strong>
                    <span>{p.discipline}</span>
                    <span>{p.meta}</span>
                  </figcaption>
                </figure>
              ))}
            </div>
          </section>

          <section id="method" className="ssi-method" tabIndex={-1}>
            <p className="ssi-eyebrow">Method · Three moves</p>
            <h2 className="ssi-statement">Slow is a decision. We listen to your voice, then make posting look easy.</h2>
            <div className="ssi-steps">
              {STEPS.map((s) => (
                <article key={s.title}>
                  <span className="ssi-step-n">{s.n}</span>
                  <h3>{s.title}</h3>
                  <p>{s.body}</p>
                </article>
              ))}
            </div>
          </section>
        </main>

        <footer id="contact" className="ssi-contact" tabIndex={-1}>
          <div className="ssi-contact-row">
            <div>
              <h2>Start a project</h2>
              <Link to={dev ? "/home" : "/sign-up?plan=starter"} className="ssi-email">
                start for $1
              </Link>
            </div>
            <p>One studio for write, plan and ship. Cancel anytime. We remind you before the trial ends.</p>
            <p>Mon to Fri · Your timezone</p>
          </div>
          <div className="ssi-frame word" aria-hidden="true">
            <div className="ssi-art">Postry<span>.</span></div>
          </div>
          <div className="ssi-legal">
            <span>© {new Date().getFullYear()} Postry</span>
            <span>
              Designed using <a href="https://www.designlounge.live">Design Lounge</a>
            </span>
            <Link to="/welcome">Full marketing page</Link>
          </div>
        </footer>
      </div>
      <div id="spacer" ref={spacerRef} aria-hidden="true" />
    </div>
  );
}
