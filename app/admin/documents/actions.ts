"use server"

import { randomUUID } from "node:crypto"
import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { z } from "zod"

import { requireAdmin } from "@/lib/auth"
import { type AnalysisResult, analyzeSource } from "@/lib/knowledge/analyze"
import { areaForAccess, areaHref } from "@/lib/knowledge/areas"
import { getCollection, resolveAreaCollection } from "@/lib/knowledge/collection-area"
import type { KnowledgeAccess } from "@/lib/knowledge-access"
import { nextSourcePosition } from "@/lib/knowledge/source-order"
import { IMAGE_TYPES, MANUAL_FILE_NAME, MAX_SOURCE_BYTES, MAX_TEXT_SOURCE_CHARS, PDF, TEXT, UPLOAD_SOURCE_TYPES, type UploadSourceType, acceptedMimeTypes, collectionSourceType, detectMimeType, isReferenceOnly } from "@/lib/sources"
import { createClient } from "@/lib/supabase/server"

// A new source takes its collection's knowledge area access (Visitor Information: public,
// Enrolled Student Information: restricted); the database enforces the same. Sources outside
// a classified collection (legacy) start restricted until an admin reviews them.
const NEW_SOURCE_VISIBILITY: KnowledgeAccess = "authenticated"
const uploadPathSchema =z.string().regex(/^sources\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|png|jpg|webp)$/, "Invalid upload path.")

const fileSchema = z.object({
  filePath: uploadPathSchema,
  fileName: z.string().trim().min(1).max(255),
  fileSize: z.number().int().positive().max(MAX_SOURCE_BYTES, "Files can be up to 25 MB."),
})

const registerSchema = fileSchema.extend({
  title: z.string().trim().min(2, "Enter a title.").max(200),
  // Admin metadata shown on cards and the source page; never used to answer students.
  description: z.string().trim().max(1000, "Keep the description under 1,000 characters.").default(""),
  // Knowledge Library source types (the campus map lives in Admin › Campus Map). Optional:
  // a collection whose name implies a type (e.g. Student Handbook) sets it instead.
  sourceType: z.enum(UPLOAD_SOURCE_TYPES).optional(),
  // The Knowledge Library collection it was uploaded into (null: Uncategorized).
  collectionId: z.uuid().nullable().default(null),
})

export type RegisterResult =
  | { ok: true; id: string; referenceOnly: boolean }
  | { ok: false; error: string; id?: string }

export type SourceActionResult = { ok: true } | { ok: false; error: string }

/** Recover an abandoned upload, but never remove a file referenced by a source. */
export async function discardUnregisteredSource(filePath: string) {
  await requireAdmin()
  if (!uploadPathSchema.safeParse(filePath).success) return false
  const supabase = await createClient()
  const { data, error } = await supabase.from("documents").select("id").eq("file_path", filePath).maybeSingle()
  if (error || data) return false
  const { error: removalError } = await supabase.storage.from("documents").remove([filePath])
  return !removalError
}

function revalidate(id?: string) {
  revalidatePath("/admin/knowledge")
  revalidatePath("/admin/knowledge/areas/[area]", "page")
  revalidatePath("/admin/knowledge/collections/[id]", "page")
  revalidatePath("/admin")
  revalidatePath("/admin/campus-map") // shows the newest Campus Map source
  revalidatePath("/app/map")
  revalidatePath("/app/guides")
  if (id) revalidatePath(`/admin/documents/${id}`)
}

/**
 * Reads the uploaded file's real type from its bytes (never the name or browser type).
 * New uploads are PDF only; `accepted` lets an older image source be replaced by an image.
 */
async function verifyUpload(supabase: Awaited<ReturnType<typeof createClient>>, filePath: string, fileSize: number, accepted: readonly string[] = acceptedMimeTypes()) {
  const { data: file, error } = await supabase.storage.from("documents").download(filePath)
  if (error || !file) return { ok: false as const, error: `The uploaded file could not be read: ${error?.message ?? "File not found"}.` }
  if (file.size === 0 || file.size > MAX_SOURCE_BYTES || file.size !== fileSize) {
    return { ok: false as const, error: "The stored file size is invalid or does not match the selected file. Choose a non-empty file up to 25 MB." }
  }
  const mimeType = detectMimeType(new Uint8Array(await file.slice(0, 16).arrayBuffer()))
  if (!mimeType || !accepted.includes(mimeType)) {
    return { ok: false as const, error: accepted.includes(PDF) ? "Only PDF files are supported." : "Replace an image source with another PNG, JPG/JPEG or WebP image." }
  }
  return { ok: true as const, mimeType, size: file.size }
}

