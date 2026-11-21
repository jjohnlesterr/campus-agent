"use client"

import { cn } from "cn"
import { ArrowRight, Menu } from "lucide-react"
import Image from "next/image"
import Link from "next/link"
import { useEffect, useRef, useState, type MouseEvent } from "react"

import { Logo as LandingLogo } from "@/components/shared/logo"
import { buttonVariants } from "@/components/ui/button"
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { pressMotion } from "@/lib/motion"

import styles from "./landing-nav.module.css"

// Section links on the landing page (smooth-scrolled, see globals.css). "/#…" so they
// also lead back to the landing page from other public pages. School Guides live in
// the signed-in app. There is no admin sign-in option here.
const LINKS = [
  { href: "/#how-it-works", label: "How It Works" },
  { href: "/#sources", label: "Sources" },
  { href: "/#about", label: "About" },
]

const SECTION_IDS = LINKS.map((l) => l.href.slice(2))

const GUEST_LINKS = [
  { href: "/login", label: "Sign in" },
  { href: "/signup", label: "Create account" },
]

function SharkBrand({ preload = false }: { preload?: boolean }) {
  return (
    <Image
      src="/assets/logo2.png"
      width={2172}
      height={724}
      alt="CECT Agent"
      sizes="(min-width: 1024px) 210px, (min-width: 640px) 180px, (min-width: 360px) 150px, 132px"
      preload={preload}
      className={styles.logo}
    />
  )
}

/**
 * The landing-page section the reader is on, or null (hero, or another page).
 * An activation line sits just below the sticky header; the current section is the last
 * one whose top has scrolled past it, so a sliver of the previous section still on screen
 * doesn't keep it active. At the bottom of the page the last section wins, since a short
 * final section may never scroll its top up to the line.
 */
function useCurrentSection(headerRef: React.RefObject<HTMLElement | null>) {
  const [current, setCurrent] = useState<string | null>(null)
  useEffect(() => {
    const sections = SECTION_IDS.map((id) => document.getElementById(id)).filter((el) => el !== null)
    if (sections.length === 0) return
    let frame = 0
    const update = () => {
      frame = 0
      // Keep the activation line below the header and the section scroll offset.
      const line = (headerRef.current?.getBoundingClientRect().bottom ?? 64) + 24
      const atBottom = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2
      const active = atBottom
        ? sections[sections.length - 1]
        : sections.findLast((section) => section.getBoundingClientRect().top <= line)
      setCurrent(active?.id ?? null)
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    update()
    window.addEventListener("scroll", schedule, { passive: true })
    window.addEventListener("resize", schedule)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("scroll", schedule)
      window.removeEventListener("resize", schedule)
    }
  }, [headerRef])
  return current
}

/**
 * account: the signed-in user's home ("/app" or "/admin"), or null for a guest.
 * Guests see Sign in + Create account; signed-in users see Open Campus Agent.
 */
