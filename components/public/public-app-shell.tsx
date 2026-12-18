"use client"

import { Menu as MenuPrimitive } from "@base-ui/react/menu"
import { Tooltip } from "@base-ui/react/tooltip"
import { BookOpen, Building2, CalendarDays, History, Info, Map as MapIcon, Menu, PanelLeftClose, PanelLeftOpen, SquarePen } from "lucide-react"
import Image from "next/image"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useState } from "react"

import { PUBLIC_NAME } from "@/components/landing/brand"
import { usePublicChat } from "@/components/public/public-chat-provider"
import { NewConversationLink, PublicConversationActions } from "@/components/public/public-conversation-actions"
import { Logo, LogoMark } from "@/components/shared/logo"
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { SAVED_LOCALLY_NOTE } from "@/lib/public-chat-store"
import { SIDEBAR_COOKIE } from "@/lib/sidebar"
import { cn } from "cn"

// Public pages beside the assistant. None of them needs an account.
export const PUBLIC_NAV = [
  { href: "/guides", label: "School Guides", icon: BookOpen },
  { href: "/departments", label: "Departments", icon: Building2 },
  { href: "/campus-map", label: "Campus Map", icon: MapIcon },
  { href: "/academic-calendar", label: "Academic Calendar", icon: CalendarDays },
  { href: "/about", label: "About", icon: Info },
]

const UNIVERSITY = "Wesleyan University–Philippines"
const sectionLabel = "mb-1.5 px-3 text-xs font-medium text-muted-foreground"

const focusRing = "outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
const railButton = cn(
  "inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground",
  focusRing,
)
const menuPopup = "min-w-48 rounded-lg bg-popover p-1 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none"
const menuItem = "flex h-9 cursor-default items-center gap-2.5 rounded-md px-2.5 outline-none select-none data-highlighted:bg-muted"
// New conversation: outlined in university green, filled green with white text and icon on hover.
const newConversationButton = cn(
  "border border-[var(--brand-green)] bg-transparent text-[var(--brand-green)] transition-colors duration-150 ease-out motion-reduce:transition-none",
  "hover:bg-[var(--brand-green)] hover:text-white",
  "outline-none focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--public-sidebar)]",
)

/**
 * The public application frame: the assistant's sidebar (New conversation, campus
 * information, this browser's saved conversation) around every public page. Visitors need no
 * account, so there is no profile, sign-in, sign-up or administrator link here, even for a
 * signed-in administrator: staff open /admin directly. /admin is protected on the server
 * whatever this sidebar shows.
 */
