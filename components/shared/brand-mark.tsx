import { cn } from "cn"

// The WUP Agent mark: the supplied logo (public/assets/new-logo.svg, a sage-green stroke and
// a white "V" stroke) centered in a dark forest-green rounded square. Drawn inline so it stays
// sharp at every size and needs no image request. scripts/generate-brand-icons.mjs draws the
// same mark into public/assets/wup-agent-mark.{svg,png} and the app icons (app/icon.png,
// app/apple-icon.png, app/favicon.ico).
export const MARK_TILE = "#03452B"
export const MARK_SAGE = "#A8D5A2"

/** The supplied logo's paths, unchanged (viewBox 0 0 120 120). */
export const MARK_SAGE_PATH = "M20 32 L42 88"
export const MARK_WHITE_PATH = "M48 32 L69 88 L96 32"
export const MARK_STROKE_WIDTH = 10
/** Centers the logo (its strokes span x 15–101, y 27–93) in the tile at 76%, as supplied. */
export const MARK_TRANSFORM = "translate(60 60) scale(0.76) translate(-58 -60)"
/** Tile corner radius, in the 120-unit viewBox. */
export const MARK_RADIUS = 28

/** Decorative: always paired with the "WUP Agent" wordmark or an accessible label. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 120" aria-hidden="true" focusable="false" className={cn("block shrink-0", className)}>
      <rect width="120" height="120" rx={MARK_RADIUS} fill={MARK_TILE} />
      <g transform={MARK_TRANSFORM} fill="none" strokeWidth={MARK_STROKE_WIDTH} strokeLinecap="round">
        <path d={MARK_SAGE_PATH} stroke={MARK_SAGE} />
        <path d={MARK_WHITE_PATH} stroke="#ffffff" strokeLinejoin="round" />
      </g>
    </svg>
  )
}
