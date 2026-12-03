import type { Metadata } from "next"

import { PageHeader } from "@/components/shared/page-header"
import { ProfileForm } from "@/components/student/profile-form"
import { StudentVerification } from "@/components/student/student-verification"
import { UserAvatar } from "@/components/student/user-avatar"
import { requireProfile } from "@/lib/auth"
import { getBranding } from "@/lib/branding"
import { formatDate } from "@/lib/datetime"
import { getDepartments, getPrograms } from "@/lib/departments"
import { createClient } from "@/lib/supabase/server"
import { getMyVerification } from "@/lib/verification"

export const metadata: Metadata = { title: "Profile — WupAgent" }

export default async function ProfilePage() {
  const profile = await requireProfile()
  const [departments, programs, verification, { timezone }] = await Promise.all([
    getDepartments(),
    getPrograms(),
    createClient().then((db) => getMyVerification(db, profile.id)),
    getBranding(),
  ])
  const name = profile.full_name?.trim() || profile.email || "Account"
  const date = (iso: string | null) => (iso ? formatDate(iso, timezone, { month: "long", day: "numeric", year: "numeric" }) : "")

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <PageHeader title="Profile" description="Manage your account details and student verification." />

      <section aria-labelledby="personal-heading" className="mt-8 rounded-xl border bg-background p-5 sm:p-6">
        <h2 id="personal-heading" className="text-lg font-semibold tracking-tight">Personal Information</h2>
        <div className="mt-5 flex items-center gap-4">
          <UserAvatar name={name} size="lg" />
          <div className="min-w-0">
            <p className="truncate font-semibold">{name}</p>
            <p className="truncate text-sm text-muted-foreground">{profile.email}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">Your sign-in email. It is not changed by student verification.</p>
          </div>
        </div>
        <div className="mt-6 border-t pt-6">
          <ProfileForm
            departments={departments}
            programs={programs}
            values={{
              full_name: profile.full_name ?? "",
              user_type: profile.user_type ?? "",
              intended_department_id: profile.intended_department_id ?? "",
              intended_program_id: profile.intended_program_id ?? "",
            }}
          />
        </div>
      </section>

      <div className="mt-6">
        <StudentVerification
          verification={verification}
          formatDate={{ submittedAt: date(verification.submittedAt), verifiedAt: date(verification.verifiedAt), expiresAt: date(verification.expiresAt) }}
        />
      </div>
    </div>
  )
}
