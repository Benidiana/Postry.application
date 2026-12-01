import { useEffect, useRef } from "react";
import { useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";

/**
 * Canvas dot-wave field. One rAF loop paints a coherent sine grid — not DOM particles.
 * variant: "dark" (hero) | "light" (paper sections)
 */
export default function DotWave({
  className,
  variant = "light",
  density = 1,
  interactive = true,
  fade = "both",
}) {
  const reduce = useReducedMotion();
  const canvasRef = useRef(null);
  const wrapRef = useRef(null);
  const mouse = useRef({ x: 0.5, y: 0.5, tx: 0.5, ty: 0.5 });

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return undefined;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return undefined;

    let raf = 0;
    let w = 0;
    let h = 0;
    let dpr = 1;
    let t0 = performance.now();
    const dark = variant === "dark";

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      const r = wrap.getBoundingClientRect();
      w = Math.max(1, Math.floor(r.width));
      h = Math.max(1, Math.floor(r.height));
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const paint = (now) => {
      const t = (now - t0) / 1000;
      const m = mouse.current;
      m.x += (m.tx - m.x) * 0.06;
      m.y += (m.ty - m.y) * 0.06;

      ctx.clearRect(0, 0, w, h);

      const gap = Math.max(14, Math.round(22 / density));
      const cols = Math.ceil(w / gap) + 2;
      const rows = Math.ceil(h / gap) + 2;
      const mx = (m.x - 0.5) * 18;
      const my = (m.y - 0.5) * 12;

      for (let iy = 0; iy < rows; iy += 1) {
        for (let ix = 0; ix < cols; ix += 1) {
          const x0 = ix * gap;
          const y0 = iy * gap;
          const wave =
            Math.sin(x0 * 0.011 + t * 0.62) * 11
            + Math.sin(y0 * 0.016 - t * 0.48) * 8
            + Math.sin((x0 + y0) * 0.007 + t * 0.28) * 6;
          const x = x0 + mx * (0.2 + (iy / rows) * 0.4);
          const y = y0 + wave + my * 0.25;
          const dist = Math.hypot((x / w) - m.x, (y / h) - m.y);
          const pulse = dark
            ? 0.14 + 0.22 * (0.5 + 0.5 * Math.sin(t * 0.8 + ix * 0.2 + iy * 0.15))
            : 0.1 + 0.16 * (0.5 + 0.5 * Math.sin(t * 0.7 + ix * 0.18 + iy * 0.12));
          const near = interactive && !reduce ? Math.max(0, 1 - dist * 2.2) * 0.2 : 0;
          const a = Math.min(0.42, pulse + near);
          const r = dark ? 1.15 : 1.05;
          ctx.beginPath();
          ctx.fillStyle = dark
            ? `rgba(246, 241, 234, ${a})`
            : `rgba(110, 86, 207, ${a * 0.85})`;
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (!reduce) raf = requestAnimationFrame(paint);
    };

    resize();
    if (reduce) {
      paint(performance.now());
    } else {
      raf = requestAnimationFrame(paint);
    }

    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    const onMove = (e) => {
      if (!interactive || reduce) return;
      const r = wrap.getBoundingClientRect();
      mouse.current.tx = (e.clientX - r.left) / Math.max(1, r.width);
      mouse.current.ty = (e.clientY - r.top) / Math.max(1, r.height);
    };
    wrap.addEventListener("pointermove", onMove, { passive: true });

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      wrap.removeEventListener("pointermove", onMove);
    };
  }, [variant, density, interactive, reduce]);

  return (
    <div
      ref={wrapRef}
      className={cn("pl-dotwave", `pl-dotwave--${variant}`, fade !== "none" && `pl-dotwave-fade-${fade}`, className)}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} />
    </div>
  );
}
