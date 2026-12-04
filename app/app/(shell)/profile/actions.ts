"use server"

import { randomUUID } from "node:crypto"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { requireProfile } from "@/lib/auth"
import { AVATAR_BUCKET, processAvatar } from "@/lib/avatars"
import { type FormState, toFieldErrors } from "@/lib/forms"
import { createClient } from "@/lib/supabase/server"
import type { DbClient } from "@/lib/supabase/types"
import { IDENTIFIER_REQUIRED_MESSAGE, hasIdentifier, isMissingSchema } from "@/lib/verification-format"

export type ProfileFormState = (NonNullable<FormState> & { saved?: boolean }) | undefined

const profileSchema = z.object({
  full_name: z.string().trim().min(2, "Enter your full name.").max(120, "Use 120 characters or fewer."),
})

/**
 * The department must be published, and the program must belong to it. Returns field
 * errors, or null when the pair is valid.
 */
async function checkDepartmentProgram(
  db: DbClient,
  departmentId: string | null | undefined,
  programId: string | null | undefined,
): Promise<Record<string, string> | null> {
  if (departmentId) {
    const { data: department } = await db.from("departments").select("id, is_published").eq("id", departmentId).maybeSingle()
    if (!department || !department.is_published) {
      return { department_id: "Choose a department from the list." }
    }
  }
  if (programId) {
    const { data: program } = await db.from("programs").select("id").eq("id", programId).eq("department_id", departmentId ?? "").maybeSingle()
    if (!program) return { program_id: "Choose a program offered by the selected department." }
  }
  return null
}

/**
 * Updates the signed-in user's own name. Runs with their session: column grants allow only
 * profile fields, and RLS only their row. Only full_name is written, so saved department /
 * program values, role, email and student verification are never changed here; enrollment
 * details are submitted through Student Verification and approved by an administrator.
 */
export async function updateProfile(_prev: ProfileFormState, formData: FormData): Promise<ProfileFormState> {
  const profile = await requireProfile()
  const parsed = profileSchema.safeParse({ full_name: formData.get("full_name") ?? "" })
  if (!parsed.success) return { fieldErrors: toFieldErrors(parsed.error) }

  const supabase = await createClient()
  const { error } = await supabase.from("profiles").update({ full_name: parsed.data.full_name }).eq("id", profile.id)
  if (error) {
    console.error("updateProfile failed", error.code)
    return { error: "Your profile could not be saved. Please try again." }
  }

  revalidatePath("/app", "layout")
  return { saved: true }
}

// ---------- Profile picture ----------

export type AvatarResult = { ok: true; message: string } | { ok: false; error: string }

const AVATAR_UNAVAILABLE = "Profile pictures will be available once the latest database update is applied."

/** True for errors meaning the avatars bucket, its policies or the column grant are not set up yet. */
function avatarsNotSetUp(error: { code?: string | null; message?: string | null } | null) {
  if (!error) return false
  return isMissingSchema(error) || error.code === "42501" || /bucket not found/i.test(error.message ?? "")
}

/** Deletes one of the user's own stored pictures. Never touches anything outside their folder. */
async function removeStoredAvatar(db: DbClient, userId: string, path: string | null | undefined) {
  if (!path || !path.startsWith(`${userId}/`)) return
  const { error } = await db.storage.from(AVATAR_BUCKET).remove([path])
  if (error) console.error("removeStoredAvatar failed", error.message)
}

/**
 * Uploads or replaces the signed-in user's profile picture. The server checks the file's
 * size and real format, then re-encodes it (square, at most 512×512, WebP, no metadata)
 * before storing it in the user's own folder of the private avatars bucket. The previous
 * picture is deleted only after the new one is saved.
 */
export async function uploadAvatar(formData: FormData): Promise<AvatarResult> {
  const profile = await requireProfile()
  const file = formData.get("avatar")
  if (!(file instanceof File)) return { ok: false, error: "Choose an image to upload." }

  const processed = await processAvatar(new Uint8Array(await file.arrayBuffer()))
  if (!processed.ok) return processed

  const supabase = await createClient()
  // A random name: nothing about the user (beyond their account id folder) is in the path.
  const path = `${profile.id}/${randomUUID()}.webp`
  const { error: uploadError } = await supabase.storage
    .from(AVATAR_BUCKET)
    .upload(path, processed.data, { contentType: "image/webp", upsert: false, cacheControl: "3600" })
  if (uploadError) {
    if (avatarsNotSetUp({ message: uploadError.message })) return { ok: false, error: AVATAR_UNAVAILABLE }
    console.error("uploadAvatar: upload failed", uploadError.message)
    return { ok: false, error: "Your photo could not be uploaded. Please try again." }
  }

  const { error } = await supabase.from("profiles").update({ avatar_url: path }).eq("id", profile.id)
  if (error) {
    await removeStoredAvatar(supabase, profile.id, path)
    if (avatarsNotSetUp(error)) return { ok: false, error: AVATAR_UNAVAILABLE }
    console.error("uploadAvatar: profile update failed", error.code)
    return { ok: false, error: "Your photo could not be saved. Please try again." }
  }

  await removeStoredAvatar(supabase, profile.id, profile.avatar_url)
  revalidatePath("/app", "layout")
  return { ok: true, message: profile.avatar_url ? "Profile photo updated." : "Profile photo added." }
}

