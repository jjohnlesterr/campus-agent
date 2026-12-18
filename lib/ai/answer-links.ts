// Where an answer's follow-up links lead. The pipeline writes signed-in app paths
// ("/app/map#building-12", "/app/departments"); public visitors get the matching public page,
// and links to pages that need an account (announcements list, profile, sign up) are left out.
// Pure module, shared by the answer view and tests.

export type AnswerVariant = "student" | "public"

// Signed-in page → public page with the same content.
const PUBLIC_EQUIVALENTS: [prefix: string, publicPrefix: string][] = [
  ["/app/map", "/campus-map"],
  ["/app/departments", "/departments"],
  ["/app/academic-calendar", "/academic-calendar"],
  ["/app/guides", "/guides"],
]

/** The href to show for `href` in this variant, or null when the link should be hidden. */
export function answerHref(href: string, variant: AnswerVariant = "student"): string | null {
  if (href.startsWith("/academic-year/")) return href // public page for both
  if (variant === "student") return href.startsWith("/app/") ? href : null
  for (const [prefix, publicPrefix] of PUBLIC_EQUIVALENTS) {
    if (href === prefix || href.startsWith(`${prefix}/`) || href.startsWith(`${prefix}#`)) {
      return publicPrefix + href.slice(prefix.length)
    }
  }
  return null
}