/**
 * Called after the browser uploads the file to the private `documents` bucket.
 * Verifies the file is a real PDF and creates the source record. It stays Uploaded
 * until an admin chooses Analyze with AI.
 */
export async function registerSource(input: z.input<typeof registerSchema>): Promise<RegisterResult> {
  await requireAdmin()
  const parsed = registerSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid upload." }
  const { title, description, collectionId, filePath, fileName, fileSize } = parsed.data

  const supabase = await createClient()
  let collectionType: UploadSourceType | null = null
  let visibility = NEW_SOURCE_VISIBILITY
  if (collectionId) {
    const { data: collection, error: collectionError } = await getCollection(supabase, collectionId)
    if (collectionError || !collection) return { ok: false, error: "The category could not be found. Refresh the page and try again." }
    collectionType = collectionSourceType(collection.name)
    visibility = collection.access_area ?? NEW_SOURCE_VISIBILITY
  }
  const sourceType = collectionType ?? parsed.data.sourceType
  if (!sourceType) return { ok: false, error: "Choose a source type." }

  const { data: existing, error: lookupError } = await supabase.from("documents").select("id").eq("file_path", filePath).maybeSingle()
  if (lookupError) return { ok: false, error: "The source could not be checked. Please try again." }
  if (existing) return { ok: false, id: existing.id, error: "This upload already has a source record. Check the Knowledge Library before retrying." }
  const discard = async (error: string): Promise<RegisterResult> => {
    const removed = await discardUnregisteredSource(filePath)
    return { ok: false, error: removed ? error : `${error} The file may still be in storage; ask an administrator to check abandoned uploads.` }
  }

  const verified = await verifyUpload(supabase, filePath, fileSize)
  if (!verified.ok) return discard(verified.error)

  const referenceOnly = isReferenceOnly(sourceType, verified.mimeType)
  const { data: doc, error } = await supabase
    .from("documents")
    .insert({
      title,
      description: description || null,
      visibility,
      collection_id: collectionId,
      // A new source goes to the end of its collection.
      sort_order: await nextSourcePosition(supabase, collectionId),
      document_type: sourceType,
      file_path: filePath,
      file_name: fileName,
      mime_type: verified.mimeType,
      file_size: verified.size,
      // Images and campus maps are reference files, Ready to view right away. Other PDFs wait for Analyze with AI.
      status: referenceOnly ? "ready" : "uploaded",
    })
    .select("id")
    .single()
  if (error || !doc) return discard(`The source record could not be saved: ${error?.message ?? "No record was returned"}.`)

  revalidate()
  return { ok: true, id: doc.id, referenceOnly }
}

const textSourceSchema = z.object({
  title: z.string().trim().min(2, "Enter a title (at least 2 characters).").max(200, "Use 200 characters or fewer for the title."),
  description: z.string().trim().max(1000, "Keep the description under 1,000 characters."),
  content: z.string().trim().min(10, "Add the reliable text (at least 10 characters).").max(MAX_TEXT_SOURCE_CHARS, "Keep the text under 200,000 characters."),
  referenceLabel: z.string().trim().max(300, "Use 300 characters or fewer for the reference."),
  sourceUrl: z.union([z.literal(""), z.url({ protocol: /^https?$/, error: "Enter a full link starting with https://." }).max(2000)]),
  // Knowledge Library collection it is created in ("" = Uncategorized).
  collectionId: z.union([z.uuid(), z.literal("")]),
  // Save as Draft, or save and Organize with AI right away.
  intent: z.enum(["draft", "organize"]),
})
export type TextSourceState = { error?: string; values?: Record<string, string> }

type TextDocument = {
  title: string
  description: string
  content: string
  referenceLabel: string
  sourceUrl: string
  collectionId: string | null
  documentType: UploadSourceType
  visibility: KnowledgeAccess
  filePath: string
  /** Manual information only: the reserved file name and Ready status (no source text to process). */
  manual?: boolean
}

