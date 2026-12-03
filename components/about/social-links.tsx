import { cn } from "cn"

type Platform = "facebook" | "github" | "instagram"

export type SocialLink = { platform: Platform; label: string; href: string }

// lucide-react 1.x has no brand icons; these follow its 24px, 2px-stroke outline style.
const ICONS: Record<Platform, React.ReactNode> = {
  facebook: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M15 7.5h-1.5A2.5 2.5 0 0 0 11 10v12" />
      <path d="M8.5 13.5h6" />
    </>
  ),
  github: (
    <>
      <path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4" />
      <path d="M9 18c-4.51 2-5-2-7-2" />
    </>
  ),
  instagram: (
    <>
      <rect x="2" y="2" width="20" height="20" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <path d="M17.5 6.5h.01" />
    </>
  ),
}

/** Small outline pills (icon + label) that open each profile in a new tab. */
export function SocialLinks({ links, className }: { links: readonly SocialLink[]; className?: string }) {
  return (
    <ul aria-label="Social media" className={cn("flex flex-wrap gap-2", className)}>
      {links.map((link) => (
        <li key={link.href}>
          <a
            href={link.href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-10 items-center gap-2 rounded-full border border-foreground/15 bg-white/60 px-4 text-sm font-medium text-foreground transition-[background-color,border-color,color] duration-150 outline-none hover:border-primary/30 hover:bg-accent hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/40 motion-reduce:transition-none"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="size-4 shrink-0"
            >
              {ICONS[link.platform]}
            </svg>
            {link.label}
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </li>
      ))}
    </ul>
  )
}
