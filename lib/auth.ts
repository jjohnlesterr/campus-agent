import "server-only"

import { redirect } from "next/navigation"
import { cache } from "react"

import type { Tables } from "@/lib/supabase/database.types"
import { createClient } from "@/lib/supabase/server"

export type Profile = Tables<"profiles">

export const CHANGE_PASSWORD_PATH = "/change-password"

// The only sign-in page. It is for administrators: the public site needs no account and has no
// link to it. (Served by app/(auth)/login through a rewrite in lib/supabase/proxy.ts, because
// everything under app/admin renders inside the protected admin layout.)
export const ADMIN_LOGIN_PATH = "/admin/login"

// Where each role lands after signing in. The role always comes from
// profiles.role in the database — never from the login form or the URL.
export function homePathFor(role: Profile["role"]) {
  return role === "admin" ? "/admin" : "/app"
}

/**
 * College / program used only to personalize (rank) results. Self-registered users
 * set an intended college; legacy admin-provisioned accounts fall back to theirs.
 */
export function personalDepartmentId(profile: Pick<Profile, "intended_department_id" | "department_id">) {
  return profile.intended_department_id ?? profile.department_id
}

export function personalProgramId(profile: Pick<Profile, "intended_program_id" | "program_id">) {
  return profile.intended_program_id ?? profile.program_id
}

/** Where a signed-in user should go next: set a password first (invited accounts), then home. */
export function nextPathFor(profile: Pick<Profile, "role" | "must_change_password">) {
  return profile.must_change_password ? CHANGE_PASSWORD_PATH : homePathFor(profile.role)
}

// The signed-in user's profile, or null when signed out. getClaims() verifies
// the session token; cache() dedupes the lookup within one request. A deactivated
// account counts as signed out (its Auth user is also banned, so it can't sign in again).
export const getCurrentProfile = cache(async (): Promise<Profile | null> => {
  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const userId = data?.claims.sub
  if (!userId) return null

  const { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .maybeSingle()
  return profile && !profile.deactivated_at ? profile : null
})

/**
 * Signed-in user with a usable account (the /app area). Signed-out visitors go back to the
 * public site, which needs no account; accounts that haven't set their password yet
 * (invited) go to /change-password.
 */
export async function requireProfile() {
  const profile = await getCurrentProfile()
  if (!profile) redirect("/")
  if (profile.must_change_password) redirect(CHANGE_PASSWORD_PATH)
  return profile
}

/**
 * Administrator only. Signed-out visitors go to the admin sign-in page; a signed-in account
 * without the admin role (from profiles.role, never from the client) is turned away there too.
 */
export async function requireAdmin() {
  const profile = await getCurrentProfile()
  if (!profile) redirect(ADMIN_LOGIN_PATH)
  if (profile.must_change_password) redirect(CHANGE_PASSWORD_PATH)
  if (profile.role !== "admin") redirect(`${ADMIN_LOGIN_PATH}?error=forbidden`)
  return profile
}
