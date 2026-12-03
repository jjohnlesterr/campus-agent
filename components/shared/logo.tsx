import Image from "next/image"
import { cn } from "cn"

import { WupAgentLogo } from "@/components/landing/brand"

// public/assets/wupagent-mark.png is the dot-matrix rider on a transparent background (416×286).
const MARK_SRC = "/assets/wupagent-mark.png"
const MARK_RATIO = 286 / 416

/**
 * Full logo: the rider mark beside the WupAgent wordmark (the same lockup as the public
 * header). `className` sizes and places the box; the lockup is centered in it vertically.
 * The wordmark is real text, so the logo needs no alt text.
 */
export function Logo({ className, priority = false }: { className?: string; priority?: boolean }) {
  return (
    <span className={cn("inline-flex items-center", className)}>
      <WupAgentLogo preload={priority} />
    </span>
  )
}

/** The rider alone, centered in a `size`×`size` box, for tight spaces (collapsed sidebars, chat avatars). */
export function LogoMark({ size = 32, className, priority = false }: { size?: number; className?: string; priority?: boolean }) {
  return (
    <span aria-hidden="true" className={cn("flex shrink-0 items-center justify-center", className)} style={{ width: size, height: size }}>
      <Image src={MARK_SRC} width={size} height={Math.round(size * MARK_RATIO)} alt="" preload={priority} className="block h-auto w-full" />
    </span>
  )
}
