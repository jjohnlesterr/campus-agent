import "server-only"

import type { DbClient } from "@/lib/supabase/types"
import { type VerificationState, isMissingSchema } from "@/lib/verification-format"

export type MyVerification = {
  state: VerificationState
  schoolEmail: string | null
  studentId: string | null
  /** The department and program submitted for verification (not the profile's). */
  departmentId: string | null
  programId: string | null
  rejectionReason: string | null
  submittedAt: string | null
  verifiedAt: string | null
  expiresAt: string | null
}

const EMPTY = {
  schoolEmail: null,
  studentId: null,
  departmentId: null,
  programId: null,
  rejectionReason: null,
  submittedAt: null,
  verifiedAt: null,
  expiresAt: null,
}

/**
 * The signed-in user's own verification record (RLS returns only theirs). Access decisions
 * never use this: the database checks verification on every query (private.is_verified_student).
 */
export async function getMyVerification(db: DbClient, userId: string): Promise<MyVerification> {
  const { data, error } = await db
    .from("student_verifications")
    .select("status, school_email, student_id, department_id, program_id, rejection_reason, submitted_at, verified_at, expires_at")
    .eq("user_id", userId)
    .maybeSingle()
  if (error) {
    if (!isMissingSchema(error)) console.error("getMyVerification failed", error.code)
    return { state: "unavailable", ...EMPTY }
  }
  if (!data) return { state: "none", ...EMPTY }
  // An approval past its end date no longer grants access; show it as needing renewal.
  const expired = data.status === "verified" && !!data.expires_at && new Date(data.expires_at) <= new Date()
  return {
    state: expired ? "revoked" : data.status,
    schoolEmail: data.school_email,
    studentId: data.student_id,
    departmentId: data.department_id,
    programId: data.program_id,
    rejectionReason: expired ? "Your verification period ended. Request verification again." : data.rejection_reason,
    submittedAt: data.submitted_at,
    verifiedAt: data.verified_at,
    expiresAt: data.expires_at,
  }
}
