"use client"

import { ChevronLeft, ChevronRight } from "lucide-react"
import Image from "next/image"
import { useEffect, useState } from "react"

import { cn } from "cn"

export type GallerySlide = {
  src: string
  alt: string
  /** CSS object-position, to keep the subject in frame when the image is cropped. */
  position?: string
  /**
   * "contain" shows the whole image (for graphics with text that must not be cropped),
   * over a blurred, darkened copy of itself so the frame stays filled. Default "cover".
   */
  fit?: "cover" | "contain"
}

const INTERVAL = 5000
const SIZES = "(min-width: 1280px) 1216px, (min-width: 1024px) calc(100vw - 4rem), (min-width: 640px) calc(100vw - 3rem), calc(100vw - 2rem)"

const control =
  "inline-flex size-10 cursor-pointer items-center justify-center rounded-full border border-foreground/15 bg-white text-foreground transition-[background-color,border-color,transform] duration-150 ease-out outline-none hover:border-primary/30 hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/40 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100"

/**
 * Large photo slider: one image at a time, cross-fading. It advances every 5 seconds;
 * the arrows and dots jump straight to a slide and restart the 5-second wait. Autoplay
 * pauses while the pointer or keyboard focus is on the slider, and is off under
 * prefers-reduced-motion (the controls still work).
 */
export function AboutGallery({ slides, className }: { slides: GallerySlide[]; className?: string }) {
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const [reducedMotion, setReducedMotion] = useState(false)
  const autoplay = !paused && !reducedMotion && slides.length > 1

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)")
    const update = () => setReducedMotion(query.matches)
    update()
    query.addEventListener("change", update)
    return () => query.removeEventListener("change", update)
  }, [])

  // One timer per slide shown: any change of slide (auto or manual) starts a fresh wait.
  useEffect(() => {
    if (!autoplay) return
    const timer = window.setTimeout(() => setIndex((i) => (i + 1) % slides.length), INTERVAL)
    return () => window.clearTimeout(timer)
  }, [autoplay, index, slides.length])

  const go = (next: number) => setIndex((next + slides.length) % slides.length)

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Campus photos"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false)
      }}
      className={className}
    >
      <div
        aria-live={autoplay ? "off" : "polite"}
        className="relative aspect-[16/9] overflow-hidden rounded-2xl bg-accent lg:aspect-[2/1]"
      >
        {slides.map((slide, i) => (
          <div
            key={slide.src}
            role="group"
            aria-roledescription="slide"
            aria-label={`${i + 1} of ${slides.length}`}
            aria-hidden={i !== index}
            className={cn(
              "absolute inset-0 transition-opacity duration-700 ease-out motion-reduce:transition-none",
              i === index ? "opacity-100" : "opacity-0",
            )}
          >
            {slide.fit === "contain" && (
              <Image src={slide.src} alt="" aria-hidden="true" fill sizes="480px" className="scale-110 object-cover blur-2xl brightness-50" />
            )}
            <Image
              src={slide.src}
              alt={slide.alt}
              fill
              preload={i === 0}
              sizes={SIZES}
              className={slide.fit === "contain" ? "object-contain" : "object-cover"}
              style={{ objectPosition: slide.position }}
            />
          </div>
        ))}
      </div>

      {slides.length > 1 && (
        <div className="mt-5 flex items-center justify-center gap-4">
          <button type="button" onClick={() => go(index - 1)} aria-label="Previous photo" className={control}>
            <ChevronLeft className="size-4" aria-hidden="true" />
          </button>
          <div className="flex items-center">
            {slides.map((slide, i) => (
              <button
                key={slide.src}
                type="button"
                onClick={() => go(i)}
                aria-label={`Show photo ${i + 1} of ${slides.length}`}
                aria-current={i === index ? "true" : undefined}
                className="group flex h-8 cursor-pointer items-center px-1.5 outline-none"
              >
                <span
                  className={cn(
                    "block h-2.5 rounded-full transition-[width,background-color] duration-300 ease-out group-focus-visible:ring-3 group-focus-visible:ring-ring/40 motion-reduce:transition-none",
                    i === index ? "w-7 bg-primary" : "w-2.5 bg-foreground/20 group-hover:bg-foreground/40",
                  )}
                />
              </button>
            ))}
          </div>
          <button type="button" onClick={() => go(index + 1)} aria-label="Next photo" className={control}>
            <ChevronRight className="size-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </section>
  )
}
