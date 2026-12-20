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

const LIGHT_MARK = "#6f52d6";
const LIGHT_WORD = "#0f0c29";
const DARK_INK = "#f6f1ea";
const TILE_LIGHT = "#f3f5fb";
const TILE_DARK = "#6e56cf";

function opacities(tone) {
  if (tone === "dark") return OPACITY.dark;
  return OPACITY.light;
}

function Mark({ tone, fill }) {
  const o = opacities(tone);
  return (
    <g transform="translate(8, 12)">
      {DOTS.map((dot, i) => (
        <circle
          key={dot.cx}
          cx={dot.cx}
          cy={dot.cy}
          r={dot.r}
          fill={fill}
          fillOpacity={o.dots[i]}
        />
      ))}
      <path d={TRAJECTORY} fill={fill} fillOpacity={o.trail} />
    </g>
  );
}

function paints(tone) {
  if (tone === "dark") return { mark: DARK_INK, word: DARK_INK, opacityTone: "dark" };
  if (tone === "light") return { mark: LIGHT_MARK, word: LIGHT_WORD, opacityTone: "light" };
  return { mark: "currentColor", word: "currentColor", opacityTone: "light" };
}

/**
 * Postry brand mark. Geometry matches the finalized 2D SVGs.
 * Colours follow main's existing palette: violet mark on light surfaces,
 * cream mark on dark surfaces. `tone="auto"` inherits currentColor.
 */
export default function PostryLogo({
  variant = "lockup",
  tone = "auto",
  size,
  className,
  title = "Postry",
  decorative = false,
}) {
  const paint = paints(tone);
  const label = decorative ? undefined : title;
  const sizeStyle = size ? { "--postry-logo-size": typeof size === "number" ? `${size}px` : size } : undefined;

  if (variant === "icon") {
    return (
      <span className={cn("postry-logo", className)} data-variant="icon" data-tone={tone} style={sizeStyle}>
        <svg viewBox={ICON_VIEWBOX} role={decorative ? "presentation" : "img"} aria-hidden={decorative || undefined} aria-label={label}>
          {!decorative && <title>{title}</title>}
          <Mark tone={paint.opacityTone} fill={paint.mark} />
        </svg>
      </span>
    );
  }

  if (variant === "tile") {
    const lightTile = tone !== "dark";
    return (
      <span className={cn("postry-logo", className)} data-variant="tile" data-tone={tone} style={sizeStyle}>
        <svg viewBox={TILE_VIEWBOX} role={decorative ? "presentation" : "img"} aria-hidden={decorative || undefined} aria-label={label}>
          {!decorative && <title>{title}</title>}
          <rect width="220" height="220" rx="44" fill={lightTile ? TILE_LIGHT : TILE_DARK} />
          <g transform="translate(6, 22)">
            <Mark tone={lightTile ? "light" : "dark"} fill={lightTile ? LIGHT_MARK : DARK_INK} />
          </g>
        </svg>
      </span>
    );
  }

  return (
    <span className={cn("postry-logo", className)} data-variant="lockup" data-tone={tone} style={sizeStyle}>
      <svg viewBox={LOCKUP_VIEWBOX} role={decorative ? "presentation" : "img"} aria-hidden={decorative || undefined} aria-label={label}>
        {!decorative && <title>{title}</title>}
        <Mark tone={paint.opacityTone} fill={paint.mark} />
        <text
          className="postry-logo-word"
          x="234"
          y="142"
          fill={paint.word}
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