/**
 * Stores admin-written text unchanged as a plain-text file (the source of truth) and creates
 * its document record (Uploaded; nothing is analyzed or published). If the record cannot be
 * saved, the file is removed again, so a failure leaves nothing behind.
 */
async function saveTextDocument(supabase: Awaited<ReturnType<typeof createClient>>, text: TextDocument): Promise<{ id: string } | { error: string }> {
  const file = new Blob([text.content], { type: TEXT })
  const { error: uploadError } = await supabase.storage.from("documents").upload(text.filePath, file, { contentType: TEXT, upsert: false })
  if (uploadError) return { error: "The text could not be saved. Please try again." }

  const { data: doc, error } = await supabase.from("documents").insert({
    title: text.title,
    description: text.description || null,
    visibility: text.visibility,
    collection_id: text.collectionId,
    sort_order: await nextSourcePosition(supabase, text.collectionId),
    document_type: text.documentType,
    file_path: text.filePath,
    file_name: text.manual ? MANUAL_FILE_NAME : `${text.title.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 80) || "text-source"}.txt`,
    mime_type: TEXT,
    file_size: file.size,
    reference_label: text.referenceLabel || null,
    source_url: text.sourceUrl || null,
    // Manual information has nothing to extract: it is Ready, and its sections are its content.
    status: text.manual ? "ready" : "uploaded",
  }).select("id").single()
  if (error || !doc) {
    await supabase.storage.from("documents").remove([text.filePath])
    return { error: "The information could not be saved. Please try again." }
  }
  return { id: doc.id }
}

/**
 * Create text source: verified text written or pasted by an admin, saved as a source in
 * the collection. The text is stored unchanged as a plain-text file (the source of truth),
 * so it is analyzed like a PDF: Organize with AI creates Draft sections for review.
 * Nothing is published.
 */
export async function createTextSource(_previous: TextSourceState, formData: FormData): Promise<TextSourceState> {
  await requireAdmin()
  const raw = Object.fromEntries(["title", "description", "content", "referenceLabel", "sourceUrl", "collectionId", "intent"].map((key) => [key, String(formData.get(key) ?? "")]))
  const parsed = textSourceSchema.safeParse(raw)
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the source fields.", values: raw }
  const { title, description, content, referenceLabel, sourceUrl, collectionId, intent } = parsed.data

  const supabase = await createClient()
  let documentType: UploadSourceType = "other"
  let visibility = NEW_SOURCE_VISIBILITY
  if (collectionId) {
    const { data: collection, error } = await getCollection(supabase, collectionId)
    if (error || !collection) return { error: "The category could not be found. Go back to the Knowledge Library and try again.", values: raw }
    documentType = collectionSourceType(collection.name) ?? "other"
    visibility = collection.access_area ?? NEW_SOURCE_VISIBILITY
  }

  const saved = await saveTextDocument(supabase, { title, description, content, referenceLabel, sourceUrl, collectionId: collectionId || null, documentType, visibility, filePath: `sources/${randomUUID()}.txt` })
  if ("error" in saved) return { error: saved.error, values: raw }
  const doc = { id: saved.id }

  // Organize with AI now; any problem is shown on the source page, where it can be retried.
  if (intent === "organize") await analyzeDocument(doc.id)
  revalidate(doc.id)
  redirect(`/admin/documents/${doc.id}`)
}

// Add information: one form per knowledge area (title, optional description, and either a
// PDF or written text). Administrators never pick a category or document type: the area's
// internal category is resolved here, and new information uses the general "other" type
// (processing and search do not depend on it). Access comes from the area. Nothing is
// analyzed or published until an administrator chooses to.

const informationAreaSchema = z.enum(["public", "authenticated"], "Choose a knowledge area.")
const INFORMATION_TYPE: UploadSourceType = "other"
export type InformationResult = { ok: true; id: string } | { ok: false; error: string }

async function areaCollection(supabase: Awaited<ReturnType<typeof createClient>>, area: KnowledgeAccess) {
  const info = areaForAccess(area)
  return info ? resolveAreaCollection(supabase, info.access, info.name) : { error: "Choose a knowledge area." }
}

