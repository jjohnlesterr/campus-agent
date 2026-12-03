// Layered, flowing waves behind the landing hero: soft sage, cream and forest-green bands
// that rise from the bottom-left and bottom-right corners and leave the top and center of
// the hero plain. Pure SVG, drawn on the server; each band drifts slowly with a CSS
// transform (see .hero-wave in globals.css), which stops under prefers-reduced-motion.

type Layer = {
  /** Top edge of the band, drawn left to right in a 900 x 520 corner box. */
  ridge: string
  /** Gradient stops, light crest first. */
  from: string
  to: string
  opacity: number
}

// Back to front: pale and tall first, deeper green and lower toward the corner. Ridges start
// and end past the box edges so a drifting band never shows a gap along the hero's edge.
const LEFT: Layer[] = [
  { ridge: "M-80 120 C 120 96, 250 210, 430 288 S 740 430, 980 540", from: "#eef3e3", to: "#cfe0c0", opacity: 0.75 },
  { ridge: "M-80 236 C 110 206, 240 280, 370 346 S 620 470, 840 560", from: "#dbe8cd", to: "#a9c99c", opacity: 0.8 },
  { ridge: "M-80 330 C 80 312, 190 366, 300 418 S 480 500, 620 560", from: "#b9d4a9", to: "#6fa47b", opacity: 0.85 },
  { ridge: "M-80 420 C 60 404, 150 440, 240 476 S 360 530, 440 560", from: "#7fb08a", to: "#1f6b45", opacity: 0.9 },
]

const RIGHT: Layer[] = [
  { ridge: "M-80 560 C 180 470, 420 380, 600 280 S 820 140, 980 150", from: "#f1f5e7", to: "#d3e3c4", opacity: 0.75 },
  { ridge: "M60 560 C 280 500, 460 420, 620 340 S 830 240, 980 250", from: "#dce9cf", to: "#a3c697", opacity: 0.8 },
  { ridge: "M260 560 C 420 510, 560 450, 690 392 S 880 330, 980 336", from: "#bad5ab", to: "#66a074", opacity: 0.85 },
  { ridge: "M440 560 C 560 530, 660 486, 760 446 S 900 410, 980 414", from: "#80b18b", to: "#1a6340", opacity: 0.9 },
]

function Corner({ side, layers }: { side: "left" | "right"; layers: Layer[] }) {
  return (
    <svg
      viewBox="0 0 900 520"
      preserveAspectRatio={side === "left" ? "xMinYMax meet" : "xMaxYMax meet"}
      className={`hero-waves-corner hero-waves-${side}`}
      focusable="false"
    >
      <defs>
        {layers.map((layer, i) => (
          <linearGradient
            key={i}
            id={`hero-wave-${side}-${i}`}
            x1={side === "left" ? "0.35" : "0.65"}
            y1="0"
            x2={side === "left" ? "0.6" : "0.4"}
            y2="1"
          >
            <stop offset="0" stopColor={layer.from} />
            <stop offset="1" stopColor={layer.to} />
          </linearGradient>
        ))}
      </defs>
      {layers.map((layer, i) => (
        <g key={i} className={`hero-wave hero-wave-${i + 1}`}>
          <path
            d={`${layer.ridge} L 980 600 L -80 600 Z`}
            fill={`url(#hero-wave-${side}-${i})`}
            fillOpacity={layer.opacity}
          />
          {/* Soft light along the crest gives each band its rounded, lit edge. */}
          <path d={layer.ridge} fill="none" stroke="#ffffff" strokeOpacity={0.55 - i * 0.1} strokeWidth="1.5" />
        </g>
      ))}
    </svg>
  )
}

export function HeroWaves({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={`hero-waves ${className ?? ""}`}>
      {/* A low, pale swell across the full width ties the two corners together. */}
      <svg viewBox="0 0 1440 160" preserveAspectRatio="none" className="hero-waves-floor" focusable="false">
        <defs>
          <linearGradient id="hero-wave-floor" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#eef3e2" stopOpacity="0" />
            <stop offset="1" stopColor="#dbe8cc" stopOpacity="0.9" />
          </linearGradient>
        </defs>
        <path
          className="hero-wave hero-wave-floor"
          d="M-40 120 C 240 60, 520 70, 760 96 S 1200 130, 1480 70 L 1480 200 L -40 200 Z"
          fill="url(#hero-wave-floor)"
        />
      </svg>
      <Corner side="left" layers={LEFT} />
      <Corner side="right" layers={RIGHT} />
    </div>
  )
}
