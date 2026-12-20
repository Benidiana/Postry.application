import { cn } from "@/lib/utils";
import {
  DOTS,
  ICON_VIEWBOX,
  LOCKUP_VIEWBOX,
  OPACITY,
  TILE_VIEWBOX,
  TRAJECTORY,
} from "./postryLogoGeometry";
import "./postry-logo.css";

function opacities(tone) {
  if (tone === "dark") return OPACITY.dark;
  return OPACITY.light;
}

function Mark({ tone }) {
  const o = opacities(tone);
  return (
    <g transform="translate(8, 12)">
      {DOTS.map((dot, i) => (
        <circle
          key={dot.cx}
          cx={dot.cx}
          cy={dot.cy}
          r={dot.r}
          fill="currentColor"
          fillOpacity={o.dots[i]}
        />
      ))}
      <path d={TRAJECTORY} fill="currentColor" fillOpacity={o.trail} />
    </g>
  );
}

/**
 * Postry brand mark. Geometry matches the finalized 2D SVGs.
 * `tone="auto"` paints with currentColor so the parent ink drives light/dark.
 * `tone="light"` / `tone="dark"` lock the exact brand opacities.
 */
export default function PostryLogo({
  variant = "lockup",
  tone = "auto",
  size,
  className,
  title = "Postry",
  decorative = false,
}) {
  const resolvedTone = tone === "auto" ? "light" : tone;
  const label = decorative ? undefined : title;
  const sizeStyle = size ? { "--postry-logo-size": typeof size === "number" ? `${size}px` : size } : undefined;

  if (variant === "icon") {
    return (
      <span className={cn("postry-logo", className)} data-variant="icon" data-tone={tone} style={sizeStyle}>
        <svg viewBox={ICON_VIEWBOX} role={decorative ? "presentation" : "img"} aria-hidden={decorative || undefined} aria-label={label}>
          {!decorative && <title>{title}</title>}
          <Mark tone={resolvedTone} />
        </svg>
      </span>
    );
  }

  if (variant === "tile") {
    const lightTile = tone === "light";
    return (
      <span className={cn("postry-logo", className)} data-variant="tile" data-tone={tone} style={sizeStyle}>
        <svg viewBox={TILE_VIEWBOX} role={decorative ? "presentation" : "img"} aria-hidden={decorative || undefined} aria-label={label}>
          {!decorative && <title>{title}</title>}
          <rect width="220" height="220" rx="44" fill={lightTile ? "#FAFAFA" : "#09090B"} />
          <g transform="translate(6, 22)" color={lightTile ? "#0A0A0C" : "#FFFFFF"}>
            <Mark tone={lightTile ? "light" : "dark"} />
          </g>
        </svg>
      </span>
    );
  }

  return (
    <span className={cn("postry-logo", className)} data-variant="lockup" data-tone={tone} style={sizeStyle}>
      <svg viewBox={LOCKUP_VIEWBOX} role={decorative ? "presentation" : "img"} aria-hidden={decorative || undefined} aria-label={label}>
        {!decorative && <title>{title}</title>}
        <Mark tone={resolvedTone} />
        <text
          className="postry-logo-word"
          x="234"
          y="142"
          fill="currentColor"
          fontFamily="Inter, 'Helvetica Neue', Helvetica, Arial, sans-serif"
          fontSize="88"
          fontWeight="500"
          letterSpacing="-2.6"
        >
          Postry
        </text>
      </svg>
    </span>
  );
}
