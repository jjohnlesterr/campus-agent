"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { requireAdmin } from "@/lib/auth"
import { academicYearInText, chunkAcademicCalendar, type AcademicYear } from "@/lib/academic-year"
import { embedTexts, embeddingsAvailable, toVectorLiteral } from "@/lib/rag/embeddings"
import { createClient } from "@/lib/supabase/server"
import { detectMimeType, IMAGE_TYPES } from "@/lib/sources"

const idSchema = z.uuid()
const imagePath = z.string().regex(/^academic-year\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(png|jpg|webp)$/)
const refresh = () => revalidatePath("/admin/academic-year")
export type CalendarResult = { ok: true } | { ok: false; error: string }

export async function saveCalendar(input: { id: string; revision: number; content: string }): Promise<{ ok: true; calendar: AcademicYear } | { ok: false; error: string }> {
  await requireAdmin()
  const parsed = z.object({ id: idSchema, revision: z.number().int().nonnegative(), content: z.string().max(500000) }).safeParse(input)
  if (!parsed.success) return { ok: false, error: "Invalid calendar. Limit content to 500,000 characters." }
  const db = await createClient()
  const { data: year } = await db.from("academic_years").select("*").eq("id", input.id).eq("active", true).single()
  if (!year) return { ok: false, error: "The current calendar changed. Please refresh before saving." }
  const published = Boolean(input.content.trim())
  const chunks = published ? chunkAcademicCalendar(input.content, academicYearInText(input.content, year.label)) : []
  let vectors: number[][] | null = null
  if (chunks.length && embeddingsAvailable()) {
    // Embeddings are optional: keyword search covers the calendar, so a provider failure
    // saves the text without vectors instead of blocking the save.
    try { vectors = await embedTexts(chunks.map(c => c.content)) }
    catch (error) {
      console.warn("Academic calendar: embeddings skipped", error instanceof Error ? error.message : "unknown error")
      vectors = null
    }
  }
  const { error } = await db.rpc("save_academic_calendar", {
    year_id: input.id, expected_revision: input.revision, original_text: input.content, publish: published,
    chunks: chunks.map((c, i) => ({ ...c, embedding: vectors ? toVectorLiteral(vectors[i]) : null })),
  })
  if (error) return { ok: false, error: `Calendar could not be saved: ${error.message}` }
  refresh()
  return { ok: true, calendar: { ...year, content: input.content, published, revision: input.revision + 1,
    indexed_chunks: chunks.length, embedded_chunks: vectors ? chunks.length : 0, updated_at: new Date().toISOString() } }
}

export async function setCalendarImage(id: string, input: { filePath: string; fileSize: number }): Promise<CalendarResult> {
  await requireAdmin()
  if (!idSchema.safeParse(id).success || !imagePath.safeParse(input.filePath).success || !input.filePath.startsWith(`academic-year/${id}/`)) return { ok: false, error: "Invalid image path." }
  const db = await createClient()
  const { data: current } = await db.from("academic_years").select("image_path").eq("id", id).single()
  if (!current) return { ok: false, error: "Academic year not found." }
  const discard = async (error: string): Promise<CalendarResult> => { if (input.filePath !== current.image_path) await db.storage.from("documents").remove([input.filePath]); return { ok: false, error } }
  const { data: file } = await db.storage.from("documents").download(input.filePath)
  if (!file || file.size !== input.fileSize || file.size > 15 * 1024 * 1024 || !file.size) return discard("The image must be complete and under 15 MB.")
  const mime = detectMimeType(new Uint8Array(await file.slice(0, 16).arrayBuffer()))
  if (!mime || !(IMAGE_TYPES as readonly string[]).includes(mime)) return discard("Choose a PNG, JPG or WebP image.")
  const { error } = await db.from("academic_years").update({ image_path: input.filePath, image_updated_at: new Date().toISOString() }).eq("id", id)
  if (error) return discard("The image could not be saved. Please retry.")
  if (current.image_path && current.image_path !== input.filePath && imagePath.safeParse(current.image_path).success) await db.storage.from("documents").remove([current.image_path])
  refresh(); return { ok: true }
}

export async function removeCalendarImage(id: string): Promise<CalendarResult> {
  await requireAdmin()
  if (!idSchema.safeParse(id).success) return { ok: false, error: "Invalid academic year." }
  const db = await createClient()
  const { data: current } = await db.from("academic_years").select("image_path").eq("id", id).single()
  const { error } = await db.from("academic_years").update({ image_path: null, image_updated_at: new Date().toISOString() }).eq("id", id)
  if (error) return { ok: false, error: "The image could not be removed. Please retry." }
  if (current?.image_path && imagePath.safeParse(current.image_path).success) await db.storage.from("documents").remove([current.image_path])
  refresh(); return { ok: true }
}

export async function discardCalendarUpload(id: string, path: string) {
  await requireAdmin()
  if (!idSchema.safeParse(id).success || !imagePath.safeParse(path).success || !path.startsWith(`academic-year/${id}/`)) return
  const db = await createClient()
  const { data } = await db.from("academic_years").select("image_path").eq("id", id).single()
  if (data?.image_path !== path) await db.storage.from("documents").remove([path])
}
