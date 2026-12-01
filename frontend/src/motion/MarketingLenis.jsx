import { createContext, useContext, useEffect, useMemo, useRef } from "react";
import Lenis from "lenis";
import { useReducedMotion } from "framer-motion";
import "lenis/dist/lenis.css";

const LenisCtx = createContext(null);

export function useMarketingScroll() {
  return useContext(LenisCtx);
}

/**
 * Lenis smooth scroll for the marketing page only.
 * Respects reduced motion; keeps native scrollbar; syncs with hash anchors.
 */
export default function MarketingLenis({ children }) {
  const reduce = useReducedMotion();
  const lenisRef = useRef(null);

  useEffect(() => {
    if (reduce) {
      lenisRef.current = null;
      return undefined;
    }

    const lenis = new Lenis({
      duration: 1.05,
      easing: (t) => Math.min(1, 1.001 - 2 ** (-10 * t)),
      smoothWheel: true,
      syncTouch: false,
      touchMultiplier: 1.4,
      wheelMultiplier: 0.92,
      autoRaf: true,
    });
    lenisRef.current = lenis;
    document.documentElement.classList.add("pl-lenis");

    return () => {
      document.documentElement.classList.remove("pl-lenis");
      lenis.destroy();
      lenisRef.current = null;
    };
  }, [reduce]);

  const api = useMemo(() => ({
    scrollTo: (target, opts = {}) => {
      const lenis = lenisRef.current;
      if (!lenis) {
        if (typeof target === "string") {
          document.querySelector(target)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
        } else if (typeof target === "number") {
          window.scrollTo({ top: target, behavior: reduce ? "auto" : "smooth" });
        }
        return;
      }
      lenis.scrollTo(target, {
        offset: opts.offset ?? -12,
        duration: opts.duration ?? 1.05,
        immediate: !!opts.immediate || !!reduce,
      });
    },
    get lenis() {
      return lenisRef.current;
    },
  }), [reduce]);

  return <LenisCtx.Provider value={api}>{children}</LenisCtx.Provider>;
}