export function PublicAppShell({ initialCollapsed = false, children }: { initialCollapsed?: boolean; children: React.ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(initialCollapsed)

  function toggle() {
    const next = !collapsed
    setCollapsed(next)
    document.cookie = `${SIDEBAR_COOKIE}=${next ? "collapsed" : "expanded"}; path=/; max-age=31536000; samesite=lax`
  }

  return (
    <Tooltip.Provider delay={300}>
      <div className="public-app flex min-h-dvh flex-1">
        {/* Desktop sidebar: full width or a compact icon rail. */}
        <aside
          className={cn(
            "sticky top-0 hidden h-dvh shrink-0 flex-col overflow-hidden border-r bg-[var(--public-sidebar)] text-foreground transition-[width] duration-200 ease-out motion-reduce:transition-none lg:flex",
            collapsed ? "w-[4.25rem]" : "w-[17rem]",
          )}
        >
          <SidebarContent collapsed={collapsed} onToggle={toggle} />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          {/* Mobile and tablet top bar with a drawer for the full sidebar */}
          <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b bg-background px-2 lg:hidden">
            <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
              <SheetTrigger aria-label="Open menu" className={cn("inline-flex size-10 items-center justify-center rounded-lg hover:bg-muted", focusRing)}>
                <Menu className="size-5" aria-hidden="true" />
              </SheetTrigger>
              <SheetContent side="left" className="w-[17rem] max-w-[calc(100vw-2rem)] gap-0 bg-[var(--public-sidebar)] p-0">
                <SheetTitle className="sr-only">Navigation</SheetTitle>
                <SidebarContent collapsed={false} onNavigate={() => setMenuOpen(false)} />
              </SheetContent>
            </Sheet>
            <Link href="/" aria-label={`${PUBLIC_NAME} home`} className={cn("rounded-md", focusRing)}>
              <Logo priority className="h-11 w-auto" />
            </Link>
            <NewConversationLink aria-label="New conversation" className={cn("inline-flex size-10 items-center justify-center rounded-lg", newConversationButton, "focus-visible:ring-offset-background")}>
              <SquarePen className="size-5" aria-hidden="true" />
            </NewConversationLink>
          </header>

          <main className="flex min-w-0 flex-1 flex-col bg-background">{children}</main>
        </div>
      </div>
    </Tooltip.Provider>
  )
}

/** Icon-rail tooltip: shown to the right of the control, on hover and keyboard focus. */
function RailTip({ label, children }: { label: string; children: React.ReactElement }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger render={children} />
      <Tooltip.Portal>
        <Tooltip.Positioner side="right" sideOffset={10} className="z-50">
          <Tooltip.Popup className="rounded-md bg-foreground px-2 py-1 text-xs font-medium text-background shadow-sm">{label}</Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}

function SidebarContent({ collapsed, onToggle, onNavigate }: { collapsed: boolean; onToggle?: () => void; onNavigate?: () => void }) {
  const pathname = usePathname()
  const { conversations, activeId, open } = usePublicChat()
  const onChat = pathname === "/"
  const newActive = onChat && !conversations.some((c) => c.id === activeId)

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Header: logo and the collapse / expand control */}
      <div className={cn("flex shrink-0", collapsed ? "flex-col items-center gap-1 px-2 pt-3" : "h-16 items-center justify-between gap-2 pr-3 pl-5")}>
        <Link href="/" onClick={onNavigate} aria-label={`${PUBLIC_NAME} home`} className={cn("rounded-md", focusRing)}>
          {collapsed ? <LogoMark size={34} priority className="my-1" /> : <Logo priority className="h-12 w-auto" />}
        </Link>
        {onToggle &&
          (collapsed ? (
            <RailTip label="Expand sidebar">
              <button type="button" onClick={onToggle} aria-label="Expand sidebar" aria-expanded={false} className={railButton}>
                <PanelLeftOpen className="size-[18px]" aria-hidden="true" />
              </button>
            </RailTip>
          ) : (
            <button type="button" onClick={onToggle} aria-label="Collapse sidebar" title="Collapse sidebar" aria-expanded className={cn(railButton, "size-9")}>
              <PanelLeftClose className="size-[18px]" aria-hidden="true" />
            </button>
          ))}
      </div>

      {/* New conversation: the main action, outlined in green and filled on hover. */}
      <div className={cn(collapsed ? "mt-2 flex justify-center px-2" : "px-3 pt-2")}>
        {collapsed ? (
          <RailTip label="New conversation">
            <NewConversationLink
              aria-label="New conversation"
              aria-current={newActive ? "page" : undefined}
              className={cn("inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-lg", newConversationButton)}
            >
              <SquarePen className="size-[18px]" aria-hidden="true" />
            </NewConversationLink>
          </RailTip>
        ) : (
          <NewConversationLink
            onStarted={onNavigate}
            aria-current={newActive ? "page" : undefined}
            className={cn("flex h-10 items-center gap-2.5 rounded-lg px-3.5 text-sm font-medium", newConversationButton)}
          >
            <SquarePen className="size-4" aria-hidden="true" />
            New conversation
          </NewConversationLink>
        )}
      </div>

      <nav aria-label="Campus information" className={cn("mt-6", collapsed ? "px-2" : "px-3")}>
        {!collapsed && <h2 className={sectionLabel}>Campus information</h2>}
        <ul className={cn("flex flex-col gap-px", collapsed && "items-center gap-0.5")}>
          {PUBLIC_NAV.map(({ href, label, icon: Icon }) => {
            const active = pathname === href || pathname.startsWith(`${href}/`)
            const activeClass = active ? "bg-accent font-medium text-accent-foreground" : "text-foreground/75 hover:bg-foreground/[0.05] hover:text-foreground"
            return (
              <li key={href}>
                {collapsed ? (
                  <RailTip label={label}>
                    <Link href={href} aria-label={label} aria-current={active ? "page" : undefined} className={cn(railButton, activeClass, active && "hover:bg-accent hover:text-accent-foreground")}>
                      <Icon className="size-[18px]" aria-hidden="true" />
                    </Link>
                  </RailTip>
                ) : (
                  <Link
                    href={href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn("flex h-9 items-center gap-3 rounded-lg px-3 text-sm transition-colors", focusRing, activeClass)}
                  >
                    <Icon className={cn("size-[18px] shrink-0", active ? "text-[var(--brand-green)]" : "text-muted-foreground")} aria-hidden="true" />
                    {label}
                  </Link>
                )}
              </li>
            )
          })}
        </ul>
      </nav>

      {collapsed ? (
        <div className="mt-4 flex flex-1 justify-center px-2">
          <HistoryMenu />
        </div>
      ) : (
        <section aria-labelledby="recent-heading" className="mt-6 min-h-0 flex-1 overflow-y-auto px-3 pb-3">
          <h2 id="recent-heading" className={sectionLabel}>
            Recent conversation
          </h2>
          {conversations.length > 0 ? (
            <ul className="flex flex-col gap-px">
              {conversations.map((c) => {
                const active = onChat && c.id === activeId
                return (
                  <li key={c.id} className="group relative">
                    <Link
                      href="/"
                      onClick={() => {
                        open(c.id)
                        onNavigate?.()
                      }}
                      aria-current={active ? "page" : undefined}
                      title={c.title}
                      className={cn(
                        // pr-9 always reserves the action button's space, so titles never shift.
                        "flex h-9 items-center rounded-lg pr-9 pl-3 text-sm transition-colors",
                        focusRing,
                        active ? "bg-accent font-medium text-accent-foreground" : "text-foreground/75 group-hover:bg-foreground/[0.05] group-hover:text-foreground",
                      )}
                    >
                      <span className="truncate">{c.title}</span>
                    </Link>
                    <PublicConversationActions conversation={c} active={active} />
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="px-3 text-sm text-muted-foreground">No saved conversation yet.</p>
          )}
        </section>
      )}

      {/* In place of an account menu: whose assistant this is. */}
      <div className={cn("flex shrink-0 items-center gap-3 border-t", collapsed ? "justify-center px-2 py-3" : "px-4 py-3.5")}>
        {collapsed ? (
          <RailTip label={UNIVERSITY}>
            <span tabIndex={0} className="flex shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <UniversitySeal alt={UNIVERSITY} />
            </span>
          </RailTip>
        ) : (
          <UniversitySeal alt="" />
        )}
        {!collapsed && (
          <span className="flex min-w-0 flex-col leading-tight">
            <span className="text-[0.8125rem] leading-snug font-medium text-foreground">{UNIVERSITY}</span>
            <span className="truncate text-xs text-muted-foreground">Cabanatuan City, Nueva Ecija</span>
          </span>
        )}
      </div>
    </div>
  )
}

/** The official university seal, shown as supplied: no frame, no cropping. */
function UniversitySeal({ alt }: { alt: string }) {
  return <Image src="/assets/wup-logo.jpg" alt={alt} width={40} height={40} className="size-10 shrink-0 object-contain" />
}

/** Collapsed rail: one History button opening the saved conversation in a menu. */
function HistoryMenu() {
  const router = useRouter()
  const pathname = usePathname()
  const { conversations, activeId, open } = usePublicChat()
  return (
    <MenuPrimitive.Root>
      <RailTip label="Recent conversation">
        <MenuPrimitive.Trigger aria-label="Recent conversation" className={cn(railButton, "data-popup-open:bg-muted data-popup-open:text-foreground")}>
          <History className="size-[18px]" aria-hidden="true" />
        </MenuPrimitive.Trigger>
      </RailTip>
      <MenuPrimitive.Portal>
        <MenuPrimitive.Positioner side="right" align="start" sideOffset={10} collisionPadding={8} className="z-50">
          <MenuPrimitive.Popup className={cn(menuPopup, "max-h-[min(28rem,var(--available-height))] w-72 overflow-y-auto")}>
            <p className="px-2.5 pt-1.5 pb-1 text-[0.6875rem] font-semibold tracking-wider text-muted-foreground uppercase">Recent conversation</p>
            {conversations.length === 0 ? (
              <p className="px-2.5 py-2 text-muted-foreground">No saved conversation yet.</p>
            ) : (
              conversations.map((c) => (
                <MenuPrimitive.Item
                  key={c.id}
                  onClick={() => {
                    open(c.id)
                    if (pathname !== "/") router.push("/")
                  }}
                  className={cn(menuItem, pathname === "/" && c.id === activeId && "font-medium text-accent-foreground")}
                >
                  <span className="truncate">{c.title}</span>
                </MenuPrimitive.Item>
              ))
            )}
            <p className="border-t px-2.5 pt-2 pb-1.5 text-xs text-muted-foreground">{SAVED_LOCALLY_NOTE}</p>
          </MenuPrimitive.Popup>
        </MenuPrimitive.Positioner>
      </MenuPrimitive.Portal>
    </MenuPrimitive.Root>
  )
}
