import { useEffect, useRef } from "react";
import { useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";

/**
 * Sticky stacking cards. Desktop: earlier cards pin and scale down as later cards
 * slide over. Mobile (<768): plain vertical flow, no pin.
 */
export default function StackingCards({ items, className, renderCard }) {
  const reduce = useReducedMotion();
  const listRef = useRef(null);

  useEffect(() => {
    const list = listRef.current;
    if (!list || reduce) return undefined;
    if (window.matchMedia("(max-width: 767px)").matches) return undefined;

    const cards = [...list.querySelectorAll(".pl-stack-card")];
    if (!cards.length) return undefined;

    const supportsTimeline = CSS.supports && CSS.supports("animation-timeline", "view()");
    if (supportsTimeline) {
      list.classList.add("pl-stack--timeline");
      return undefined;
    }

    const onScroll = () => {
      const vh = window.innerHeight;
      cards.forEach((card, i) => {
        if (i === cards.length - 1) {
          card.style.setProperty("--stack-scale", "1");
          card.style.setProperty("--stack-dim", "0");
          return;
        }
        const next = cards[i + 1];
        const top = card.getBoundingClientRect().top;
        const nextTop = next.getBoundingClientRect().top;
        const stick = parseFloat(getComputedStyle(card.parentElement).paddingTop) || 88;
        const progress = Math.min(1, Math.max(0, (stick + 8 - nextTop) / Math.max(40, vh * 0.2)));
        const depth = cards.length - 1 - i;
        const scale = 1 - depth * 0.035 * progress;
        card.style.setProperty("--stack-scale", String(scale));
        card.style.setProperty("--stack-dim", String(0.16 * progress));
        void top;
      });
    };

    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [items, reduce]);

  return (
    <ol ref={listRef} className={cn("pl-stack", reduce && "pl-stack--static", className)} aria-label="Product steps">
      {items.map((item, i) => (
        <li
          key={item.key || i}
          className="pl-stack-item"
          style={{ "--i": i, "--n": items.length }}
        >
          <article className="pl-stack-card">
            {renderCard(item, i)}
          </article>
        </li>
      ))}
    </ol>
  );
}
