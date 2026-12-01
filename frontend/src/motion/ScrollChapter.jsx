import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";

/**
 * Scroll-driven chapter: optional pin with progress 0→1 while the section is sticky.
 * Children receive { progress } when using render-prop form.
 */
export default function ScrollChapter({
  id,
  className,
  pin = false,
  pinVh = 160,
  children,
  fadeEdges = true,
  ...rest
}) {
  const reduce = useReducedMotion();
  const rootRef = useRef(null);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    if (reduce) {
      setProgress(1);
      return undefined;
    }

    const track = root.querySelector(".pl-chapter-track") || root;
    const onScroll = () => {
      const r = track.getBoundingClientRect();
      const total = Math.max(1, r.height - window.innerHeight);
      const raw = Math.min(1, Math.max(0, -r.top / total));
      setProgress(raw);
      root.style.setProperty("--chapter-p", raw.toFixed(4));
    };

    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [reduce, pin]);

  const content = typeof children === "function" ? children({ progress }) : children;

  if (!pin || reduce) {
    return (
      <section
        id={id}
        ref={rootRef}
        className={cn("pl-chapter", fadeEdges && "pl-chapter-fade", className)}
        style={{ "--chapter-p": progress }}
        {...rest}
      >
        {content}
      </section>
    );
  }

  return (
    <section
      id={id}
      ref={rootRef}
      className={cn("pl-chapter pl-chapter-pin", fadeEdges && "pl-chapter-fade", className)}
      style={{ "--chapter-p": progress, "--pin-vh": `${pinVh}vh` }}
      {...rest}
    >
      <div className="pl-chapter-track" style={{ height: `${pinVh}vh` }}>
        <div className="pl-chapter-sticky">
          {content}
        </div>
      </div>
    </section>
  );
}
