"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { requireAdmin } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"
import { isMissingSchema } from "@/lib/verification-format"

const reviewSchema = z
  .object({
    userId: z.uuid(),
    decision: z.enum(["verified", "rejected", "revoked"]),
    reason: z.string().trim().max(500, "Keep the reason under 500 characters.").optional(),
    // Optional end of the verified period, as YYYY-MM-DD (end of that day, Manila time).
    validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a valid date.").optional(),
    // Approving requires the admin to confirm they checked current enrollment.
    enrollmentConfirmed: z.boolean().optional(),
  })
  .refine((v) => v.decision === "verified" || !!v.reason, { path: ["reason"], message: "Enter a reason." })
  .refine((v) => v.decision !== "verified" || v.enrollmentConfirmed === true, {
    path: ["enrollmentConfirmed"],
    message: "Confirm that current enrollment was checked.",
  })

export type ReviewResult = { ok: true } | { ok: false; error: string }

const SUCCESS_PATHS = ["/admin/users", "/admin"]

/**
 * Approves or rejects a pending student verification request, or revokes an approved one.
 * Authorized twice: requireAdmin() here, and review_student_verification() checks the
 * caller is an admin in the database, records the reviewer and timestamps, requires a
 * reason to reject or revoke, and refuses any transition other than pending →
 * verified/rejected and verified → revoked.
 */
export async function reviewStudentVerification(input: z.input<typeof reviewSchema>): Promise<ReviewResult> {
  await requireAdmin()
  const parsed = reviewSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid request." }
  const { userId, decision, reason, validUntil } = parsed.data

  const supabase = await createClient()
  const { error } = await supabase.rpc("review_student_verification", {
    p_user_id: userId,
    p_decision: decision,
    p_reason: reason || null,
    p_expires_at: validUntil ? `${validUntil}T23:59:59+08:00` : null,
  })
  if (error) {
    if (isMissingSchema(error)) return { ok: false, error: "Student verification needs the latest database update." }
    // Messages raised by the function are written for administrators.
    if (error.code === "P0001" || error.code === "P0002" || error.code === "22023") return { ok: false, error: error.message }
    console.error("reviewStudentVerification failed", error.code)
    return { ok: false, error: "The decision could not be saved. Please try again." }
  }

  for (const path of SUCCESS_PATHS) revalidatePath(path)
  revalidatePath(`/admin/users/${userId}`)
  return { ok: true }
}
