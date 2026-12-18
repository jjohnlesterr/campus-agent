import type { Metadata } from "next"

import { PageHeader } from "@/components/shared/page-header"
import { AvatarManager } from "@/components/student/avatar-manager"
import { ProfileForm } from "@/components/student/profile-form"
import { StudentVerification } from "@/components/student/student-verification"
import { requireProfile } from "@/lib/auth"
import { signAvatar } from "@/lib/avatars"
import { getBranding } from "@/lib/branding"
import { formatDate } from "@/lib/datetime"
import { getDepartments, getPrograms } from "@/lib/departments"
import { createClient } from "@/lib/supabase/server"
import { getMyVerification } from "@/lib/verification"

export const metadata: Metadata = { title: "Profile — WUP Agent" }

export default async function ProfilePage() {
  const profile = await requireProfile()
  const db = await createClient()
  const [allDepartments, programs, verification, avatarUrl, { timezone }] = await Promise.all([
    getDepartments(),
    getPrograms(),
    getMyVerification(db, profile.id),
    signAvatar(db, profile.avatar_url),
    getBranding(),
  ])
  // Only published departments are offered; names are looked up across all of them.
  const departments = allDepartments.filter((d) => d.is_published).map(({ id, name }) => ({ id, name }))
  const departmentName = (id: string | null) => allDepartments.find((d) => d.id === id)?.name ?? null
  const programName = (id: string | null) => programs.find((p) => p.id === id)?.name ?? null

  const name = profile.full_name?.trim() || profile.email || "Account"
  const date = (iso: string | null) => (iso ? formatDate(iso, timezone, { month: "long", day: "numeric", year: "numeric" }) : "")
  // Department / program saved on the account earlier (kept in the database) only prefill a
  // first verification request. Self-registered users have intended_*; legacy accounts theirs.
  const profileDepartmentId = profile.intended_department_id ?? profile.department_id ?? ""
  const profileProgramId = profile.intended_department_id ? (profile.intended_program_id ?? "") : (profile.program_id ?? "")

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <PageHeader title="Profile" description="Manage your account details and student verification." />

      <section aria-labelledby="personal-heading" className="mt-8 rounded-xl border bg-background p-5 sm:p-6">
        <h2 id="personal-heading" className="text-lg font-semibold tracking-tight">Personal Information</h2>
        <div className="mt-5">
          <AvatarManager name={name} email={profile.email} avatarUrl={avatarUrl} />
        </div>
        <div className="mt-6 border-t pt-6">
          <ProfileForm values={{ full_name: profile.full_name ?? "" }} />
        </div>
      </section>

      <div className="mt-6">
        <StudentVerification
          verification={{ ...verification, departmentName: departmentName(verification.departmentId), programName: programName(verification.programId) }}
          formatDate={{ submittedAt: date(verification.submittedAt), verifiedAt: date(verification.verifiedAt), expiresAt: date(verification.expiresAt) }}
          departments={departments}
          programs={programs}
          profileDepartmentId={profileDepartmentId}
          profileProgramId={profileProgramId}
        />
      </div>
    </div>
  )
}