/** PDF: called after the browser uploads the file. Removes the file again if anything fails. */
export async function registerInformation(input: Omit<z.input<typeof registerSchema>, "collectionId" | "sourceType"> & { area: KnowledgeAccess }): Promise<RegisterResult> {
  await requireAdmin()
  const area = informationAreaSchema.safeParse(input.area)
  const path = uploadPathSchema.safeParse(input.filePath)
  if (!area.success || !path.success) {
    if (path.success) await discardUnregisteredSource(path.data)
    return { ok: false, error: area.success ? "Invalid upload." : "Choose a knowledge area." }
  }
  const supabase = await createClient()
  const collection = await areaCollection(supabase, area.data)
  if ("error" in collection) {
    await discardUnregisteredSource(path.data)
    return { ok: false, error: collection.error }
  }
  return registerSource({ ...input, collectionId: collection.id, sourceType: INFORMATION_TYPE })
}

const textInformationSchema = z.object({
  area: informationAreaSchema,
  // Generated once per open form: a repeated submission resolves to the same document.
  requestId: z.uuid(),
  title: textSourceSchema.shape.title,
  description: textSourceSchema.shape.description,
  content: z.string().trim().min(10, "Add the information text (at least 10 characters).").max(MAX_TEXT_SOURCE_CHARS, "Keep the text under 200,000 characters."),
  referenceLabel: textSourceSchema.shape.referenceLabel,
  sourceUrl: textSourceSchema.shape.sourceUrl,
})

/** Written text: saved as a text document in the area, ready for Organize. */
export async function addTextInformation(input: z.input<typeof textInformationSchema>): Promise<InformationResult> {
  await requireAdmin()
  const parsed = textInformationSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the information fields." }
  const { area, requestId, ...text } = parsed.data
  const supabase = await createClient()
  const filePath = `sources/${requestId}.txt`
  const existing = async () => (await supabase.from("documents").select("id").eq("file_path", filePath).maybeSingle()).data
  const already = await existing()
  if (already) return { ok: true, id: already.id }

  const collection = await areaCollection(supabase, area)
  if ("error" in collection) return { ok: false, error: collection.error }
  const saved = await saveTextDocument(supabase, { ...text, collectionId: collection.id, documentType: INFORMATION_TYPE, visibility: area, filePath })
  if ("error" in saved) {
    // A concurrent duplicate submission may have saved it first.
    const winner = await existing()
    return winner ? { ok: true, id: winner.id } : { ok: false, error: saved.error }
  }
  revalidate(saved.id)
  return { ok: true, id: saved.id }
}

const manualInformationSchema = z.object({
  area: informationAreaSchema,
  // Generated once per open form: a repeated submission resolves to the same entry.
  requestId: z.uuid(),
  title: textSourceSchema.shape.title,
  description: textSourceSchema.shape.description,
})

/**
 * Manual information without a file: an entry (title, optional description) in the area whose
 * knowledge sections the administrator writes in the rich text editor. No AI is involved.
 */
export async function addManualInformation(input: z.input<typeof manualInformationSchema>): Promise<InformationResult> {
  await requireAdmin()
  const parsed = manualInformationSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the information fields." }
  const { area, requestId, title, description } = parsed.data
  const supabase = await createClient()
  const filePath = "sources/" + requestId + ".txt"
  const existing = async () => (await supabase.from("documents").select("id").eq("file_path", filePath).maybeSingle()).data
  const already = await existing()
  if (already) return { ok: true, id: already.id }

  const collection = await areaCollection(supabase, area)
  if ("error" in collection) return { ok: false, error: collection.error }
  const record = [title, description].filter(Boolean).join("\n\n")
  const saved = await saveTextDocument(supabase, { title, description, content: record, referenceLabel: "", sourceUrl: "", collectionId: collection.id, documentType: INFORMATION_TYPE, visibility: area, filePath, manual: true })
  if ("error" in saved) {
    const winner = await existing()
    return winner ? { ok: true, id: winner.id } : { ok: false, error: saved.error }
  }
  revalidate(saved.id)
  return { ok: true, id: saved.id }
}

/**
 * Analyze with AI: extracts the PDF or text source, adds new topics as Draft sections
 * and an admin-only overview. Never publishes and never changes existing sections.
 */
