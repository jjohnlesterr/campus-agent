"use client"

import { UserRound } from "lucide-react"
import Image from "next/image"
import { useEffect, useRef } from "react"

import { cn } from "cn"

export type DeveloperIdCardProps = {
  name: string
  role: string
  program: string
  project: string
  year: string
  /** Portrait image path (e.g. "/assets/developer.jpg"). Without one, a placeholder shows. */
  portraitSrc?: string
  className?: string
}

const MAX_SWING = 38 // degrees the card can be dragged from rest
const MAX_TILT = 9 // degrees of mouse-follow tilt

/**
 * A developer ID card hanging from a lanyard. The lanyard, clip and plastic holder swing
 * together from the top of the strap: a slow idle sway, a small 3D tilt toward the mouse,
 * and a pendulum you can drag that springs back to rest. Motion runs on one
 * requestAnimationFrame loop that only animates while the card is on screen, and stops
 * entirely under prefers-reduced-motion.
 */
export function DeveloperIdCard({ name, role, program, project, year, portraitSrc, className }: DeveloperIdCardProps) {
  const areaRef = useRef<HTMLDivElement>(null)
  const pivotRef = useRef<HTMLDivElement>(null)
  const sheenRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ pointerId: number; offset: number } | null>(null)
  const motion = useRef({ angle: 0, velocity: 0, dragTarget: 0, tiltX: 0, tiltY: 0, targetTiltX: 0, targetTiltY: 0, enabled: false })

  useEffect(() => {
    const area = areaRef.current
    const pivot = pivotRef.current
    if (!area || !pivot) return
    const state = motion.current
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)")
    let frame = 0
    let last = 0
    let visible = false
    const start = performance.now()

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick)
      const dt = Math.min((now - (last || now)) / 1000, 1 / 30)
      last = now
      if (dt === 0) return
      const t = (now - start) / 1000

      if (dragRef.current) {
        const previous = state.angle
        state.angle += (state.dragTarget - state.angle) * 0.35
        state.velocity = (state.angle - previous) / dt
      } else {
        // Damped spring toward a slow idle sway around rest.
        const rest = 2.4 * Math.sin(t * 1.15) + 0.5 * Math.sin(t * 2.3)
        state.velocity += (-26 * (state.angle - rest) - 3.2 * state.velocity) * dt
        state.angle += state.velocity * dt
      }
      state.tiltX += (state.targetTiltX - state.tiltX) * 0.08
      state.tiltY += (state.targetTiltY - state.tiltY) * 0.08

      // Swinging also turns the card a little in depth, as a real card would.
      pivot.style.transform = `rotateZ(${state.angle.toFixed(3)}deg) rotateX(${state.tiltX.toFixed(3)}deg) rotateY(${(state.tiltY - state.angle * 0.5).toFixed(3)}deg)`
      if (sheenRef.current) sheenRef.current.style.transform = `translateX(${(state.tiltY * 3 - state.angle * 2).toFixed(2)}%)`
    }

    const sync = () => {
      state.enabled = !reducedMotion.matches
      cancelAnimationFrame(frame)
      frame = 0
      last = 0
      if (!state.enabled) {
        pivot.style.transform = ""
        return
      }
      if (visible && !document.hidden) frame = requestAnimationFrame(tick)
    }

    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      sync()
    })
    observer.observe(area)
    document.addEventListener("visibilitychange", sync)
    reducedMotion.addEventListener("change", sync)
    sync()
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      document.removeEventListener("visibilitychange", sync)
      reducedMotion.removeEventListener("change", sync)
    }
  }, [])

  /** Angle (degrees) of the pointer around the top of the lanyard; 0 is straight down. */
  function pointerAngle(event: React.PointerEvent) {
    const rect = areaRef.current!.getBoundingClientRect()
    const dx = event.clientX - (rect.left + rect.width / 2)
    const dy = Math.max(event.clientY - rect.top, 1)
    return (-Math.atan2(dx, dy) * 180) / Math.PI
  }

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    const state = motion.current
    if (!state.enabled || event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = { pointerId: event.pointerId, offset: pointerAngle(event) - state.angle }
    state.dragTarget = state.angle
  }

  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const state = motion.current
    if (!state.enabled) return
    const drag = dragRef.current
    if (drag?.pointerId === event.pointerId) {
      const target = pointerAngle(event) - drag.offset
      state.dragTarget = Math.max(-MAX_SWING, Math.min(MAX_SWING, target))
      return
    }
    if (event.pointerType !== "mouse") return
    // Mouse-follow tilt: the card turns slightly toward the pointer.
    const rect = areaRef.current!.getBoundingClientRect()
    const x = (event.clientX - rect.left) / rect.width - 0.5
    const y = (event.clientY - rect.top) / rect.height - 0.5
    state.targetTiltY = Math.max(-1, Math.min(1, x * 2)) * MAX_TILT
    state.targetTiltX = Math.max(-1, Math.min(1, -y * 2)) * (MAX_TILT * 0.7)
  }

  function endDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null
  }

  function onPointerLeave() {
    motion.current.targetTiltX = 0
    motion.current.targetTiltY = 0
  }

  return (
    <div
      ref={areaRef}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      className={cn("relative flex justify-center [perspective:1400px]", className)}
    >
      <div ref={pivotRef} className="flex origin-top flex-col items-center [transform-style:preserve-3d] will-change-transform">
        <Lanyard />
        <Clip />

        <figure
          aria-label={`Developer ID card: ${name}, ${role}`}
          onPointerDown={onPointerDown}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className="relative -mt-7 flex aspect-[3/4] w-[292px] cursor-grab touch-pan-y flex-col rounded-[22px] border border-white/70 bg-[linear-gradient(160deg,rgb(255_255_255/0.6),rgb(232_238_228/0.28)_45%,rgb(214_224_208/0.5))] p-2.5 pt-8 shadow-[inset_0_1px_0_rgb(255_255_255/0.95),inset_0_0_0_1px_rgb(20_32_25/0.1),0_0_0_1px_rgb(20_32_25/0.07),0_40px_64px_-34px_rgb(2_40_25/0.55),0_12px_26px_-16px_rgb(2_40_25/0.3)] select-none active:cursor-grabbing sm:w-[332px] sm:p-3 sm:pt-9"
        >
          {/* Punched slot the clip passes through */}
          <span
            aria-hidden="true"
            className="absolute top-3 left-1/2 h-2.5 w-14 -translate-x-1/2 rounded-full bg-[rgb(20_32_25/0.16)] shadow-[inset_0_1px_2px_rgb(0_0_0/0.25),0_1px_0_rgb(255_255_255/0.8)] sm:top-3.5"
          />

          {/* Badge: editorial heading, centered portrait, label/value rows. */}
          <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-[14px] bg-[#fbfbf6] px-4 pt-4 pb-3.5 shadow-[0_1px_2px_rgb(0_0_0/0.06)] ring-1 ring-black/5 sm:px-5 sm:pt-5 sm:pb-4">
            <div className="flex items-end justify-between gap-3 border-b-[1.5px] border-[#03452b] pb-2">
              <p className="text-[26px] leading-[0.92] font-extrabold tracking-[-0.03em] text-foreground uppercase sm:text-[30px]">
                Developer
                <br />
                Card
              </p>
              <span className="pb-0.5 text-[11px] font-semibold tracking-[0.06em] text-[#03452b] tabular-nums sm:text-xs">{year}</span>
            </div>
            <p className="mt-1.5 text-[9px] tracking-[0.22em] text-muted-foreground uppercase sm:text-[10px]">
              {project} / BSIT
            </p>

            <div className="flex flex-1 items-center justify-center py-1.5">
              <div className="relative aspect-square w-[48%] shrink-0 overflow-hidden rounded-md bg-[#e7eddf] ring-1 ring-black/5">
                {portraitSrc ? (
                  <Image src={portraitSrc} alt={`Portrait of ${name}`} fill sizes="(min-width: 640px) 130px, 116px" className="object-cover object-[50%_20%]" draggable={false} />
                ) : (
                  // Placeholder until a real portrait is set through `portraitSrc`.
                  <div className="flex size-full items-center justify-center bg-[radial-gradient(rgb(3_69_43/0.13)_1px,transparent_1.6px)] [background-size:9px_9px]">
                    <UserRound className="size-8 text-[#03452b]/45" aria-hidden="true" strokeWidth={1.5} />
                  </div>
                )}
              </div>
            </div>

            <dl className="divide-y divide-black/[0.08] border-t border-black/[0.08]">
              <Field label="Name" value={name} />
              <Field label="Role" value={role} />
              <Field label="Program" value={program} />
              <Field label="Project" value={project} />
            </dl>
          </div>

          {/* Plastic sheen: a soft diagonal reflection that slides as the card turns. Kept faint so it never washes out the portrait or text. */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]">
            <div
              ref={sheenRef}
              className="absolute inset-y-0 -left-1/4 w-[150%] bg-[linear-gradient(112deg,transparent_36%,rgb(255_255_255/0.26)_42%,rgb(255_255_255/0.05)_47%,transparent_51%)]"
            />
            <div className="absolute inset-0 rounded-[inherit] shadow-[inset_0_0_0_1.5px_rgb(255_255_255/0.55),inset_0_-10px_18px_-14px_rgb(2_40_25/0.25)]" />
          </div>
        </figure>
      </div>
    </div>
  )
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-[5px] sm:py-1.5">
      <dt className="shrink-0 text-[9px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">{label}</dt>
      <dd className="min-w-0 text-right text-[12px] break-words leading-snug font-semibold text-foreground sm:text-[13px]">{value}</dd>
    </div>
  )
}

