import type { LucideIcon } from "lucide-react"
import {
  BadgeCheck,
  CalendarDays,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Clock,
  Library,
  Settings,
  TriangleAlert,
  UserCog,
  Users,
} from "lucide-react"
import Link from "next/link"

import { DashboardClock } from "@/components/admin/dashboard-clock"
import { UserAvatar } from "@/components/student/user-avatar"
import { requireAdmin } from "@/lib/auth"
import { signAvatars } from "@/lib/avatars"
import { getBranding } from "@/lib/branding"
import { formatDate } from "@/lib/datetime"
import { createClient } from "@/lib/supabase/server"
import { isMissingSchema } from "@/lib/verification-format"
import { cn } from "cn"

function greeting(iso: string, timeZone: string) {
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hourCycle: "h23" }).format(new Date(iso)))
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"
}

type Count = { value: number; ok: true } | { ok: false; reason: "unavailable" | "error" }
type Check = { label: string; status: "ok" | "attention" | "down"; detail: string; href?: string }

const PENDING_PREVIEW = 5

// Admin › Dashboard: key counts, recent pending verification requests, quick actions and
// a compact system status. Every number is a real database count; when a count can't be
// read (a missing migration or an error) the card says so instead of showing 0.
export default async function AdminDashboardPage() {
  const profile = await requireAdmin()
  const [supabase, { timezone }] = await Promise.all([createClient(), getBranding()])
  const now = new Date().toISOString()

  const count = async (query: PromiseLike<{ count: number | null; error: { code?: string } | null }>): Promise<Count> => {
    const { count: value, error } = await query
    if (error) {
      if (!isMissingSchema(error)) console.error("Dashboard count failed", error.code)
      return { ok: false, reason: isMissingSchema(error) ? "unavailable" : "error" }
    }
    return { ok: true, value: value ?? 0 }
  }
  const head = { count: "exact", head: true } as const

  const [users, verified, pending, published, calendar, pendingList] = await Promise.all([
    // Regular accounts only; administrators are not counted.
    count(supabase.from("profiles").select("id", head).eq("role", "user")),
    // Approved and not past their end date (the same rule that grants access).
    count(supabase.from("student_verifications").select("user_id", head).eq("status", "verified").or(`expires_at.is.null,expires_at.gt."${now}"`)),
    count(supabase.from("student_verifications").select("user_id", head).eq("status", "pending")),
    count(supabase.from("guidelines").select("id", head).eq("status", "published")),
    supabase.from("academic_years").select("label").eq("active", true).eq("published", true).maybeSingle(),
    supabase.rpc("admin_list_users", { p_view: "requests", p_verification_status: "pending", p_limit: PENDING_PREVIEW }),
  ])
  const pendingRows = pendingList.data ?? []
  const avatars = await signAvatars(supabase, pendingRows.map((r) => r.avatar_url))

  const verificationReady = verified.ok && pending.ok && !pendingList.error
  const firstName = profile.full_name?.trim().split(/\s+/)[0] || "Admin"
  const date = (iso: string | null) => (iso ? formatDate(iso, timezone, { month: "short", day: "numeric", year: "numeric" }) : "")

  const stats: { label: string; value: Count; note: string; href: string; icon: LucideIcon; highlight?: boolean }[] = [
    { label: "Registered Users", value: users, note: "Regular user accounts", href: "/admin/users", icon: Users },
    { label: "Verified Students", value: verified, note: "Currently verified enrollment", href: "/admin/users?tab=verified", icon: BadgeCheck },
    {
      label: "Pending Verifications",
      value: pending,
      note: "Waiting for review",
      href: "/admin/users?tab=requests",
      icon: Clock,
      highlight: pending.ok && pending.value > 0,
    },
    { label: "Published Knowledge", value: published, note: "Sections available to WupAgent", href: "/admin/knowledge", icon: Library },
  ]

  // Only what can actually be checked from here.
  const checks: Check[] = [
    users.ok
      ? { label: "Database", status: "ok", detail: "Connected" }
      : { label: "Database", status: "down", detail: "Could not read accounts. Check the Supabase connection." },
    !published.ok
      ? { label: "Published knowledge", status: "down", detail: "Could not be read", href: "/admin/knowledge" }
      : published.value > 0
        ? { label: "Published knowledge", status: "ok", detail: `${published.value} published section${published.value === 1 ? "" : "s"}`, href: "/admin/knowledge" }
        : { label: "Published knowledge", status: "attention", detail: "Nothing published yet", href: "/admin/knowledge" },
    calendar.error
      ? { label: "Academic calendar", status: "down", detail: "Could not be read", href: "/admin/academic-year" }
      : calendar.data
        ? { label: "Academic calendar", status: "ok", detail: `A.Y. ${calendar.data.label} published`, href: "/admin/academic-year" }
        : { label: "Academic calendar", status: "attention", detail: "No active, published academic year", href: "/admin/academic-year" },
    verificationReady
      ? { label: "Student verification", status: "ok", detail: "Available", href: "/admin/users?tab=requests" }
      : {
          label: "Student verification",
          status: "down",
          detail: verified.ok || pending.ok ? "Partly set up: apply migration 20261204140000" : "Unavailable: apply migrations 20261204120000 and 20261204140000",
        },
  ]
  const issues = checks.filter((c) => c.status !== "ok").length

  const quickActions: { label: string; href: string; icon: LucideIcon }[] = [
    { label: "Upload a document", href: "/admin/knowledge", icon: Library },
    { label: "Manage users", href: "/admin/users", icon: UserCog },
    { label: "Update academic calendar", href: "/admin/academic-year", icon: CalendarDays },
    { label: "System settings", href: "/admin/settings", icon: Settings },
  ]

  const card = "overflow-hidden rounded-lg border bg-background"
  const cardHeader = "flex items-center justify-between gap-3 border-b px-5 py-3.5"

  return (
    <div data-layout="dashboard" className="w-full min-w-0">
      <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3 border-b pb-4">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">{greeting(now, timezone)},</p>
          <h1 className="mt-0.5 text-2xl font-semibold tracking-tight text-[var(--ink)]">Welcome back, {firstName}!</h1>
          <p className="mt-1 text-sm text-muted-foreground">Here&apos;s an overview of your WupAgent system.</p>
        </div>
        <DashboardClock initialIso={now} timezone={timezone} />
      </header>

      <section aria-label="Key figures" className="mt-5">
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {stats.map(({ label, value, note, href, icon: Icon, highlight }) => (
            <li key={label} className="min-w-0">
              <Link
                href={href}
                className="flex h-full flex-col rounded-lg border bg-background px-4 py-3.5 transition-colors outline-none hover:border-primary/40 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm text-muted-foreground">{label}</span>
                  <span
                    className={cn(
                      "flex size-7 shrink-0 items-center justify-center rounded-md",
                      highlight ? "bg-[var(--attention-surface,#fbf6e8)] text-[var(--attention,#8a5a00)]" : "bg-accent text-accent-foreground",
                    )}
                  >
                    <Icon className="size-3.5" aria-hidden="true" />
                  </span>
                </span>
                {value.ok ? (
                  <span className="mt-1.5 text-2xl leading-none font-semibold tracking-tight tabular-nums">{value.value}</span>
                ) : (
                  <span className="mt-1.5 text-base leading-6 font-medium text-muted-foreground">{value.reason === "unavailable" ? "Unavailable" : "Couldn't load"}</span>
                )}
                <span className="mt-2 truncate text-xs text-muted-foreground">
                  {value.ok ? note : value.reason === "unavailable" ? "Needs the latest database update" : "Refresh to try again"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section aria-labelledby="pending-heading" className={card}>
          <div className={cardHeader}>
            <div className="min-w-0">
              <h2 id="pending-heading" className="font-semibold">Pending verification requests</h2>
              <p className="mt-0.5 text-sm text-muted-foreground">Most recent requests waiting for review.</p>
            </div>
            {verificationReady && (
              <Link href="/admin/users?tab=requests" className="shrink-0 rounded-sm text-sm font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                View all requests
              </Link>
            )}
          </div>
          {!verificationReady ? (
            <p className="px-5 py-6 text-sm text-muted-foreground">Student verification is unavailable until the latest database update is applied.</p>
          ) : pendingRows.length === 0 ? (
            <div className="flex flex-col items-center px-5 py-10 text-center">
              <CircleCheck className="size-6 text-[var(--success)]" aria-hidden="true" />
              <p className="mt-2 text-sm font-medium">No pending requests</p>
              <p className="mt-0.5 text-sm text-muted-foreground">New student verification requests will appear here.</p>
            </div>
          ) : (
            <ul className="divide-y">
              {pendingRows.map((r) => {
                const name = r.full_name?.trim() || r.email || "No name"
                return (
                  <li key={r.id} className="flex items-center gap-3 px-5 py-3">
                    <UserAvatar name={name} src={r.avatar_url ? avatars.get(r.avatar_url) : null} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{name}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {r.department_name ?? "No department"} · Submitted {date(r.submitted_at)}
                      </span>
                    </span>
                    <Link
                      href={`/admin/users?tab=requests&q=${encodeURIComponent(r.email ?? name)}`}
                      className="shrink-0 rounded-md border px-2.5 py-1 text-sm font-medium text-primary transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Review<span className="sr-only"> {name}</span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        <div className="flex flex-col gap-5">
          <section aria-labelledby="actions-heading" className={card}>
            <div className={cardHeader}>
              <h2 id="actions-heading" className="font-semibold">Quick actions</h2>
            </div>
            <ul className="divide-y">
              {quickActions.map(({ label, href, icon: Icon }) => (
                <li key={label}>
                  <Link href={href} className="flex items-center gap-3 px-5 py-2.5 text-sm transition-colors outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
                    <Icon className="size-4 shrink-0 text-[#006838]" aria-hidden="true" />
                    <span className="flex-1">{label}</span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="status-heading" className={card}>
            <div className={cardHeader}>
              <h2 id="status-heading" className="font-semibold">System status</h2>
              <span className={cn("text-xs font-medium", issues === 0 ? "text-[var(--success)]" : "text-[var(--attention)]")}>
                {issues === 0 ? "All checks passed" : `${issues} need${issues === 1 ? "s" : ""} attention`}
              </span>
            </div>
            <ul className="divide-y">
              {checks.map((c) => {
                const content = (
                  <>
                    {c.status === "ok" ? (
                      <CircleCheck className="mt-0.5 size-4 shrink-0 text-[var(--success)]" aria-hidden="true" />
                    ) : c.status === "attention" ? (
                      <CircleAlert className="mt-0.5 size-4 shrink-0 text-[var(--attention)]" aria-hidden="true" />
                    ) : (
                      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">
                        {c.label}
                        <span className="sr-only">: {c.status === "ok" ? "operational" : c.status === "attention" ? "needs attention" : "unavailable"}</span>
                      </span>
                      <span className={cn("block text-xs", c.status === "down" ? "text-destructive" : "text-muted-foreground")}>{c.detail}</span>
                    </span>
                  </>
                )
                return (
                  <li key={c.label}>
                    {c.href ? (
                      <Link href={c.href} className="flex items-start gap-3 px-5 py-2.5 transition-colors outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
                        {content}
                      </Link>
                    ) : (
                      <div className="flex items-start gap-3 px-5 py-2.5">{content}</div>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        </div>
      </div>
    </div>
  )
}
