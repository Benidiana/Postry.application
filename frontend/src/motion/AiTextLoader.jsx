import { useEffect, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";
import "@/motion/motion.css";

const DEFAULT_MESSAGES = [
  "Generating content…",
  "Analyzing relevant information…",
  "Preparing content suggestions…",
  "Refining your text…",
  "Processing your request…",
];

/**
 * Premium AI loading copy. Only cycles while `active` is true (real pending/streaming).
 * Does not invent progress percentages or fake completion.
 */
export default function AiTextLoader({
  active,
  messages = DEFAULT_MESSAGES,
  className,
  tone = "marketing",
  "aria-label": ariaLabel = "AI is working",
}) {
  const reduce = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [visible, setVisible] = useState("");
  const [phase, setPhase] = useState("in"); // in | hold | out
  const list = messages.length ? messages : DEFAULT_MESSAGES;
  const current = list[index % list.length];

  useEffect(() => {
    if (!active) {
      setVisible("");
      setIndex(0);
      setPhase("in");
      return undefined;
    }
    if (reduce) {
      setVisible(current);
      setPhase("hold");
      const id = window.setInterval(() => setIndex((i) => (i + 1) % list.length), 1600);
      return () => clearInterval(id);
    }

    let cancelled = false;
    let timers = [];
    const clear = () => timers.forEach((t) => clearTimeout(t));

    const reveal = (text) => {
      setPhase("in");
      setVisible("");
      const words = text.split(/(\s+)/);
      let n = 0;
      const tick = () => {
        if (cancelled) return;
        n += 1;
        setVisible(words.slice(0, n).join(""));
        if (n < words.length) {
          timers.push(window.setTimeout(tick, 28));
        } else {
          setPhase("hold");
          timers.push(window.setTimeout(() => {
            if (cancelled) return;
            setPhase("out");
            timers.push(window.setTimeout(() => {
              if (cancelled) return;
              setIndex((i) => (i + 1) % list.length);
            }, 220));
          }, 1100));
        }
      };
      tick();
    };

    reveal(current);
    return () => {
      cancelled = true;
      clear();
    };
  }, [active, current, reduce, list.length]);

  if (!active) return null;

  return (
    <div
      className={cn("pl-aiload", tone === "workspace" && "pl-aiload--workspace", className)}
      role="status"
      aria-live="polite"
      aria-label={ariaLabel}
      data-testid="ai-text-loader"
    >
      <span className="pl-aiload-mark" aria-hidden="true">
        <i /><i /><i />
      </span>
      <p className={cn("pl-aiload-text", phase === "out" && "is-out", phase === "in" && "is-in")}>
        {visible || (reduce ? current : "\u00a0")}
      </p>
    </div>
  );
}

export { DEFAULT_MESSAGES as AI_LOADER_MESSAGES };
