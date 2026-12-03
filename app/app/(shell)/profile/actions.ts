"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { requireProfile } from "@/lib/auth"
import { type FormState, optionalUuid, toFieldErrors } from "@/lib/forms"
import { createClient } from "@/lib/supabase/server"
import { USER_TYPE_VALUES } from "@/lib/user-types"

export type ProfileFormState = (NonNullable<FormState> & { saved?: boolean }) | undefined

const profileSchema = z
  .object({
    full_name: z.string().trim().min(2, "Enter your full name.").max(120, "Use 120 characters or fewer."),
    user_type: z.enum(USER_TYPE_VALUES, "Choose Freshman or Visitor."),
    intended_department_id: optionalUuid,
    intended_program_id: optionalUuid,
  })
  .refine((v) => !v.intended_program_id || v.intended_department_id, { path: ["intended_program_id"], message: "Choose a college first." })

/**
 * Updates the signed-in user's own name, user type and intended college/program.
 * Runs with their session: column grants allow only these fields, and RLS only their row.
 * Role and email can never be changed here.
 */
export async function updateProfile(_prev: ProfileFormState, formData: FormData): Promise<ProfileFormState> {
  const profile = await requireProfile()
  const parsed = profileSchema.safeParse({
    full_name: formData.get("full_name") ?? "",
    user_type: formData.get("user_type") ?? "",
    intended_department_id: formData.get("intended_department_id") ?? "",
    intended_program_id: formData.get("intended_program_id") ?? "",
  })
  if (!parsed.success) return { fieldErrors: toFieldErrors(parsed.error) }

  const supabase = await createClient()
  if (parsed.data.intended_program_id) {
    const { data: program } = await supabase
      .from("programs")
      .select("id")
      .eq("id", parsed.data.intended_program_id)
      .eq("department_id", parsed.data.intended_department_id ?? "")
      .maybeSingle()
    if (!program) return { fieldErrors: { intended_program_id: "Choose a program from the selected college." } }
  }

  const { error } = await supabase.from("profiles").update(parsed.data).eq("id", profile.id)
  if (error) {
    console.error("updateProfile failed", error.code)
    return { error: "Your profile could not be saved. Please try again." }
  }

  revalidatePath("/app", "layout")
  return { saved: true }
}

export type VerificationFormState = { error?: string; fieldErrors?: Partial<Record<"school_email" | "student_id", string>>; submitted?: boolean } | undefined

// Format checks only: the university's email domain and student ID format are not
// confirmed, so none is assumed. The database repeats these checks.
const verificationSchema = z
  .object({
    school_email: z.union([z.literal(""), z.email("Enter a valid school email address.").max(254)]),
    student_id: z.union([z.literal(""), z.string().regex(/^[A-Za-z0-9-]{3,40}$/, "Use 3–40 letters, numbers or dashes.")]),
  })
  .refine((v) => v.school_email || v.student_id, { path: ["school_email"], message: "Enter your school email or your student ID." })

// Messages raised by request_student_verification() for the user; anything else is generic.
const USER_FACING_CODES = new Set(["22023", "23505", "42501", "P0001"])

/**
 * Requests manual student verification for the signed-in user. Always creates a *pending*
 * request: it grants nothing until an administrator approves it. The database function
 * validates again, prevents duplicate pending requests and identifiers already claimed by
 * another account, and is the only way users can write verification records.
 */
export async function requestStudentVerification(_prev: VerificationFormState, formData: FormData): Promise<VerificationFormState> {
  await requireProfile()
  const parsed = verificationSchema.safeParse({
    school_email: String(formData.get("school_email") ?? "").trim(),
    student_id: String(formData.get("student_id") ?? "").trim(),
  })
  if (!parsed.success) {
    const fieldErrors: NonNullable<VerificationFormState>["fieldErrors"] = {}
    for (const issue of parsed.error.issues) {
      const key = issue.path[0]
      if ((key === "school_email" || key === "student_id") && !fieldErrors[key]) fieldErrors[key] = issue.message
    }
    return { fieldErrors }
  }

  const supabase = await createClient()
  const { error } = await supabase.rpc("request_student_verification", {
    p_school_email: parsed.data.school_email || null,
    p_student_id: parsed.data.student_id || null,
  })
  if (error) {
    if (error.code && USER_FACING_CODES.has(error.code)) return { error: error.message }
    console.error("requestStudentVerification failed", error.code)
    return { error: "Your request could not be submitted. Please try again." }
  }

  revalidatePath("/app/profile")
  return { submitted: true }
}