/** Woven fabric strap that runs up out of view, printed with the product name. */
function Lanyard() {
  return (
    <div
      aria-hidden="true"
      className="relative h-[150px] w-[34px] overflow-hidden border-x border-white/10 bg-[repeating-linear-gradient(90deg,rgb(255_255_255/0.05)_0_1px,transparent_1px_3px),repeating-linear-gradient(0deg,rgb(0_0_0/0.14)_0_1px,transparent_1px_4px),linear-gradient(90deg,#022c1c,#03452b_28%,#0b5d3c_50%,#03452b_72%,#022c1c)] [mask-image:linear-gradient(to_bottom,transparent,black_22%)] sm:h-[190px]"
    >
      <span className="absolute inset-x-0 top-3 flex flex-col items-center gap-6 font-mono text-[8px] font-semibold tracking-[0.3em] text-white/30 [writing-mode:vertical-rl]">
        <span>WUP AGENT</span>
        <span>WUP AGENT</span>
        <span>WUP AGENT</span>
      </span>
    </div>
  )
}

/** Metal crimp on the strap end, swivel, ring and lobster clip. */
function Clip() {
  return (
    <svg aria-hidden="true" width="56" height="80" viewBox="0 0 46 66" className="relative z-10 -mt-px drop-shadow-[0_2px_2px_rgb(0_0_0/0.25)]">
      <defs>
        <linearGradient id="id-card-metal" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#7c867f" />
          <stop offset="0.3" stopColor="#eef1ee" />
          <stop offset="0.55" stopColor="#a9b2ac" />
          <stop offset="0.8" stopColor="#f6f7f5" />
          <stop offset="1" stopColor="#8a948d" />
        </linearGradient>
      </defs>
      {/* Crimp clamped over the strap */}
      <rect x="9" y="0" width="28" height="14" rx="3" fill="url(#id-card-metal)" />
      <rect x="9" y="9" width="28" height="1" fill="#000" opacity="0.12" />
      {/* Swivel barrel and ring */}
      <rect x="19" y="13" width="8" height="9" rx="2" fill="url(#id-card-metal)" />
      <circle cx="23" cy="27" r="5.5" fill="none" stroke="url(#id-card-metal)" strokeWidth="2.6" />
      {/* Lobster clip loop through the holder slot */}
      <path d="M23 32.5c-7.5 2.6-9.5 15.5-5.6 24.5 2.5 5.6 8.7 5.6 11.2 0 3.9-9 1.9-21.9-5.6-24.5z" fill="none" stroke="url(#id-card-metal)" strokeWidth="3.2" />
      <path d="M27.4 38.5l3.6-2.2" stroke="url(#id-card-metal)" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  )
}
