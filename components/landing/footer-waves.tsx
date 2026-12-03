import { cn } from "cn"

// Abstract wave landscape behind the public footer: filled wave bands with thin contour
// lines, concentrated at the bottom and faded out toward the content above. Each layer is
// two identical wave periods wide and drifts left by one period (CSS, .footer-drift in
// globals.css), so the loop is seamless. Rendered on the server; no client JavaScript.

const PERIOD = 1440 // viewBox units per wave period; each layer spans two
const HEIGHT = 320

type Harmonic = [amplitude: number, frequency: number, phase: number]

/** A wave of whole-number harmonics, so it repeats exactly every PERIOD. */
function wavePoints(base: number, harmonics: Harmonic[]) {
  const points: string[] = []
  for (let x = 0; x <= PERIOD * 2; x += 24) {
    const y = harmonics.reduce((sum, [a, f, p]) => sum + a * Math.sin((2 * Math.PI * f * x) / PERIOD + p), base)
    points.push(`${x},${y.toFixed(1)}`)
  }
  return points
}

const line = (base: number, harmonics: Harmonic[]) => `M${wavePoints(base, harmonics).join(" L")}`
const band = (base: number, harmonics: Harmonic[]) => `${line(base, harmonics)} L${PERIOD * 2},${HEIGHT} L0,${HEIGHT} Z`

// Back to front: lighter emerald bands behind, the deep base color in front.
const LAYERS = [
  {
    duration: "140s",
    reverse: true,
    fills: [{ d: band(150, [[34, 1, 0.4], [12, 2, 1.8]]), fill: "#0c6b45", opacity: 0.22 }],
    contours: [118, 138, 158].map((base, i) => line(base, [[34, 1, 0.4 + i * 0.12], [12, 2, 1.8]])),
  },
  {
    duration: "100s",
    reverse: false,
    fills: [{ d: band(205, [[28, 1, 2.2], [10, 3, 0.6]]), fill: "#075236", opacity: 0.55 }],
    contours: [188, 205].map((base, i) => line(base, [[28, 1, 2.2 + i * 0.1], [10, 3, 0.6]])),
  },
  {
    duration: "75s",
    reverse: true,
    fills: [{ d: band(258, [[22, 1, 4.1], [8, 2, 2.9]]), fill: "#021f15", opacity: 0.85 }],
    contours: [line(258, [[22, 1, 4.1], [8, 2, 2.9]])],
  },
]

export function FooterWaves({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-0 -z-10 overflow-hidden",
        // Deep emerald base with soft light rising from the bottom corners.
        "bg-[radial-gradient(55%_45%_at_8%_100%,rgb(18_128_84/0.28),transparent),radial-gradient(50%_45%_at_95%_100%,rgb(18_128_84/0.22),transparent),linear-gradient(to_bottom,#03452b,#02301e_70%,#021f15)]",
        className,
      )}
    >
      {/* Waves fill the lower part and fade out before the footer content. */}
      <div className="absolute inset-x-0 bottom-0 h-[62%] [mask-image:linear-gradient(to_top,black_55%,transparent)]">
        {/* Each layer is wider on small screens so the waves keep a gentle slope. */}
        {LAYERS.map((layer, i) => (
          <div
            key={i}
            className="footer-drift absolute inset-y-0 left-0 w-[400%] sm:w-[300%] lg:w-[200%]"
            style={{ animationDuration: layer.duration, animationDirection: layer.reverse ? "reverse" : "normal" }}
          >
            <svg viewBox={`0 0 ${PERIOD * 2} ${HEIGHT}`} preserveAspectRatio="none" className="size-full">
              {layer.fills.map((f) => (
                <path key={f.d} d={f.d} fill={f.fill} fillOpacity={f.opacity} />
              ))}
              {layer.contours.map((d) => (
                <path key={d} d={d} fill="none" stroke="#7fcba3" strokeOpacity={0.14} strokeWidth={1} vectorEffect="non-scaling-stroke" />
              ))}
            </svg>
          </div>
        ))}
      </div>
    </div>
  )
}