export async function analyzeDocument(id: string): Promise<AnalysisResult> {
  await requireAdmin()
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Invalid source." }
  const supabase = await createClient()
  let result: AnalysisResult
  try {
    result = await analyzeSource(supabase, id)
  } catch {
    const message = "Analysis was interrupted. Existing sections were not changed; try again."
    await supabase.from("documents").update({ status: "failed", processing_error: message }).eq("id", id).eq("status", "processing")
    result = { ok: false, error: message }
  }
  revalidate(id)
  return result
}

/**
 * Replaces a source's file. Existing sections and their Published content stay as
 * they are; a replaced PDF returns to Uploaded until it is analyzed again.
 */
export async function replaceSourceFile(id: string, input: z.input<typeof fileSchema>): Promise<SourceActionResult> {
  await requireAdmin()
  const parsed = fileSchema.safeParse(input)
  if (!z.uuid().safeParse(id).success || !parsed.success) return { ok: false, error: parsed.error?.issues[0]?.message ?? "Invalid upload." }
  const { filePath, fileName, fileSize } = parsed.data
  const supabase = await createClient()
  const { data: doc, error: docError } = await supabase.from("documents").select("file_path, mime_type, document_type, status").eq("id", id).single()
  if (docError || !doc) return { ok: false, error: "The source could not be loaded." }
  const discard = async (error: string): Promise<SourceActionResult> => {
    await discardUnregisteredSource(filePath)
    return { ok: false, error }
  }
  if (doc.status === "processing") return discard("This source is being analyzed. Try again when analysis finishes.")
  if (doc.status === "archived") return discard("Restore this source before replacing its file.")
  if (doc.mime_type === TEXT) return discard("A text source has no uploaded file to replace.")

  // A PDF is replaced by a PDF; an older image source keeps accepting images.
  const verified = await verifyUpload(supabase, filePath, fileSize, doc.mime_type === PDF ? [PDF] : IMAGE_TYPES)
  if (!verified.ok) return discard(verified.error)

  const { error } = await supabase.from("documents").update({
    file_path: filePath,
    file_name: fileName,
    mime_type: verified.mimeType,
    file_size: verified.size,
    status: isReferenceOnly(doc.document_type, verified.mimeType) ? "ready" : "uploaded",
    processing_error: null,
  }).eq("id", id)
  if (error) return discard("The source could not be updated. The previous file is unchanged.")

  await supabase.storage.from("documents").remove([doc.file_path])
  revalidate(id)
  return { ok: true }
}

/**
 * Archives a source and its sections, so none of them are used by Campus Agent
 * or shown to students. Section content is kept.
 */
export async function archiveDocument(id: string): Promise<SourceActionResult> {
  await requireAdmin()
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Invalid source." }
  const supabase = await createClient()
  const { error: sectionError } = await supabase.from("guidelines").update({ status: "archived" }).eq("source_document_id", id).neq("status", "archived")
  if (sectionError) return { ok: false, error: "The sections could not be archived. Nothing was changed." }
  const { error } = await supabase.from("documents").update({ status: "archived" }).eq("id", id)
  revalidate(id)
  return error ? { ok: false, error: "The sections were archived, but the source could not be. Try again." } : { ok: true }
}

/** Restores an archived source. Its sections stay Archived until an admin restores them. */
export async function restoreDocument(id: string): Promise<SourceActionResult> {
  await requireAdmin()
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Invalid source." }
  const supabase = await createClient()
  const [{ data: doc }, { count }] = await Promise.all([
    supabase.from("documents").select("document_type, mime_type").eq("id", id).single(),
    supabase.from("document_chunks").select("id", { count: "exact", head: true }).eq("document_id", id),
  ])
  if (!doc) return { ok: false, error: "The source could not be loaded." }
  const ready = isReferenceOnly(doc.document_type, doc.mime_type) || (count ?? 0) > 0
  const { error } = await supabase.from("documents").update({ status: ready ? "ready" : "uploaded" }).eq("id", id).eq("status", "archived")
  revalidate(id)
  return error ? { ok: false, error: "The source could not be restored." } : { ok: true }
}

/**
 * Deletes a source only when none of its sections are Published. Its Draft and
 * Archived sections are deleted with it.
 */
