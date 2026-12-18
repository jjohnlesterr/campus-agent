import { cn } from "cn"

import { WupAgentLogo } from "@/components/landing/brand"
import { BrandMark } from "@/components/shared/brand-mark"

/**
 * Full logo: the WUP Agent mark beside the wordmark (the same lockup as the public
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

/** The mark alone, in a `size`×`size` box, for tight spaces (collapsed sidebars, chat avatars). */
export function LogoMark({ size = 32, className }: { size?: number; className?: string; priority?: boolean }) {
  return (
    <span aria-hidden="true" className={cn("flex shrink-0 items-center justify-center", className)} style={{ width: size, height: size }}>
      <BrandMark className="size-full" />
    </span>
  )
}
