import { cn } from "cn"

/** Up to two initials from a display name or email ("Juan Dela Cruz" → "JC"). */
export function initialsOf(name: string) {
  const words = name.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean)
  if (words.length === 0) return "?"
  const first = words[0][0]
  const last = words.length > 1 ? words[words.length - 1][0] : ""
  return (first + last).toUpperCase()
}

/** Initials avatar in the WupAgent soft green. Decorative: the name is always shown beside it. */
export function UserAvatar({ name, size = "md", className }: { name: string; size?: "sm" | "md" | "lg"; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-accent font-semibold text-accent-foreground",
        size === "sm" && "size-7 text-[0.625rem]",
        size === "md" && "size-8 text-[0.6875rem]",
        size === "lg" && "size-14 text-lg",
        className,
      )}
    >
      {initialsOf(name)}
    </span>
  )
}
