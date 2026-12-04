"use client"

import { Menu as MenuPrimitive } from "@base-ui/react/menu"
import { Tooltip } from "@base-ui/react/tooltip"
import {
  BookOpen,
  Building2,
  CalendarDays,
  EllipsisVertical,
  History,
  LogOut,
  Map as MapIcon,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  SquarePen,
  UserRound,
} from "lucide-react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useState } from "react"

import { SignOutDialog } from "@/components/auth/sign-out-dialog"
import { Logo, LogoMark } from "@/components/shared/logo"
import { ConversationActions } from "@/components/student/conversation-actions"
import { UserAvatar } from "@/components/student/user-avatar"
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { SIDEBAR_COOKIE } from "@/lib/sidebar"
import { cn } from "cn"

// Campus information, read-only views of what admins publish. Offices is not listed:
// location questions are answered from the campus map, and /app/offices remains available.
const NAV = [
  { href: "/app/guides", label: "School Guides", icon: BookOpen },
  { href: "/app/departments", label: "Departments", icon: Building2 },
  { href: "/app/map", label: "Campus Map", icon: MapIcon },
  { href: "/app/academic-calendar", label: "Academic Calendar", icon: CalendarDays },
]

/** Display name (or email), and the email (or "Account") as the second line. */
type ShellUser = { name: string; detail: string; avatarUrl?: string | null }
type ShellConversation = { id: string; title: string; pinned?: boolean }
type Conversation = { id: string; title: string; pinned: boolean }

const focusRing = "outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
const railButton = cn(
  "inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
  focusRing,
)
const menuPopup = "min-w-48 rounded-lg bg-popover p-1 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none"
const menuItem = "flex h-9 cursor-default items-center gap-2.5 rounded-md px-2.5 outline-none select-none data-highlighted:bg-muted"