export async function deleteDocument(id: string): Promise<SourceActionResult> {
  await requireAdmin()
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Invalid source." }
  const supabase = await createClient()
  const [{ data: doc }, { count, error: countError }] = await Promise.all([
    supabase.from("documents").select("file_path, collection_id").eq("id", id).single(),
    supabase.from("guidelines").select("id", { count: "exact", head: true }).eq("source_document_id", id).eq("status", "published"),
  ])
  if (!doc || countError) return { ok: false, error: "The source could not be checked. Nothing was deleted." }
  const area = doc.collection_id ? (await getCollection(supabase, doc.collection_id)).data?.access_area ?? null : null
  if ((count ?? 0) > 0) return { ok: false, error: "Unpublish or archive this document's Published sections before deleting it." }
  const { error: sectionError } = await supabase.from("guidelines").delete().eq("source_document_id", id).neq("status", "published")
  if (sectionError) return { ok: false, error: "The source's sections could not be deleted. Nothing else was changed." }
  // Remove the record first: if that fails, the file stays and nothing is left broken.
  const { error } = await supabase.from("documents").delete().eq("id", id) // extracted text cascades
  if (error) return { ok: false, error: "The source could not be deleted." }
  await supabase.storage.from("documents").remove([doc.file_path])
  revalidate()
  // Back to the knowledge area it was in.
  redirect(areaHref(area))
}

const detailsSchema = z.object({
  title: z.string().trim().min(2, "Enter a title (at least 2 characters).").max(200, "Keep the title under 200 characters."),
  description: z.string().trim().max(1000, "Keep the description under 1,000 characters."),
})

/**
 * Renames a source and updates its admin description. Metadata only: the file, its
 * analysis, its sections (and their status, pages and citations) are not touched.
 * Citations name the source by its current title, so they show the new title.
 */
export async function updateSourceDetails(id: string, input: z.input<typeof detailsSchema>): Promise<SourceActionResult> {
  await requireAdmin()
  const parsed = detailsSchema.safeParse(input)
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Invalid source." }
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the source details." }
  const { title, description } = parsed.data
  const supabase = await createClient()
  const { data, error } = await supabase.from("documents").update({ title, description: description || null }).eq("id", id).select("id").maybeSingle()
  if (error) return { ok: false, error: "The source details could not be saved. Please try again." }
  if (!data) return { ok: false, error: "This source no longer exists. Refresh the page." }
  revalidate(id)
  return { ok: true }
}

const accessSchema = z.object({ id: z.uuid(), visibility: z.enum(["public", "authenticated"]), confirmPublic: z.boolean().default(false) })

/**
 * Sets the access classification (Public / Enrolled Students) of a legacy source, one not in
 * a knowledge area, and applies it to all of its sections. Sources in a knowledge area take
 * the area's access and are refused here (and by the database). Making a source Public needs
 * the admin's explicit confirmation. Admin only. Publication status is not changed.
 */
export async function setSourceAccess(input: { id: string; visibility: KnowledgeAccess; confirmPublic?: boolean }): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireAdmin()
  const parsed = accessSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: "Choose who can access this source." }
  const { id, visibility, confirmPublic } = parsed.data
  if (visibility === "public" && !confirmPublic) return { ok: false, error: "Confirm that this information is approved for the public." }

  const supabase = await createClient()
  const { data: current, error: currentError } = await supabase.from("documents").select("collection_id").eq("id", id).maybeSingle()
  if (currentError || !current) return { ok: false, error: "This source no longer exists. Refresh the page." }
  if (current.collection_id) {
    const { data: collection } = await getCollection(supabase, current.collection_id)
    if (collection?.access_area) return { ok: false, error: "This document's access is set by its knowledge area. Move it to another category in that area to change it." }
  }
  const { data, error } = await supabase.from("documents").update({ visibility }).eq("id", id).select("id").maybeSingle()
  if (error || !data) {
    if (error) console.error("setSourceAccess failed", error.code)
    return { ok: false, error: "Access could not be updated. Please try again." }
  }
  const { error: sectionError } = await supabase.from("guidelines").update({ visibility }).eq("source_document_id", id)
  if (sectionError) {
    console.error("setSourceAccess sections failed", sectionError.code)
    return { ok: false, error: "The source was updated, but its sections could not be. Please try again." }
  }

  revalidatePath(`/admin/documents/${id}`)
  revalidatePath("/admin/knowledge", "layout")
  return { ok: true }
}
