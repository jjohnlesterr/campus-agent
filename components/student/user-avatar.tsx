"use client"

import { useState } from "react"

import { cn } from "cn"

/** Up to two initials from a display name or email ("Juan Dela Cruz" → "JC"). */
export function initialsOf(name: string) {
  const words = name.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean)
  if (words.length === 0) return "?"
  const first = words[0][0]
  const last = words.length > 1 ? words[words.length - 1][0] : ""
  return (first + last).toUpperCase()
}

const SIZES = {
  sm: "size-7 text-[0.625rem]",
  md: "size-8 text-[0.6875rem]",
  lg: "size-14 text-lg",
  xl: "size-20 text-2xl",
}

/**
 * The user's profile photo, or their initials in the WUP Agent soft green when there is
 * none or it can't be loaded (e.g. an expired link). Decorative: the name is always shown
 * beside it.
 */
export function UserAvatar({ name, src, size = "md", className }: { name: string; src?: string | null; size?: keyof typeof SIZES; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  const showImage = !!src && failed !== src

  return (
    <span
      aria-hidden="true"
      className={cn("relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent font-semibold text-accent-foreground", SIZES[size], className)}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element -- short-lived signed storage links
        <img src={src} alt="" className="size-full object-cover" onError={() => setFailed(src)} />
      ) : (
        initialsOf(name)
      )}
    </span>
  )
}
