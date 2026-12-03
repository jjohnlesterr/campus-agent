"use client"

import { cn } from "cn"
import { Menu } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useState } from "react"

import { PUBLIC_NAME, PUBLIC_NAV_LINKS, WupAgentLogo } from "@/components/landing/brand"
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { pressMotion } from "@/lib/motion"

const pill = cn(
  "inline-flex h-10 shrink-0 items-center justify-center rounded-full px-5 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/40",
  pressMotion,
)
const lightPill = cn(pill, "border border-[var(--border)] bg-white text-foreground hover:border-primary/30 hover:bg-accent/60")
const darkPill = cn(pill, "bg-primary text-primary-foreground hover:bg-primary/90")

/** A page link is current on its own page and the pages below it (a department under Departments). */
function isCurrent(pathname: string | null, href: string) {
  if (!pathname) return false
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`)
}

/**
 * Public header for the landing page and public guides. Links lead to separate public
 * pages, not landing-page sections. There is no admin sign-in option here.
 * account: the signed-in user's home ("/app" or "/admin"), or null for a guest.
 */
export function LandingNav({ account }: { account: { homeHref: string } | null }) {
  const [open, setOpen] = useState(false)
  const pathname = usePathname()
  const actions = account
    ? [{ href: account.homeHref, label: `Open ${PUBLIC_NAME}` }]
    : [
        { href: "/login", label: "Log in" },
        { href: "/signup", label: "Sign up" },
      ]

  return (
    <header className="relative z-30">
      {/* Three columns on desktop so the page links sit at the true center. */}
      <div className="mx-auto flex h-18 max-w-7xl items-center justify-between gap-4 px-4 sm:h-20 sm:px-6 lg:grid lg:grid-cols-[1fr_auto_1fr] lg:px-8">
        <Link
          href="/"
          aria-label={`${PUBLIC_NAME} home`}
          className="shrink-0 justify-self-start rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/40"
        >
          <WupAgentLogo preload />
        </Link>

        <nav aria-label="Main" className="hidden items-center gap-1 lg:flex">
          {PUBLIC_NAV_LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={isCurrent(pathname, l.href) ? "page" : undefined}
              className="rounded-full px-4 py-2 text-sm font-medium text-muted-foreground transition-colors duration-150 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/40 aria-[current=page]:text-foreground motion-reduce:transition-none"
            >
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2 justify-self-end">
          {account ? (
            // Short label on phones so the header fits at 360px.
            <Link href={account.homeHref} className={darkPill}>
              <span className="sm:hidden">Open app</span>
              <span className="hidden sm:inline">{`Open ${PUBLIC_NAME}`}</span>
            </Link>
          ) : (
            <>
              <Link href="/login" className={cn(lightPill, "hidden sm:inline-flex")}>
                Log in
              </Link>
              <Link href="/signup" className={darkPill}>
                Sign up
              </Link>
            </>
          )}
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger
              aria-label="Open menu"
              className="inline-flex size-10 cursor-pointer items-center justify-center rounded-full text-foreground transition-colors duration-150 outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/40 lg:hidden"
            >
              <Menu className="size-5" aria-hidden="true" />
            </SheetTrigger>
            <SheetContent side="right" className="w-72 max-w-[calc(100vw-2rem)] gap-0 bg-[var(--canvas)] p-0">
              <SheetTitle className="border-b px-5 py-4">
                <WupAgentLogo />
                <span className="sr-only">Menu</span>
              </SheetTitle>
              <nav aria-label="Main" className="flex flex-col p-3">
                {[...PUBLIC_NAV_LINKS, ...actions].map((l) => (
                  <Link
                    key={l.href}
                    href={l.href}
                    aria-current={isCurrent(pathname, l.href) ? "page" : undefined}
                    onClick={() => setOpen(false)}
                    className="rounded-lg px-3 py-2.5 text-sm font-medium transition-colors duration-150 outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/40 aria-[current=page]:bg-accent aria-[current=page]:text-primary"
                  >
                    {l.label}
                  </Link>
                ))}
              </nav>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  )
}
