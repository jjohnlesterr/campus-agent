import { ArrowUpRight } from "lucide-react"
import Link from "next/link"

import {
  PUBLIC_NAME,
  PUBLIC_NAV_LINKS,
  UNIVERSITY_FACEBOOK_URL,
  UNIVERSITY_URL,
  WupAgentLogo,
} from "@/components/landing/brand"
import { FooterWaves } from "@/components/landing/footer-waves"

const UNIVERSITY_LINKS = [
  { href: UNIVERSITY_URL, label: "Official WU-P Website" },
  { href: UNIVERSITY_FACEBOOK_URL, label: "Official Facebook Page" },
]

// Pale green on the forest-green footer (about 7.5:1 contrast).
const linkClass =
  "rounded-sm text-[#c5d8cb] transition-colors duration-200 outline-none hover:text-white focus-visible:text-white focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:ring-offset-2 focus-visible:ring-offset-[#03452b] motion-reduce:transition-none"

// Footer for the public pages (landing page and public guides). Privacy Policy and
// Terms of Use links belong here once those pages exist.
export function LandingFooter() {
  return (
    <footer className="relative isolate overflow-hidden bg-[#03452b] text-white">
      <FooterWaves />
      <div className="relative mx-auto max-w-7xl px-4 pt-16 pb-8 sm:px-6 sm:pt-20 lg:px-8">
        <div className="grid gap-12 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)] md:gap-10">
          <div className="max-w-xs">
            <WupAgentLogo tone="light" />
            <p className="mt-5 text-sm leading-relaxed text-[#c5d8cb]">
              Your AI-powered companion for exploring Wesleyan University–Philippines.
            </p>
          </div>

          <nav aria-labelledby="footer-explore">
            <h2 id="footer-explore" className="text-sm font-semibold">
              Explore
            </h2>
            <ul className="mt-5 flex flex-col gap-3 text-sm">
              {PUBLIC_NAV_LINKS.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className={linkClass}>
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div>
            <h2 className="text-sm font-semibold">University</h2>
            <ul className="mt-5 flex flex-col gap-3 text-sm">
              {UNIVERSITY_LINKS.map((l) => (
                <li key={l.href}>
                  <a href={l.href} target="_blank" rel="noopener noreferrer" className={`${linkClass} inline-flex items-center gap-1`}>
                    {l.label}
                    <ArrowUpRight className="size-3.5 shrink-0 opacity-70" aria-hidden="true" />
                    <span className="sr-only">(opens in a new tab)</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Decorative oversized wordmark; sized to the viewport so it never overflows. Its
            translucent fill fades toward the bottom, into the waves. */}
        <p
          aria-hidden="true"
          className="mt-16 text-center text-[clamp(4rem,18vw,16rem)] leading-[0.8] font-bold tracking-[-0.06em] whitespace-nowrap text-transparent bg-linear-to-b from-white/[0.11] to-white/[0.01] bg-clip-text select-none sm:mt-20"
        >
          {PUBLIC_NAME}
        </p>

        <div className="mt-10 border-t border-white/10 pt-6 text-xs text-[#c5d8cb]">
          <p>
            © {new Date().getFullYear()} {PUBLIC_NAME}. All rights reserved.
          </p>
        </div>
      </div>
    </footer>
  )
}
