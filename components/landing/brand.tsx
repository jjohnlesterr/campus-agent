import Image from "next/image"
import { cn } from "cn"

import { PRODUCT_NAME } from "@/lib/product"

export const PUBLIC_NAME = PRODUCT_NAME

// Both as linked from the university's own contact page (wesleyan.edu.ph/contact-us).
export const UNIVERSITY_URL = "https://www.wesleyan.edu.ph"
export const UNIVERSITY_FACEBOOK_URL = "https://www.facebook.com/WesleyanOfficial"

// Public pages in the header and footer.
export const PUBLIC_NAV_LINKS = [
  { href: "/", label: "Home" },
  { href: "/about", label: "About" },
  { href: "/departments", label: "Departments" },
  { href: "/campus-map", label: "Campus Map" },
  { href: "/academic-calendar", label: "Academic Calendar" },
]

// public/assets/wupagent-mark.png: the dot-matrix rider from wupagent-logo.jpg, cropped
// tight on a transparent background (416×286).
const MARK_WIDTH = 416
const MARK_HEIGHT = 286

/**
 * The rider mark beside the WupAgent wordmark. Decorative: the wordmark carries the name.
 * tone "light" turns the black dots and the wordmark white, for dark backgrounds.
 */
export function WupAgentLogo({ className, preload = false, tone = "dark" }: { className?: string; preload?: boolean; tone?: "dark" | "light" }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <Image
        src="/assets/wupagent-mark.png"
        width={MARK_WIDTH}
        height={MARK_HEIGHT}
        alt=""
        aria-hidden="true"
        sizes="48px"
        preload={preload}
        className={cn("h-7 w-auto shrink-0", tone === "light" && "brightness-0 invert")}
      />
      <span className={cn("text-lg font-semibold tracking-[-0.03em]", tone === "light" ? "text-white" : "text-foreground")}>{PUBLIC_NAME}</span>
    </span>
  )
}
