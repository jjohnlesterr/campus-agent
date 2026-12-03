"use client"

import { ExternalLink, Maximize2 } from "lucide-react"
import { useState } from "react"

import { ImageLightbox } from "@/components/shared/image-lightbox"

/**
 * The official calendar image at full column width and its natural height (it is tall),
 * so the dates stay readable without cropping. View Full Size opens the shared zoomable
 * viewer; the original file can also be opened in a new tab.
 */
export function CalendarImage({ src, alt }: { src: string; alt: string }) {
  const [open, setOpen] = useState(false)
  return (
    <figure className="overflow-hidden rounded-2xl border bg-background">
      <figcaption className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:px-5">
        <span className="text-sm font-medium">Official academic calendar</span>
        <span className="flex flex-wrap items-center gap-2">
          <a
            href={src}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-9 items-center gap-1.5 rounded-full border bg-background px-3.5 text-sm font-medium text-foreground transition-colors outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/40"
          >
            <ExternalLink className="size-3.5" aria-hidden="true" />
            Open image
            <span className="sr-only">(opens in a new tab)</span>
          </a>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors outline-none hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring/40"
          >
            <Maximize2 className="size-3.5" aria-hidden="true" />
            View Full Size
          </button>
        </span>
      </figcaption>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="View the academic calendar full size"
        className="block w-full cursor-zoom-in outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL from private storage */}
        <img src={src} alt={alt} className="h-auto w-full" />
      </button>
      <ImageLightbox src={src} alt={alt} open={open} onOpenChange={setOpen} />
    </figure>
  )
}
