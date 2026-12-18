import type { LucideIcon } from "lucide-react"
import {
  Building2,
  CalendarDays,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  ExternalLink,
  FileLock2,
  Globe,
  Library,
  Map as MapIcon,
  Settings,
  TriangleAlert,
} from "lucide-react"
import Link from "next/link"

import { DashboardClock } from "@/components/admin/dashboard-clock"
import { requireAdmin } from "@/lib/auth"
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

const REVIEW_PREVIEW = 6

// Admin › Dashboard for the public-first WUP Agent: knowledge counts, restricted information
// waiting for public review, quick actions and a compact system status. Every number is a real
// database count; when a count can't be read the card says so instead of showing 0.
// (Student verification records and account management are kept: Administration › Accounts.)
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

  const [publicSections, restrictedSections, departments, calendar, reviewList] = await Promise.all([
    // Published sections the public assistant and School Guides can use.
    count(supabase.from("guidelines").select("id", head).eq("status", "published").eq("visibility", "public")),
    // Published, but restricted: not on the public site until reviewed and moved.
    count(supabase.from("guidelines").select("id", head).eq("status", "published").eq("visibility", "authenticated")),
    count(supabase.from("departments").select("id", head).eq("is_published", true)),
    supabase.from("academic_years").select("label").eq("active", true).eq("published", true).maybeSingle(),
    supabase
      .from("documents")
      .select("id, title, updated_at")
      .eq("visibility", "authenticated")
      .neq("document_type", "campus_map")
      .neq("status", "archived")
      .order("title")
      .limit(REVIEW_PREVIEW + 1),
  ])
  const reviewRows = (reviewList.data ?? []).slice(0, REVIEW_PREVIEW)
  const moreToReview = (reviewList.data ?? []).length > REVIEW_PREVIEW

  const firstName = profile.full_name?.trim().split(/\s+/)[0] || "Admin"
  const date = (iso: string | null) => (iso ? formatDate(iso, timezone, { month: "short", day: "numeric", year: "numeric" }) : "")
  const aiConfigured = Boolean(process.env.ANTHROPIC_API_KEY)

  const stats: { label: string; value: Count; note: string; href: string; icon: LucideIcon; highlight?: boolean }[] = [
    { label: "Public Knowledge", value: publicSections, note: "Published for visitors", href: "/admin/knowledge/areas/visitor", icon: Globe },
    {
      label: "Awaiting Public Review",
      value: restrictedSections,
      note: "Restricted, not public",
      href: "/admin/knowledge/areas/enrolled",
      icon: FileLock2,
      highlight: restrictedSections.ok && restrictedSections.value > 0,
    },
    { label: "Departments", value: departments, note: "Published departments", href: "/admin/departments", icon: Building2 },
    { label: "Knowledge Library", value: publicSections.ok && restrictedSections.ok ? { ok: true, value: publicSections.value + restrictedSections.value } : publicSections, note: "All published sections", href: "/admin/knowledge", icon: Library },
  ]

  // Only what can actually be checked from here.
  const checks: Check[] = [
    publicSections.ok
      ? { label: "Database", status: "ok", detail: "Connected" }
      : { label: "Database", status: "down", detail: "Could not read knowledge. Check the Supabase connection." },
    !publicSections.ok
      ? { label: "Public knowledge", status: "down", detail: "Could not be read", href: "/admin/knowledge" }
      : publicSections.value > 0
        ? { label: "Public knowledge", status: "ok", detail: `${publicSections.value} published section${publicSections.value === 1 ? "" : "s"}`, href: "/admin/knowledge/areas/visitor" }
        : { label: "Public knowledge", status: "attention", detail: "Nothing published for visitors yet", href: "/admin/knowledge/areas/visitor" },
    calendar.error
      ? { label: "Academic calendar", status: "down", detail: "Could not be read", href: "/admin/academic-year" }
      : calendar.data
        ? { label: "Academic calendar", status: "ok", detail: `A.Y. ${calendar.data.label} published`, href: "/admin/academic-year" }
        : { label: "Academic calendar", status: "attention", detail: "No active, published academic year", href: "/admin/academic-year" },
    aiConfigured
      ? { label: "Public assistant", status: "ok", detail: "Claude API key configured" }
      : { label: "Public assistant", status: "down", detail: "ANTHROPIC_API_KEY is not set on the server" },
  ]
  const issues = checks.filter((c) => c.status !== "ok").length

  const quickActions: { label: string; href: string; icon: LucideIcon }[] = [
    { label: "Upload a document", href: "/admin/knowledge", icon: Library },
    { label: "Manage departments", href: "/admin/departments", icon: Building2 },
    { label: "Update the campus map", href: "/admin/campus-map", icon: MapIcon },
    { label: "Update academic calendar", href: "/admin/academic-year", icon: CalendarDays },
    { label: "System settings", href: "/admin/settings", icon: Settings },
    { label: "View the public site", href: "/", icon: ExternalLink },
  ]

  const card = "overflow-hidden rounded-lg border bg-background"
  const cardHeader = "flex items-center justify-between gap-3 border-b px-5 py-3.5"

  return (
    <div data-layout="dashboard" className="w-full min-w-0">
      <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3 border-b pb-4">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">{greeting(now, timezone)},</p>
          <h1 className="mt-0.5 text-2xl font-semibold tracking-tight text-[var(--ink)]">Welcome back, {firstName}!</h1>
          <p className="mt-1 text-sm text-muted-foreground">Here&apos;s an overview of the WUP Agent public knowledge base.</p>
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

      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section aria-labelledby="review-heading" className={card}>
          <div className={cardHeader}>
            <div className="min-w-0">
              <h2 id="review-heading" className="font-semibold">Restricted information awaiting public review</h2>
              <p className="mt-0.5 text-sm text-muted-foreground">
                Not shown to visitors. Review each source, then move approved ones to Visitor Information to publish them.
              </p>
            </div>
            <Link href="/admin/knowledge/areas/enrolled" className="shrink-0 rounded-sm text-sm font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
              Open
            </Link>
          </div>
          {reviewList.error ? (
            <p className="px-5 py-6 text-sm text-muted-foreground">The review list couldn&apos;t be loaded. Refresh to try again.</p>
          ) : reviewRows.length === 0 ? (
            <div className="flex flex-col items-center px-5 py-10 text-center">
              <CircleCheck className="size-6 text-[var(--success)]" aria-hidden="true" />
              <p className="mt-2 text-sm font-medium">Nothing awaiting review</p>
              <p className="mt-0.5 text-sm text-muted-foreground">All knowledge sources are available to the public.</p>
            </div>
          ) : (
            <ul className="divide-y">
              {reviewRows.map((r) => (
                <li key={r.id} className="flex items-center gap-3 px-5 py-3">
                  <FileLock2 className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{r.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">Restricted · Updated {date(r.updated_at)}</span>
                  </span>
                  <Link
                    href={`/admin/documents/${r.id}`}
                    className="shrink-0 rounded-md border px-2.5 py-1 text-sm font-medium text-primary transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Review<span className="sr-only"> {r.title}</span>
                  </Link>
                </li>
              ))}
              {moreToReview && (
                <li className="px-5 py-3 text-sm">
                  <Link href="/admin/knowledge/areas/enrolled" className="font-medium text-primary hover:underline">
                    View all restricted sources
                  </Link>
                </li>
              )}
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
