import { CircleCheck, UserPlus, Users } from "lucide-react"
import Link from "next/link"

import { VerificationReview } from "@/components/admin/verification-review"
import { EmptyState } from "@/components/shared/empty-state"
import { PageHeader } from "@/components/shared/page-header"
import { StatusBadge } from "@/components/shared/status-badge"
import { buttonVariants } from "@/components/ui/button"
import { requireAdmin } from "@/lib/auth"
import { getBranding } from "@/lib/branding"
import { formatDate } from "@/lib/datetime"
import { createClient } from "@/lib/supabase/server"
import { VERIFICATION_LABELS, type VerificationState, isMissingSchema } from "@/lib/verification-format"
import { cn } from "cn"

const FILTERS = [
  { key: "all", label: "All users" },
  { key: "none", label: "Not verified" },
  { key: "pending", label: "Pending verification" },
  { key: "verified", label: "Verified students" },
  { key: "rejected", label: "Rejected requests" },
] as const
type FilterKey = (typeof FILTERS)[number]["key"]

const BADGE: Record<VerificationState, string> = {
  none: "draft",
  pending: "pending",
  verified: "published",
  rejected: "cancelled",
  revoked: "cancelled",
  unavailable: "draft",
}

// Admin › Users: the directory of regular accounts (role "user"): name, email, joined date,
// account status and student verification. Administrator accounts are not listed here; the
// signed-in admin appears in the sidebar. Older profile columns (college, program, student
// ID…) are not read. Verification records are readable only by admins (RLS) and are never
// shown publicly.
export default async function AdminUsersPage({ searchParams }: PageProps<"/admin/users">) {
  await requireAdmin()
  const [supabase, { timezone }, params] = await Promise.all([createClient(), getBranding(), searchParams])
  const filter: FilterKey = FILTERS.some((f) => f.key === params.verification) ? (params.verification as FilterKey) : "all"
  const [{ data: users, error }, { data: verifications, error: verificationError }] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, full_name, email, must_change_password, deactivated_at, created_at")
      .eq("role", "user")
      .order("created_at", { ascending: false }),
    supabase
      .from("student_verifications")
      .select("user_id, school_email, student_id, status, rejection_reason, submitted_at, verified_at, expires_at"),
  ])
  const verificationAvailable = !verificationError
  if (verificationError && !isMissingSchema(verificationError)) console.error("Admin users: verifications failed", verificationError.code)
  const byUser = new Map((verifications ?? []).map((v) => [v.user_id, v]))
  const stateOf = (id: string): VerificationState => (verificationAvailable ? (byUser.get(id)?.status ?? "none") : "unavailable")

  const counts = Object.fromEntries(FILTERS.map((f) => [f.key, 0])) as Record<FilterKey, number>
  for (const u of users ?? []) {
    counts.all++
    const state = stateOf(u.id)
    if (state === "none") counts.none++
    else if (state === "pending" || state === "verified") counts[state]++
    else if (state === "rejected" || state === "revoked") counts.rejected++
  }
  const shown = (users ?? []).filter((u) => {
    if (filter === "all") return true
    const state = stateOf(u.id)
    return filter === "rejected" ? state === "rejected" || state === "revoked" : state === filter
  })
  const date = (iso: string | null) => (iso ? formatDate(iso, timezone, { month: "short", day: "numeric", year: "numeric" }) : "")

  return (
    <>
      <PageHeader title="Users" description="Manage WupAgent user accounts, profile information and student verification.">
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

      {verificationAvailable ? (
        <nav aria-label="Filter by student verification" className="mt-6 flex flex-wrap gap-2">
          {FILTERS.map((f) => {
            const active = f.key === filter
            return (
              <Link
                key={f.key}
                href={f.key === "all" ? "/admin/users" : `/admin/users?verification=${f.key}`}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  active ? "border-primary bg-primary text-primary-foreground" : "bg-background text-muted-foreground hover:border-primary/30 hover:text-foreground",
                )}
              >
                {f.label}
                <span
                  className={cn(
                    "rounded-full px-1.5 text-xs tabular-nums",
                    active ? "bg-white/20" : f.key === "pending" && counts.pending > 0 ? "bg-[var(--attention-surface)] font-semibold text-[var(--attention)]" : "bg-muted",
                  )}
                >
                  {counts[f.key]}
                </span>
              </Link>
            )
          })}
        </nav>
      ) : (
        <p className="mt-6 rounded-lg border border-dashed bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
          Student verification will appear here once the latest database update is applied.
        </p>
      )}

      <div className="mt-4 overflow-hidden rounded-lg border bg-background">
        {error ? (
          <p role="alert" className="px-4 py-6 text-sm text-destructive">
            Users could not be loaded. Please refresh this page.
          </p>
        ) : shown.length > 0 ? (
          <div role="region" aria-label="Users table" tabIndex={0} className="admin-table-region overflow-x-auto outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
            <table className="w-full text-sm">
              <thead className="border-b text-left text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-2.5 font-medium">Name</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Email</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Joined</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Account</th>
                  {verificationAvailable && <th scope="col" className="px-4 py-2.5 font-medium">Verification</th>}
                  {verificationAvailable && <th scope="col" className="px-4 py-2.5 font-medium">Submitted</th>}
                  <th scope="col" className="px-4 py-2.5"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {shown.map((u) => {
                  const v = byUser.get(u.id)
                  const state = stateOf(u.id)
                  const name = u.full_name ?? u.email ?? "This user"
                  return (
                    <tr key={u.id} className="hover:bg-muted/40">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <Link href={`/admin/users/${u.id}`} className="font-medium hover:text-primary hover:underline">
                          {u.full_name ?? <span className="text-muted-foreground">No name</span>}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">{u.email ?? "—"}</td>
                      <td className="px-4 py-3 whitespace-nowrap tabular-nums text-muted-foreground">{date(u.created_at)}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {u.deactivated_at ? (
                          <StatusBadge status="cancelled" label="Deactivated" />
                        ) : u.must_change_password ? (
                          <StatusBadge status="draft" label="Awaiting first login" />
                        ) : (
                          <StatusBadge status="published" label="Active" />
                        )}
                      </td>
                      {verificationAvailable && (
                        <td className="px-4 py-3 whitespace-nowrap">
                          <StatusBadge status={BADGE[state]} label={VERIFICATION_LABELS[state]} />
                        </td>
                      )}
                      {verificationAvailable && (
                        <td className="px-4 py-3 whitespace-nowrap tabular-nums text-muted-foreground">{v ? date(v.submitted_at) : "—"}</td>
                      )}
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <span className="inline-flex items-center gap-4">
                          {v && (
                            <VerificationReview
                              request={{
                                userId: u.id,
                                name,
                                accountEmail: u.email,
                                schoolEmail: v.school_email,
                                studentId: v.student_id,
                                status: v.status,
                                submittedAt: v.submitted_at,
                                verifiedAt: v.verified_at,
                                expiresAt: v.expires_at,
                                rejectionReason: v.rejection_reason,
                              }}
                              dates={{ submittedAt: date(v.submitted_at), verifiedAt: date(v.verified_at), expiresAt: date(v.expires_at) }}
                            />
                          )}
                          <Link href={`/admin/users/${u.id}`} className="font-medium text-primary hover:underline">
                            View / Edit<span className="sr-only"> {name}</span>
                          </Link>
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-2">
            {filter === "all" ? (
              <EmptyState icon={Users} title="No registered users yet." description="Accounts appear here once people sign up for WupAgent." />
            ) : (
              <EmptyState icon={Users} title="No users match this filter." description="Choose another filter to see more accounts." />
            )}
          </div>
        )}
      </div>
    </>
  )
}
