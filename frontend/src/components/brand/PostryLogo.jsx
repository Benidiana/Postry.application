import { cn } from "@/lib/utils";
import {
  DOTS,
  ICON_VIEWBOX,
  LOCKUP_VIEWBOX,
  TILE_VIEWBOX,
  TRAJECTORY,
} from "./postryLogoGeometry";
import "./postry-logo.css";

const LIGHT_MARK = "#000000";
const LIGHT_WORD = "#0f0c29";
const DARK_MARK = "#ffffff";
const DARK_WORD = "#f6f1ea";

function Mark({ fill }) {
  return (
    <g transform="translate(8, 12)">
      {DOTS.map((dot) => (
        <circle
          key={dot.cx}
          cx={dot.cx}
          cy={dot.cy}
          r={dot.r}
          fill={fill}
        />
      ))}
      <path d={TRAJECTORY} fill={fill} />
    </g>
  );
}

function paints(tone) {
  if (tone === "dark") return { mark: DARK_MARK, word: DARK_WORD };
  if (tone === "light") return { mark: LIGHT_MARK, word: LIGHT_WORD };
  return { mark: "currentColor", word: "currentColor" };
}

/**
 * Postry brand mark. Geometry matches the finalized 2D SVGs.
 * Light surfaces use a pure black mark; dark surfaces use a white mark.
 * `tone="auto"` inherits currentColor. No tile or box behind the dots.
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

  if (variant === "icon" || variant === "tile") {
    return (
      <span className={cn("postry-logo", className)} data-variant={variant} data-tone={tone} style={sizeStyle}>
        <svg viewBox={variant === "tile" ? TILE_VIEWBOX : ICON_VIEWBOX} role={decorative ? "presentation" : "img"} aria-hidden={decorative || undefined} aria-label={label}>
          {!decorative && <title>{title}</title>}
          {variant === "tile" ? (
            <g transform="translate(6, 22)">
              <Mark fill={paint.mark} />
            </g>
          ) : (
            <Mark fill={paint.mark} />
          )}
        </svg>
      </span>
    );
  }

  return (
    <span className={cn("postry-logo", className)} data-variant="lockup" data-tone={tone} style={sizeStyle}>
      <svg viewBox={LOCKUP_VIEWBOX} role={decorative ? "presentation" : "img"} aria-hidden={decorative || undefined} aria-label={label}>
        {!decorative && <title>{title}</title>}
        <Mark fill={paint.mark} />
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
