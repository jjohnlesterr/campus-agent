// Student verification: shared labels and display helpers (pure, so they can be tested).

export type VerificationStatus = "pending" | "verified" | "rejected" | "revoked"

/** "none" = never requested; "unavailable" = the database update has not been applied yet. */
export type VerificationState = VerificationStatus | "none" | "unavailable"

export const VERIFICATION_LABELS: Record<VerificationState, string> = {
  none: "Not verified",
  pending: "Pending verification",
  verified: "Verified student",
  rejected: "Rejected",
  revoked: "Revoked",
  unavailable: "Unavailable",
}

/** j•••@school.edu — enough to recognize your own address, not enough to read someone else's. */
export function maskEmail(email: string | null) {
  if (!email) return null
  const at = email.indexOf("@")
  if (at < 1) return "•••"
  return `${email[0]}•••${email.slice(at)}`
}

/** ••••1234 — the last 4 characters only. */
export function maskStudentId(id: string | null) {
  if (!id) return null
  return id.length <= 4 ? "••••" : `••••${id.slice(-4)}`
}

/** Missing table/column/function: the migration that adds verification and pins is not applied yet. */
export function isMissingSchema(error: { code?: string | null } | null | undefined) {
  return !!error?.code && ["42P01", "42703", "42883", "PGRST202", "PGRST204", "PGRST205"].includes(error.code)
}

export const IDENTIFIER_REQUIRED_MESSAGE = "Please enter your WU-P email or Student ID number."

/** At least one identifier is required (either, or both). Same rule as the database. */
export function hasIdentifier(schoolEmail: string | null | undefined, studentId: string | null | undefined) {
  return Boolean(schoolEmail?.trim() || studentId?.trim())
}