export function StudentShell({
  assistantName,
  user,
  recentConversations,
  initialCollapsed = false,
  children,
}: {
  assistantName: string
  user: ShellUser
  recentConversations: ShellConversation[]
  initialCollapsed?: boolean
  children: React.ReactNode
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(initialCollapsed)
  // Applied right away, before the revalidated list arrives.
  const [deletedIds, setDeletedIds] = useState<string[]>([])
  const [renamed, setRenamed] = useState<Record<string, string>>({})
  const [pins, setPins] = useState<Record<string, boolean>>({})
  const [listError, setListError] = useState<string | null>(null)

  const recent: Conversation[] = recentConversations
    .filter((c) => !deletedIds.includes(c.id))
    .map((c) => ({ id: c.id, title: renamed[c.id] ?? c.title, pinned: pins[c.id] ?? !!c.pinned }))
    // Pinned first; otherwise the server's order (most recent first). Array.sort is stable.
    .sort((a, b) => Number(b.pinned) - Number(a.pinned))

  const handlers: ListHandlers = {
    onDeleted: (id) => setDeletedIds((ids) => [...ids, id]),
    onRenamed: (id, title) => setRenamed((titles) => ({ ...titles, [id]: title })),
    onPinned: (id, pinned) => {
      setListError(null)
      setPins((current) => ({ ...current, [id]: pinned }))
    },
    onError: setListError,
  }

  function toggle() {
    const next = !collapsed
    setCollapsed(next)
    document.cookie = `${SIDEBAR_COOKIE}=${next ? "collapsed" : "expanded"}; path=/; max-age=31536000; samesite=lax`
  }

  return (
    <Tooltip.Provider delay={300}>
      <div className="student-shell flex min-h-dvh flex-1">
        {/* Desktop sidebar: full width or a compact icon rail. */}
        <aside
          className={cn(
            "sticky top-0 hidden h-dvh shrink-0 flex-col overflow-hidden border-r bg-background text-foreground transition-[width] duration-200 ease-out motion-reduce:transition-none lg:flex",
            collapsed ? "w-[4.25rem]" : "w-64",
          )}
        >
          <SidebarContent
            assistantName={assistantName}
            user={user}
            recent={recent}
            handlers={handlers}
            listError={listError}
            collapsed={collapsed}
            onToggle={toggle}
          />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          {/* Mobile top bar with a drawer for the full sidebar */}
          <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b bg-background px-2 lg:hidden">
            <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
              <SheetTrigger aria-label="Open menu" className={cn("inline-flex size-10 items-center justify-center rounded-lg hover:bg-muted", focusRing)}>
                <Menu className="size-5" aria-hidden="true" />
              </SheetTrigger>
              <SheetContent side="left" className="w-[18rem] max-w-[calc(100vw-2rem)] gap-0 bg-background p-0">
                <SheetTitle className="sr-only">Navigation</SheetTitle>
                <SidebarContent
                  assistantName={assistantName}
                  user={user}
                  recent={recent}
                  handlers={handlers}
                  listError={listError}
                  collapsed={false}
                  onNavigate={() => setMenuOpen(false)}
                />
              </SheetContent>
            </Sheet>
            <Link href="/app" aria-label={`${assistantName} home`} className={cn("rounded-md", focusRing)}>
              <Logo priority className="h-11 w-auto" />
            </Link>
            <Link href="/app" aria-label="New conversation" className={cn("inline-flex size-10 items-center justify-center rounded-lg hover:bg-muted", focusRing)}>
              <SquarePen className="size-5" aria-hidden="true" />
            </Link>
          </header>

          <main className="flex flex-1 flex-col bg-[var(--canvas)]">{children}</main>
        </div>
      </div>
    </Tooltip.Provider>
  )
}

type ListHandlers = {
  onDeleted: (id: string) => void
  onRenamed: (id: string, title: string) => void
  onPinned: (id: string, pinned: boolean) => void
  onError: (message: string) => void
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

function SidebarContent({
  assistantName,
  user,
  recent,
  handlers,
  listError,
  collapsed,
  onToggle,
  onNavigate,
}: {
  assistantName: string
  user: ShellUser
  recent: Conversation[]
  handlers: ListHandlers
  listError: string | null
  collapsed: boolean
  onToggle?: () => void
  onNavigate?: () => void
}) {
  const pathname = usePathname()

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Header: logo and the collapse / expand control */}
      <div className={cn("flex shrink-0", collapsed ? "flex-col items-center gap-1 px-2 pt-3" : "h-16 items-center justify-between gap-2 pr-3 pl-5")}>
        <Link href="/app" onClick={onNavigate} aria-label={`${assistantName} home`} className={cn("rounded-md", focusRing)}>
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

      {/* New conversation: an action, so outlined rather than filled. */}
      <div className={cn(collapsed ? "mt-2 flex justify-center px-2" : "px-3 pt-1")}>
        {collapsed ? (
          <RailTip label="New conversation">
            <Link href="/app" aria-label="New conversation" aria-current={pathname === "/app" ? "page" : undefined} className={cn(railButton, "border bg-background text-primary hover:text-primary")}>
              <SquarePen className="size-[18px]" aria-hidden="true" />
            </Link>
          </RailTip>
        ) : (
          <Link
            href="/app"
            onClick={onNavigate}
            aria-current={pathname === "/app" ? "page" : undefined}
            className={cn(
              "flex h-9 items-center gap-2 rounded-md border bg-background px-3 text-sm font-semibold text-foreground shadow-xs transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-primary",
              focusRing,
              pathname === "/app" ? "border-primary/40" : "border-border",
            )}
          >
            <SquarePen className="size-4 text-primary" aria-hidden="true" />
            New conversation
          </Link>
        )}
      </div>

      <nav aria-label="Campus information" className={cn("mt-5", collapsed ? "px-2" : "px-3")}>
        {!collapsed && (
          <h2 className="mb-1.5 px-3 text-[0.6875rem] font-semibold tracking-wider text-muted-foreground uppercase">Campus information</h2>
        )}
        <ul className={cn("flex flex-col gap-0.5", collapsed && "items-center")}>
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = pathname === href || pathname.startsWith(`${href}/`)
            const activeClass = active ? "bg-accent font-semibold text-accent-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"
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
                    className={cn("flex h-9 items-center gap-2.5 rounded-md px-3 text-sm transition-colors", focusRing, activeClass)}
                  >
                    <Icon className="size-4 shrink-0" aria-hidden="true" />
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
          <HistoryMenu recent={recent} pathname={pathname} />
        </div>
      ) : (
        <section aria-labelledby="recent-heading" className="mt-6 min-h-0 flex-1 overflow-y-auto px-3 pb-3">
          <h2 id="recent-heading" className="px-3 text-[0.6875rem] font-semibold tracking-wider text-muted-foreground uppercase">
            Recent conversations
          </h2>
          {listError && (
            <p role="alert" className="mx-3 mt-2 text-xs text-destructive">
              {listError}
            </p>
          )}
          {recent.length > 0 ? (
            <ul className="mt-2 flex flex-col gap-0.5">
              {recent.map((c) => {
                const href = `/app/chat/${c.id}`
                const active = pathname === href
                return (
                  <li key={c.id} className="group relative">
                    <Link
                      href={href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      title={c.title}
                      className={cn(
                        // pr-9 always reserves the action button's space, so titles never shift.
                        "flex items-center gap-1.5 rounded-md py-1.5 pr-9 pl-3 text-sm transition-colors",
                        focusRing,
                        active ? "bg-accent font-medium text-accent-foreground" : "text-foreground/80 group-hover:bg-muted group-hover:text-foreground",
                      )}
                    >
                      {c.pinned && (
                        <>
                          <Pin className="size-3 shrink-0 text-[var(--brand-green)]" aria-hidden="true" />
                          <span className="sr-only">Pinned: </span>
                        </>
                      )}
                      <span className="truncate">{c.title}</span>
                    </Link>
                    <ConversationActions
                      conversation={c}
                      active={active}
                      onDeleted={handlers.onDeleted}
                      onRenamed={handlers.onRenamed}
                      onPinned={handlers.onPinned}
                      onError={handlers.onError}
                    />
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="mt-2 px-3 text-sm text-muted-foreground">No conversations yet.</p>
          )}
        </section>
      )}

      <div className={cn("shrink-0 border-t py-1.5", collapsed ? "flex justify-center px-2" : "px-3")}>
        <ProfileMenu user={user} assistantName={assistantName} collapsed={collapsed} onNavigate={onNavigate} />
      </div>
    </div>
  )
}

/** Collapsed rail: one History button opening the recent conversations in a menu. */
function HistoryMenu({ recent, pathname }: { recent: Conversation[]; pathname: string }) {
  const router = useRouter()
  return (
    <MenuPrimitive.Root>
      <RailTip label="Recent conversations">
        <MenuPrimitive.Trigger aria-label="Recent conversations" className={cn(railButton, "data-popup-open:bg-muted data-popup-open:text-foreground")}>
          <History className="size-[18px]" aria-hidden="true" />
        </MenuPrimitive.Trigger>
      </RailTip>
      <MenuPrimitive.Portal>
        <MenuPrimitive.Positioner side="right" align="start" sideOffset={10} collisionPadding={8} className="z-50">
          <MenuPrimitive.Popup className={cn(menuPopup, "max-h-[min(28rem,var(--available-height))] w-72 overflow-y-auto")}>
            <p className="px-2.5 pt-1.5 pb-1 text-[0.6875rem] font-semibold tracking-wider text-muted-foreground uppercase">Recent conversations</p>
            {recent.length === 0 ? (
              <p className="px-2.5 py-2 text-muted-foreground">No conversations yet.</p>
            ) : (
              recent.map((c) => (
                <MenuPrimitive.Item
                  key={c.id}
                  onClick={() => router.push(`/app/chat/${c.id}`)}
                  className={cn(menuItem, pathname === `/app/chat/${c.id}` && "font-medium text-accent-foreground")}
                >
                  {c.pinned && (
                        <>
                          <Pin className="size-3 shrink-0 text-[var(--brand-green)]" aria-hidden="true" />
                          <span className="sr-only">Pinned: </span>
                        </>
                      )}
                  <span className="truncate">{c.title}</span>
                </MenuPrimitive.Item>
              ))
            )}
          </MenuPrimitive.Popup>
        </MenuPrimitive.Positioner>
      </MenuPrimitive.Portal>
    </MenuPrimitive.Root>
  )
}

/**
 * Account area: avatar, name and email with a ⋮ menu (Profile, Log out). Collapsed, the
 * avatar opens the same menu. Log out confirms first and uses the existing logout action.
 */
function ProfileMenu({ user, assistantName, collapsed, onNavigate }: { user: ShellUser; assistantName: string; collapsed: boolean; onNavigate?: () => void }) {
  const router = useRouter()
  const [confirmLogout, setConfirmLogout] = useState(false)

  return (
    <>
      <MenuPrimitive.Root>
        {collapsed ? (
          <RailTip label={user.name}>
            <MenuPrimitive.Trigger aria-label={`Account menu for ${user.name}`} className={cn("rounded-full p-1 transition-colors hover:bg-muted", focusRing)}>
              <UserAvatar name={user.name} src={user.avatarUrl} />
            </MenuPrimitive.Trigger>
          </RailTip>
        ) : (
          <div className="flex h-12 items-center gap-2.5 rounded-md pr-0.5 pl-1.5">
            <UserAvatar name={user.name} src={user.avatarUrl} />
            <span className="flex min-w-0 flex-1 flex-col leading-tight">
              <span className="truncate text-sm font-semibold">{user.name}</span>
              <span className="truncate text-xs text-muted-foreground" title={user.detail}>
                {user.detail}
              </span>
            </span>
            <MenuPrimitive.Trigger aria-label="Account menu" className={cn(railButton, "size-8 data-popup-open:bg-muted data-popup-open:text-foreground")}>
              <EllipsisVertical className="size-4" aria-hidden="true" />
            </MenuPrimitive.Trigger>
          </div>
        )}
        <MenuPrimitive.Portal>
          <MenuPrimitive.Positioner side={collapsed ? "right" : "top"} align="end" sideOffset={8} collisionPadding={8} className="z-50">
            <MenuPrimitive.Popup className={menuPopup}>
              <div className="mb-1 flex items-center gap-2.5 border-b px-2.5 pt-1.5 pb-2.5">
                <UserAvatar name={user.name} src={user.avatarUrl} size="sm" />
                <span className="flex min-w-0 flex-col leading-tight">
                  <span className="truncate text-sm font-medium">{user.name}</span>
                  <span className="truncate text-xs text-muted-foreground">{user.detail}</span>
                </span>
              </div>
              <MenuPrimitive.Item
                onClick={() => {
                  onNavigate?.()
                  router.push("/app/profile")
                }}
                className={menuItem}
              >
                <UserRound className="size-4 text-muted-foreground" aria-hidden="true" />
                Profile
              </MenuPrimitive.Item>
              <MenuPrimitive.Item onClick={() => setConfirmLogout(true)} className={menuItem}>
                <LogOut className="size-4 text-muted-foreground" aria-hidden="true" />
                Log out
              </MenuPrimitive.Item>
            </MenuPrimitive.Popup>
          </MenuPrimitive.Positioner>
        </MenuPrimitive.Portal>
      </MenuPrimitive.Root>
      <SignOutDialog appName={assistantName} open={confirmLogout} onOpenChange={setConfirmLogout} />
    </>
  )
}
