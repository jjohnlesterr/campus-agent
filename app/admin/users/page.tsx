import { ChevronLeft, ChevronRight, CircleCheck, UserPlus, Users } from "lucide-react"
import Link from "next/link"
import { redirect } from "next/navigation"
import { z } from "zod"

import { UserFilters } from "@/components/admin/user-filters"
import { ReviewNotice, VerificationReview } from "@/components/admin/verification-review"
import { EmptyState } from "@/components/shared/empty-state"
import { PageHeader } from "@/components/shared/page-header"
import { StatusBadge } from "@/components/shared/status-badge"
import { UserAvatar } from "@/components/student/user-avatar"
import { buttonVariants } from "@/components/ui/button"
import { ACCOUNT_FILTERS, VERIFICATION_FILTERS } from "@/lib/admin-user-filters"
import { requireAdmin } from "@/lib/auth"
import { signAvatars } from "@/lib/avatars"
import { getBranding } from "@/lib/branding"
import { formatDate } from "@/lib/datetime"
import { getDepartments, getPrograms } from "@/lib/departments"
import { createClient } from "@/lib/supabase/server"
import { VERIFICATION_LABELS, type VerificationState, type VerificationStatus, isMissingSchema } from "@/lib/verification-format"
import { cn } from "cn"

const PAGE_SIZE = 20

const TABS = [
  { key: "all", label: "All Users" },
  { key: "requests", label: "Verification Requests" },
  { key: "verified", label: "Verified Students" },
] as const
type TabKey = (typeof TABS)[number]["key"]

const BADGE: Record<VerificationState, string> = {
  none: "draft",
  pending: "pending",
  verified: "published",
  rejected: "cancelled",
  revoked: "cancelled",
  unavailable: "draft",
}

const SHORT_LABELS: Record<VerificationState, string> = { ...VERIFICATION_LABELS, pending: "Pending", verified: "Verified" }

type Row = {
  id: string
  full_name: string | null
  email: string | null
  avatar_url: string | null
  account_status: string
  created_at: string
  department_name: string | null
  program_name: string | null
  verification_status: string
  verification_expires_at: string | null
  school_email: string | null
  student_id: string | null
  submitted_at: string | null
  reviewed_at: string | null
  verified_at: string | null
  rejection_reason: string | null
  reviewer_name: string | null
  total_count: number
}

const pick = <T extends string>(value: unknown, allowed: readonly T[]): T | null =>
  typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : null
const uuidOrNull = (value: unknown) => (typeof value === "string" && z.uuid().safeParse(value).success ? value : null)

function AccountBadge({ status }: { status: string }) {
  if (status === "deactivated") return <StatusBadge status="cancelled" label="Deactivated" />
  if (status === "invited") return <StatusBadge status="draft" label="Awaiting first login" />
  return <StatusBadge status="published" label="Active" />
}