/** Removes the signed-in user's profile picture; their initials are shown instead. */
export async function removeAvatar(): Promise<AvatarResult> {
  const profile = await requireProfile()
  if (!profile.avatar_url) return { ok: true, message: "Profile photo removed." }

  const supabase = await createClient()
  const { error } = await supabase.from("profiles").update({ avatar_url: null }).eq("id", profile.id)
  if (error) {
    if (avatarsNotSetUp(error)) return { ok: false, error: AVATAR_UNAVAILABLE }
    console.error("removeAvatar failed", error.code)
    return { ok: false, error: "Your photo could not be removed. Please try again." }
  }
  await removeStoredAvatar(supabase, profile.id, profile.avatar_url)
  revalidatePath("/app", "layout")
  return { ok: true, message: "Profile photo removed." }
}

// ---------- Student verification ----------

type VerificationField = "school_email" | "student_id" | "department_id" | "program_id" | "identifiers"
export type VerificationFormState = { error?: string; fieldErrors?: Partial<Record<VerificationField, string>>; submitted?: boolean } | undefined

// Format checks only: the university's email domain and student ID format are not
// confirmed, so none is assumed. The database repeats these checks.
const verificationSchema = z
  .object({
    department_id: z.uuid("Choose your department."),
    program_id: z.uuid("Choose your program."),
    school_email: z.union([z.literal(""), z.email("Enter a valid WU-P email address.").max(254)]),
    student_id: z.union([z.literal(""), z.string().regex(/^[A-Za-z0-9-]{3,40}$/, "Use 3–40 letters, numbers or dashes.")]),
  })
  // At least one identifier: WU-P email, Student ID number, or both. The database repeats this.
  .refine((v) => hasIdentifier(v.school_email, v.student_id), { path: ["identifiers"], message: IDENTIFIER_REQUIRED_MESSAGE })

// Messages raised by request_student_verification() for the user; anything else is generic.
const USER_FACING_CODES = new Set(["22023", "23505", "42501", "P0001"])

/**
 * Requests manual student verification for the signed-in user. Always creates a *pending*
 * request: it grants nothing until an administrator approves it. The database function
 * validates again (including that the program belongs to the department), prevents
 * duplicate pending requests and identifiers already claimed by another account, and is
 * the only way users can write verification records.
 */
export async function requestStudentVerification(_prev: VerificationFormState, formData: FormData): Promise<VerificationFormState> {
  await requireProfile()
  const parsed = verificationSchema.safeParse({
    department_id: String(formData.get("department_id") ?? ""),
    program_id: String(formData.get("program_id") ?? ""),
    school_email: String(formData.get("school_email") ?? "").trim(),
    student_id: String(formData.get("student_id") ?? "").trim(),
  })
  if (!parsed.success) {
    const fieldErrors: NonNullable<VerificationFormState>["fieldErrors"] = {}
    for (const issue of parsed.error.issues) {
      const key = issue.path[0]
      if ((key === "school_email" || key === "student_id" || key === "department_id" || key === "program_id" || key === "identifiers") && !fieldErrors[key]) fieldErrors[key] = issue.message
    }
    return { fieldErrors }
  }

  const supabase = await createClient()
  const invalid = await checkDepartmentProgram(supabase, parsed.data.department_id, parsed.data.program_id)
  if (invalid) return { fieldErrors: invalid }

  const { error } = await supabase.rpc("request_student_verification", {
    p_school_email: parsed.data.school_email || null,
    p_student_id: parsed.data.student_id || null,
    p_department_id: parsed.data.department_id,
    p_program_id: parsed.data.program_id,
  })
  if (error) {
    if (isMissingSchema(error)) return { error: "Student verification will be available once the latest database update is applied." }
    if (error.code && USER_FACING_CODES.has(error.code)) return { error: error.message }
    console.error("requestStudentVerification failed", error.code)
    return { error: "Your request could not be submitted. Please try again." }
  }

  revalidatePath("/app/profile")
  revalidatePath("/admin/users")
  revalidatePath("/admin")
  return { submitted: true }
}