export function LandingNav({ account, floating = false }: { account: { homeHref: string } | null; floating?: boolean }) {
  const [open, setOpen] = useState(false)
  // Section the mobile menu should scroll to once it has closed (its scroll lock is released).
  const pendingSection = useRef<string | null>(null)
  const headerRef = useRef<HTMLElement>(null)
  const currentSection = useCurrentSection(headerRef)
  const sectionLinks = floating ? [{ href: "/", label: "Home" }, ...LINKS] : LINKS
  const menuLinks = account ? [{ href: account.homeHref, label: "Open CECT Agent" }] : GUEST_LINKS.map((link) => (
    floating && link.href === "/signup" ? { ...link, label: "Sign up" } : link
  ))

  function goHome(event: MouseEvent<HTMLAnchorElement>) {
    if (location.pathname !== "/") return
    event.preventDefault()
    if (location.hash) history.pushState(null, "", "/")
    window.scrollTo({ top: 0 })
  }

  const desktopLinks = (
    <nav aria-label="Main" className={cn("hidden items-center", floating ? "gap-1 lg:flex" : "gap-1 md:mr-3 md:flex")}>
      {sectionLinks.map((link) => (
        <a
          key={link.href}
          href={link.href}
          onClick={link.href === "/" ? goHome : undefined}
          aria-current={link.href === "/" ? (currentSection === null ? "page" : undefined) : (currentSection === link.href.slice(2) ? "true" : undefined)}
          className={cn(
            "relative cursor-pointer px-3 py-2 text-sm transition-colors duration-150 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 motion-reduce:transition-none",
            floating ? styles.sectionLink : "rounded-md text-muted-foreground hover:text-foreground aria-[current=true]:text-foreground after:absolute after:inset-x-3 after:bottom-1 after:h-px after:origin-left after:scale-x-0 after:bg-current after:transition-transform after:duration-200 after:ease-out hover:after:scale-x-100 aria-[current=true]:after:scale-x-100 motion-reduce:after:transition-none",
          )}
        >
          {link.label}
        </a>
      ))}
    </nav>
  )

  return (
    <header ref={headerRef} className={cn(
      "sticky z-30",
      floating ? styles.floating : "top-0 border-b bg-background",
    )}>
      <div className={cn(
        "mx-auto flex items-center justify-between",
        floating
          ? "h-16 gap-2 sm:h-18 sm:gap-4"
          : "h-16 max-w-6xl gap-3 px-4 sm:gap-4 sm:px-6",
      )}>
        <div className={floating ? styles.leftGroup : "contents"}>
          <Link
            href="/"
            aria-label="CECT Agent home"
            onClick={goHome}
            className="shrink-0 cursor-pointer rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
            {floating ? (
              <SharkBrand preload />
            ) : (
              <LandingLogo sizes="(min-width: 360px) 144px, 120px" className="h-10 w-auto min-[360px]:h-12" priority />
            )}
          </Link>
          {floating && desktopLinks}
        </div>

        <div className={cn("flex shrink-0 items-center gap-1 sm:gap-2", floating && "ml-auto")}>
          {!floating && desktopLinks}
          {account ? (
            // Short label on phones so the header never overflows at 360px.
            <Link href={account.homeHref} className={cn(buttonVariants({ size: "lg" }), floating && styles.primary, floating ? "h-10 gap-2 rounded-xl px-2.5 text-xs font-semibold transition-colors duration-200 hover:bg-primary/90 min-[360px]:text-sm sm:h-11 sm:px-4 motion-reduce:transition-none" : "px-3 sm:px-4")}>
              <span className="sm:hidden">Open app</span>
              <span className="hidden sm:inline">Open CECT Agent</span>
              {floating && <ArrowRight className="size-4" aria-hidden="true" />}
            </Link>
          ) : (
            <>
              <Link
                href="/login"
                className={cn(
                  buttonVariants({ variant: "outline", size: "lg" }),
                  // The theme border token is too faint on the white header; use a visible blue-gray edge.
                  "hidden border-primary/30 bg-white px-4 text-foreground hover:border-primary/45 hover:bg-accent hover:text-foreground sm:inline-flex",
                  floating && "h-11 rounded-xl",
                  floating && styles.signIn,
                  pressMotion,
                )}
              >
                Sign in
              </Link>
              <Link href="/signup" className={cn(buttonVariants({ size: "lg" }), floating && styles.primary, floating ? "h-10 rounded-xl px-2.5 text-xs font-semibold hover:bg-primary/90 min-[360px]:text-sm sm:h-11 sm:px-4" : "px-3 sm:px-4", pressMotion)}>
                {floating ? "Sign up" : "Create account"}
              </Link>
            </>
          )}
          <Sheet
            open={open}
            onOpenChange={setOpen}
            onOpenChangeComplete={(isOpen) => {
              const id = pendingSection.current
              pendingSection.current = null
              if (isOpen || !id) return
              if (id === "home") {
                history.pushState(null, "", "/")
                window.scrollTo({ top: 0 })
                return
              }
              history.pushState(null, "", `#${id}`)
              document.getElementById(id)?.scrollIntoView()
            }}
          >
            <SheetTrigger aria-label="Open menu" className={cn("inline-flex size-9 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors duration-150 outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50", floating ? "lg:hidden" : "md:hidden")}>
              <Menu className="size-5" aria-hidden="true" />
            </SheetTrigger>
            <SheetContent side="right" className="w-72 max-w-[calc(100vw-2rem)] gap-0 p-0">
              <SheetTitle className="border-b px-5 py-4">
                {floating ? (
                  <SharkBrand />
                ) : (
                  <LandingLogo sizes="144px" className="h-12 w-auto" />
                )}
                <span className="sr-only">Menu</span>
              </SheetTitle>
              <nav aria-label="Main" className="flex flex-col p-3">
                {[...sectionLinks, ...menuLinks].map((l) => (
                  <a
                    key={l.href}
                    href={l.href}
                    aria-current={l.href === "/" ? (currentSection === null ? "page" : undefined) : (currentSection === l.href.slice(2) ? "true" : undefined)}
                    onClick={(event) => {
                      // Same-page section: wait for the menu to close, then scroll there.
                      if (l.href === "/" && location.pathname === "/") {
                        event.preventDefault()
                        pendingSection.current = "home"
                      } else if (l.href.startsWith("/#") && location.pathname === "/") {
                        event.preventDefault()
                        pendingSection.current = l.href.slice(2)
                      }
                      setOpen(false)
                    }}
                    className="rounded-md px-3 py-2.5 text-sm font-medium transition-colors duration-150 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 aria-[current=true]:bg-muted aria-[current=true]:text-primary aria-[current=page]:bg-accent aria-[current=page]:text-primary"
                  >
                    {l.label}
                  </a>
                ))}
              </nav>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  )
}