// Admin › Users: one module for regular accounts (role "user"), with tabs for every
// account, verification requests and verified students. Search, filters and pagination
// run in the database (admin_list_users). Student identifiers appear only in the
// verification views and the review dialog, which only admins can open (RLS + function
// check). Administrator accounts are not listed.
export default async function AdminUsersPage({ searchParams }: PageProps<"/admin/users">) {
  await requireAdmin()
  const [supabase, { timezone }, params, allDepartments, programs] = await Promise.all([
    createClient(),
    getBranding(),
    searchParams,
    getDepartments(),
    getPrograms(),
  ])

  const tab: TabKey = pick(params.tab, TABS.map((t) => t.key)) ?? "all"
  const search = typeof params.q === "string" ? params.q.trim().slice(0, 100) : ""
  const department = uuidOrNull(params.department)
  const program = department ? uuidOrNull(params.program) : null
  const account = pick(params.account, ACCOUNT_FILTERS.map((f) => f.value))
  const verification = tab === "verified" ? null : pick(params.verification, VERIFICATION_FILTERS.map((f) => f.value))
  const page = Math.max(1, Math.min(10_000, Number.parseInt(String(params.page ?? "1"), 10) || 1))

  const [{ data, error }, { count: pendingCount, error: countError }] = await Promise.all([
    supabase.rpc("admin_list_users", {
      p_view: tab,
      p_search: search || null,
      p_department_id: department,
      p_program_id: program,
      p_account_status: account,
      p_verification_status: verification,
      p_limit: PAGE_SIZE,
      p_offset: (page - 1) * PAGE_SIZE,
    }),
    supabase.from("student_verifications").select("user_id", { count: "exact", head: true }).eq("status", "pending"),
  ])
  const unavailable = isMissingSchema(error) || isMissingSchema(countError)
  if (error && !unavailable) console.error("Admin users: listing failed", error.code)

  const rows = (data ?? []) as Row[]
  const total = rows[0] ? Number(rows[0].total_count) : 0
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  // Before the verification migrations: the plain account list, so accounts stay manageable.
  const legacy = unavailable
    ? await supabase
        .from("profiles")
        .select("id, full_name, email, avatar_url, must_change_password, deactivated_at, created_at")
        .eq("role", "user")
        .order("created_at", { ascending: false })
        .limit(200)
    : null
  const avatars = await signAvatars(supabase, [...rows.map((r) => r.avatar_url), ...(legacy?.data ?? []).map((u) => u.avatar_url)])

  const date = (iso: string | null) => (iso ? formatDate(iso, timezone, { month: "short", day: "numeric", year: "numeric" }) : "")
  const now = new Date().getTime()
  const stateOf = (r: Row): VerificationState => r.verification_status as VerificationState
  const expired = (r: Row) => r.verification_status === "verified" && !!r.verification_expires_at && Date.parse(r.verification_expires_at) <= now
  const filtered = Boolean(search || department || program || account || verification)

  const hrefFor = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) if (typeof value === "string" && value) next.set(key, value)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    const qs = next.toString()
    return `/admin/users${qs ? `?${qs}` : ""}`
  }
  // A page past the end (e.g. after filtering or a decision) goes back to the first page.
  if (!error && rows.length === 0 && page > 1) redirect(hrefFor({ page: null }))

  const nameCell = (r: Row) => {
    const name = r.full_name?.trim() || r.email || "No name"
    return (
      <span className="flex min-w-0 items-center gap-2.5">
        <UserAvatar name={name} src={r.avatar_url ? avatars.get(r.avatar_url) : null} />
        <Link href={`/admin/users/${r.id}`} className="truncate font-medium hover:text-primary hover:underline">
          {r.full_name?.trim() || <span className="text-muted-foreground">No name</span>}
        </Link>
      </span>
    )
  }

  const verificationBadge = (r: Row) =>
    expired(r) ? <StatusBadge status="cancelled" label="Expired" /> : <StatusBadge status={BADGE[stateOf(r)]} label={SHORT_LABELS[stateOf(r)]} />

  const review = (r: Row) => (
    <VerificationReview
      request={{
        userId: r.id,
        name: r.full_name?.trim() || r.email || "This user",
        accountEmail: r.email,
        schoolEmail: r.school_email,
        studentId: r.student_id,
        departmentName: r.department_name,
        programName: r.program_name,
        status: r.verification_status as VerificationStatus,
        submittedAt: date(r.submitted_at),
        reviewedAt: date(r.reviewed_at),
        verifiedAt: date(r.verified_at),
        expiresAt: date(r.verification_expires_at),
        reviewerName: r.reviewer_name,
        rejectionReason: r.rejection_reason,
      }}
    />
  )

  const th = "px-4 py-2.5 font-medium whitespace-nowrap"
  const td = "px-4 py-3"
  const muted = "text-muted-foreground"
  const cell = (value: string | null) => (value ? <span className="line-clamp-2 min-w-32">{value}</span> : <span className={muted}>—</span>)

  return (
    <>
      <PageHeader title="Users" description="Manage WUP Agent user accounts, profile information and student verification.">
        <Link href="/admin/users/new" className={buttonVariants({ variant: "outline", size: "lg" })}>
          <UserPlus aria-hidden="true" />
          Create account manually
        </Link>
      </PageHeader>

      {params.deleted === "1" && (
        <p role="status" className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
          <CircleCheck className="size-4 shrink-0 text-primary" aria-hidden="true" />
          Account deleted.
        </p>
      )}
      <ReviewNotice />

      <nav aria-label="User views" className="mt-6 border-b">
        <ul className="-mb-px flex gap-1 overflow-x-auto">
          {TABS.map((t) => {
            const current = t.key === tab
            return (
              <li key={t.key} className="shrink-0">
                <Link
                  href={t.key === "all" ? "/admin/users" : `/admin/users?tab=${t.key}`}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "inline-flex h-10 items-center gap-2 border-b-2 px-3 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                    current ? "border-[#006838] font-semibold text-[#03452b]" : "border-transparent text-muted-foreground hover:border-border hover:text-foreground",
                  )}
                >
                  {t.label}
                  {t.key === "requests" && !unavailable && (pendingCount ?? 0) > 0 && (
                    <span className="rounded-full bg-[var(--attention-surface,#fbf6e8)] px-1.5 text-xs font-semibold text-[var(--attention,#8a5a00)] tabular-nums">
                      {pendingCount}
                      <span className="sr-only"> pending</span>
                    </span>
                  )}
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>

      {unavailable ? (
        <>
          <p className="mt-6 rounded-lg border border-dashed bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
            Search, filters and student verification need the latest database update (migrations 20261204120000 and 20261204140000). Until then,
            registered accounts are listed below.
          </p>
          {tab === "all" && (legacy?.data?.length ?? 0) > 0 && (
            <div className="mt-4 overflow-x-auto rounded-lg border bg-background">
              <table className="w-full text-sm">
                <thead className="border-b bg-muted/30 text-left text-xs text-muted-foreground">
                  <tr>
                    <th scope="col" className={th}>Name</th>
                    <th scope="col" className={th}>Email</th>
                    <th scope="col" className={th}>Account</th>
                    <th scope="col" className={th}>Joined</th>
                    <th scope="col" className={th}><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {(legacy?.data ?? []).map((u) => (
                    <tr key={u.id} className="hover:bg-muted/40">
                      <td className={td}>{u.full_name ?? <span className={muted}>No name</span>}</td>
                      <td className={cn(td, muted)}>{u.email ?? "—"}</td>
                      <td className={cn(td, "whitespace-nowrap")}>
                        <AccountBadge status={u.deactivated_at ? "deactivated" : u.must_change_password ? "invited" : "active"} />
                      </td>
                      <td className={cn(td, muted, "whitespace-nowrap tabular-nums")}>{date(u.created_at)}</td>
                      <td className={cn(td, "text-right whitespace-nowrap")}>
                        <Link href={`/admin/users/${u.id}`} className="font-medium text-primary hover:underline">
                          View / Edit
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="mt-5">
            <UserFilters
              key={tab}
              departments={allDepartments.map(({ id, name }) => ({ id, name }))}
              programs={programs}
              showVerification={tab !== "verified"}
              searchPlaceholder={tab === "all" ? "Search by name or email" : "Search by name, email, university email or student ID"}
            />
          </div>

          <div className="mt-4 overflow-hidden rounded-lg border bg-background">
            {error ? (
              <p role="alert" className="px-4 py-6 text-sm text-destructive">
                Users could not be loaded. Please refresh this page.
              </p>
            ) : rows.length > 0 ? (
              <div role="region" aria-label={`${TABS.find((t) => t.key === tab)?.label} table`} tabIndex={0} className="admin-table-region overflow-x-auto outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                <table className="w-full text-sm">
                  <thead className="border-b bg-muted/30 text-left text-xs text-muted-foreground">
                    {tab === "all" ? (
                      <tr>
                        <th scope="col" className={th}>Name</th>
                        <th scope="col" className={th}>Email</th>
                        <th scope="col" className={th}>Department</th>
                        <th scope="col" className={th}>Program</th>
                        <th scope="col" className={th}>Account</th>
                        <th scope="col" className={th}>Verification</th>
                        <th scope="col" className={th}>Joined</th>
                        <th scope="col" className={th}><span className="sr-only">Actions</span></th>
                      </tr>
                    ) : (
                      <tr>
                        <th scope="col" className={th}>Student</th>
                        <th scope="col" className={th}>Department</th>
                        <th scope="col" className={th}>Program</th>
                        <th scope="col" className={th}>{tab === "verified" ? "Verified" : "Submitted"}</th>
                        <th scope="col" className={th}>Status</th>
                        <th scope="col" className={th}><span className="sr-only">Actions</span></th>
                      </tr>
                    )}
                  </thead>
                  <tbody className="divide-y">
                    {rows.map((r) => {
                      const name = r.full_name?.trim() || r.email || "this user"
                      return tab === "all" ? (
                        <tr key={r.id} className="hover:bg-muted/40">
                          <td className={cn(td, "max-w-64")}>{nameCell(r)}</td>
                          <td className={cn(td, muted, "max-w-64 break-words")}>{r.email ?? "—"}</td>
                          <td className={td}>{cell(r.department_name)}</td>
                          <td className={td}>{cell(r.program_name)}</td>
                          <td className={cn(td, "whitespace-nowrap")}><AccountBadge status={r.account_status} /></td>
                          <td className={cn(td, "whitespace-nowrap")}>{verificationBadge(r)}</td>
                          <td className={cn(td, muted, "whitespace-nowrap tabular-nums")}>{date(r.created_at)}</td>
                          <td className={cn(td, "text-right whitespace-nowrap")}>
                            <Link href={`/admin/users/${r.id}`} className="font-medium text-primary hover:underline">
                              View / Edit<span className="sr-only"> {name}</span>
                            </Link>
                          </td>
                        </tr>
                      ) : (
                        <tr key={r.id} className="hover:bg-muted/40">
                          <td className={cn(td, "max-w-64")}>
                            {nameCell(r)}
                            <span className={cn("mt-0.5 block truncate pl-[2.625rem] text-xs", muted)}>{r.email}</span>
                          </td>
                          <td className={td}>{cell(r.department_name)}</td>
                          <td className={td}>{cell(r.program_name)}</td>
                          <td className={cn(td, muted, "whitespace-nowrap tabular-nums")}>{date(tab === "verified" ? r.verified_at : r.submitted_at)}</td>
                          <td className={cn(td, "whitespace-nowrap")}>{verificationBadge(r)}</td>
                          <td className={cn(td, "text-right whitespace-nowrap")}>{review(r)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-2">
                {filtered ? (
                  <EmptyState icon={Users} title="No users match these filters." description="Try a different search or clear the filters." />
                ) : tab === "requests" ? (
                  <EmptyState icon={Users} title="No verification requests yet." description="Requests appear here when users submit student verification from their profile." />
                ) : tab === "verified" ? (
                  <EmptyState icon={Users} title="No verified students yet." description="Approved verification requests appear here." />
                ) : (
                  <EmptyState icon={Users} title="No registered users yet." description="Public sign-up is closed: visitors use WUP Agent without an account. Existing accounts appear here." />
                )}
              </div>
            )}
          </div>

          {!error && total > 0 && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
              <p aria-live="polite">
                {total === 1 ? "1 result" : `Showing ${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, total)} of ${total} results`}
              </p>
              {pages > 1 && (
                <nav aria-label="Pagination" className="flex items-center gap-2">
                  <PageLink href={page > 1 ? hrefFor({ page: page - 1 === 1 ? null : String(page - 1) }) : null} label="Previous page">
                    <ChevronLeft className="size-4" aria-hidden="true" />
                    Previous
                  </PageLink>
                  <span className="tabular-nums">
                    Page {page} of {pages}
                  </span>
                  <PageLink href={page < pages ? hrefFor({ page: String(page + 1) }) : null} label="Next page">
                    Next
                    <ChevronRight className="size-4" aria-hidden="true" />
                  </PageLink>
                </nav>
              )}
            </div>
          )}
        </>
      )}
    </>
  )
}

function PageLink({ href, label, children }: { href: string | null; label: string; children: React.ReactNode }) {
  const className = "inline-flex h-8 items-center gap-1 rounded-md border bg-background px-2.5 text-sm font-medium"
  if (!href) {
    return (
      <span aria-disabled="true" className={cn(className, "opacity-50")}>
        {children}
      </span>
    )
  }
  return (
    <Link href={href} aria-label={label} className={cn(className, "text-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring outline-none")}>
      {children}
    </Link>
  )
}
