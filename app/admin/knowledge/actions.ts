"use server"

import { randomUUID } from "node:crypto"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { requireAdmin } from "@/lib/auth"
import { getCollection } from "@/lib/knowledge/collection-area"
import { createClient } from "@/lib/supabase/server"
import { isRichContent, normalizeSectionContent, richToPlainText } from "@/lib/knowledge/rich-text"
import { namesOffice, readGuideReference, topicKey } from "@/lib/knowledge/topics"
import { ingestDocument } from "@/lib/rag/ingest"
import { PDF, isAnalyzable } from "@/lib/sources"

function revalidate(id?: string, documentId?: string | null) {
  for (const path of ["/admin/knowledge", "/admin", "/app/guides"]) revalidatePath(path)
  revalidatePath("/admin/knowledge/collections/[id]", "page")
  if (id) { revalidatePath(`/admin/knowledge/${id}`); revalidatePath(`/app/guides/${id}`) }
  if (documentId) revalidatePath(`/admin/documents/${documentId}`)
}

/** Short summary for School Guides when an entry has none: the start of its content. */
function excerpt(content: string) {
  const text = (isRichContent(content) ? richToPlainText(content) : content).replace(/\s+/g, " ").trim()
  return text.length > 300 ? `${text.slice(0, 297).trimEnd()}…` : text
}

const stepSchema = z.object({ title: z.string().trim().min(1).max(200), description: z.string().trim().max(4000) })
const editSchema = z.object({
  id: z.uuid(), updatedAt: z.iso.datetime({ offset: true }),
  title: z.string().trim().min(2, "Enter a title.").max(200),
  categoryId: z.uuid("Choose a category."),
  description: z.string().trim().max(1000),
  // Rich text is stored as sanitized HTML (normalizeSectionContent), which is longer than its text.
  content: z.string().trim().min(1, "Add the section content.").max(200000, "This section is too long. Split it into smaller sections.").transform(normalizeSectionContent).pipe(z.string().min(1, "Add the section content.")),
  requirements: z.array(z.string().trim().min(1).max(2000)).max(100),
  steps: z.array(stepSchema).max(100),
  pages: z.array(z.number().int().positive("Use positive page numbers.")).max(200),
  referenceNote: z.string().trim().max(300),
  visibility: z.enum(["public", "authenticated"]),
  // Legacy entries only: the admin confirmed that restricted information may become public.
  confirmPublic: z.boolean().default(false),
  responsibleOfficeId: z.uuid().nullable(), intent: z.enum(["draft", "published"]), reviewed: z.boolean(),
})
export type GuideEditInput = z.input<typeof editSchema>
export type SaveGuideResult = { ok: true } | { ok: false; error: string }

/**
 * Saves a knowledge section (AI-extracted or manual). AI-extracted sections need
 * explicit review confirmation before publishing; nothing is published otherwise.
 */
export async function saveGuide(input: GuideEditInput): Promise<SaveGuideResult> {
  await requireAdmin()
  const parsed = editSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the section fields." }
  const values = parsed.data
  const db = await createClient()
  const { data: guide, error: guideError } = await db.from("guidelines").select("id, slug, source_document_id, source_reference, collection_id, visibility").eq("id", values.id).single()
  if (guideError || !guide) return { ok: false, error: "The section could not be loaded." }

  const fromSource = !!guide.source_document_id
  let visibility = values.visibility
  // A manual entry in a knowledge area has the area's access (the database enforces it too).
  if (!fromSource && guide.collection_id) {
    const { data: collection } = await getCollection(db, guide.collection_id)
    if (collection?.access_area) visibility = collection.access_area
  }
  // Legacy entries: making restricted information public stays an explicit choice.
  if (!fromSource && visibility === "public" && guide.visibility === "authenticated" && !values.confirmPublic) {
    return { ok: false, error: "Confirm that this information is approved for the public before making it Public." }
  }
  let sourceReference = values.referenceNote || null
  if (fromSource) {
    if (values.intent === "published" && !values.reviewed) return { ok: false, error: "Review the original source and confirm the section before publishing." }
    const ref = readGuideReference(guide.source_reference)
    const [{ data: source, error: sourceError }, { data: sample }] = await Promise.all([
      db.from("documents").select("status, visibility, mime_type").eq("id", guide.source_document_id!).single(),
      db.from("document_chunks").select("metadata").eq("document_id", guide.source_document_id!).limit(1).maybeSingle(),
    ])
    if (sourceError || !source) return { ok: false, error: "The original source could not be verified." }
    // Sections extracted from a PDF cite pages; text sources have none, and sections an admin
    // wrote for a supporting PDF may leave the page out.
    const extracted = /^source-[0-9a-f-]{36}-[0-9a-f]{24}$/.test(guide.slug)
    if (source.mime_type === PDF && extracted && !values.pages.length) return { ok: false, error: "Add at least one page reference." }
    if (values.intent === "published" && source.status === "archived") return { ok: false, error: "Restore the source before publishing its sections." }
    const pageCount = (sample?.metadata as { page_count?: number } | null)?.page_count
    if (pageCount && values.pages.some(page => page > pageCount)) return { ok: false, error: `Use page numbers from the source (1–${pageCount}).` }
    visibility = source.visibility
    sourceReference = JSON.stringify({ version: 1, topic: ref?.topic ?? values.title.toLowerCase(), chunkIds: ref?.chunkIds ?? [], pages: [...new Set(values.pages)].sort((a, b) => a - b), ...(ref?.note && { note: ref.note }) })
  }
  if (values.responsibleOfficeId) {
    const { data: office, error } = await db.from("offices").select("name, short_name").eq("id", values.responsibleOfficeId).single()
    if (error || !office) return { ok: false, error: "The responsible office could not be found." }
    if (fromSource && !namesOffice(isRichContent(values.content) ? richToPlainText(values.content) : values.content, office)) return { ok: false, error: "The responsible office must be named in the extracted content." }
  }

  // Stage as Draft before touching child rows: partially saved steps are never student-visible.
  // The timestamp prevents stale editors from overwriting a newer revision.
  const { data: staged, error: stageError } = await db.from("guidelines").update({ status: "draft" }).eq("id", values.id).eq("updated_at", values.updatedAt).select("id, updated_at").single()
  if (stageError || !staged) return { ok: false, error: "This section changed since you opened it, or could not be saved. Reload it before editing again." }
  const incomplete = "The save did not complete. The section remains Draft; reopen it and review it before publishing."
  if (values.steps.length) {
    const { error } = await db.from("guideline_steps").upsert(values.steps.map((step, i) => ({ guideline_id: values.id, step_number: i + 1, ...step })), { onConflict: "guideline_id,step_number" })
    if (error) { revalidate(values.id, guide.source_document_id); return { ok: false, error: incomplete } }
  }
  const { error: trimError } = await db.from("guideline_steps").delete().eq("guideline_id", values.id).gt("step_number", values.steps.length)
  if (trimError) { revalidate(values.id, guide.source_document_id); return { ok: false, error: incomplete } }
  const { data: saved, error } = await db.from("guidelines").update({
    title: values.title, category_id: values.categoryId, description: values.description || excerpt(values.content),
    content: values.content, requirements: values.requirements, responsible_office_id: values.responsibleOfficeId,
    source_reference: sourceReference, visibility, status: values.intent,
  }).eq("id", values.id).eq("updated_at", staged.updated_at).select("id").single()
  revalidate(values.id, guide.source_document_id)
  return error || !saved ? { ok: false, error: incomplete } : { ok: true }
}

export async function unpublishGuide(id: string): Promise<SaveGuideResult> {
  await requireAdmin()
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Invalid section." }
  const db = await createClient()
  const { data, error } = await db.from("guidelines").update({ status: "draft" }).eq("id", id).eq("status", "published").select("id, source_document_id").single()
  revalidate(id, data?.source_document_id)
  return error || !data ? { ok: false, error: "The section could not be moved to Draft." } : { ok: true }
}

/** Archive: hidden from students and Campus Agent. Restore: back to Draft for review. */
export async function setGuideArchived(id: string, archived: boolean): Promise<SaveGuideResult> {
  await requireAdmin()
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Invalid section." }
  const db = await createClient()
  let query = db.from("guidelines").update({ status: archived ? "archived" : "draft" }).eq("id", id)
  query = archived ? query.neq("status", "archived") : query.eq("status", "archived")
  const { data, error } = await query.select("id, source_document_id").single()
  revalidate(id, data?.source_document_id)
  return error || !data ? { ok: false, error: archived ? "The section could not be archived." : "The section could not be restored." } : { ok: true }
}

/** Deletes a Draft or Archived section. Published sections must be unpublished first. */
export async function deleteGuide(id: string): Promise<SaveGuideResult> {
  await requireAdmin()
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Invalid section." }
  const db = await createClient()
  const { data, error } = await db.from("guidelines").delete().eq("id", id).neq("status", "published").select("id, source_document_id").maybeSingle()
  if (error) return { ok: false, error: "The section could not be deleted." }
  if (!data) return { ok: false, error: "Published sections can't be deleted. Move it to Draft first." }
  revalidate(undefined, data.source_document_id)
  return { ok: true }
}

const bulkStatusSchema = z.object({
  ids: z.array(z.uuid()).min(1),
  intent: z.enum(["draft", "published"]),
})
export type BulkGuideStatusResult = { ok: true; updated: number; skipped: number } | { ok: false; error: string }

export async function setGuideStatuses(ids: string[], intent: "draft" | "published"): Promise<BulkGuideStatusResult> {
  await requireAdmin()
  const parsed = bulkStatusSchema.safeParse({ ids, intent })
  if (!parsed.success) return { ok: false, error: "Select valid sections and a publishing action." }
  const uniqueIds = [...new Set(parsed.data.ids)]
  const db = await createClient()
  let targetIds = uniqueIds
  if (parsed.data.intent === "published") {
    // Like the section editor: a section of an archived source can't be published (it would
    // show in School Guides while Campus Agent ignores it). Restore the source first.
    const { data: rows, error: rowsError } = await db.from("guidelines").select("id, source_document_id").in("id", uniqueIds)
    const sourceIds = [...new Set((rows ?? []).flatMap((r) => (r.source_document_id ? [r.source_document_id] : [])))]
    const archived = sourceIds.length ? await db.from("documents").select("id").in("id", sourceIds).eq("status", "archived") : { data: [], error: null }
    if (rowsError || archived.error) return { ok: false, error: "The publishing status could not be updated. Your selection is preserved; please try again." }
    const archivedIds = new Set((archived.data ?? []).map((d) => d.id))
    targetIds = (rows ?? []).filter((r) => !r.source_document_id || !archivedIds.has(r.source_document_id)).map((r) => r.id)
    if (!targetIds.length) return { ok: true, updated: 0, skipped: uniqueIds.length }
  }
  // One status-only statement. The status predicate protects mixed or stale selections.
  const { data, count, error } = await db.from("guidelines")
    .update({ status: parsed.data.intent }, { count: "exact" })
    .in("id", targetIds)
    .eq("status", parsed.data.intent === "published" ? "draft" : "published")
    .select("id")
  if (error) return { ok: false, error: "The publishing status could not be updated. Your selection is preserved; please try again." }
  revalidate()
  revalidatePath("/admin/knowledge/[id]", "page")
  revalidatePath("/admin/documents/[id]", "page")
  revalidatePath("/app/guides/[id]", "page")
  const updated = count ?? data?.length ?? 0
  return { ok: true, updated, skipped: uniqueIds.length - updated }
}

// Source details page: a source's sections are listed in page order and can be edited
// in place. These actions change only a section's title, pages and text; the full
// editor (/admin/knowledge/[id]) still handles steps, requirements, category and office.

const sectionTextSchema = z.object({
  title: z.string().trim().min(2, "Enter a title (at least 2 characters).").max(200, "Use 200 characters or fewer for the title."),
  // Text from the rich text editor is sanitized here (allowlisted HTML) before it is stored.
  content: z.string().trim().min(1, "Add the section text.").max(200000, "This section is too long. Split it into smaller sections.")
    .transform(normalizeSectionContent).pipe(z.string().min(1, "Add the section text.")),
  pages: z.array(z.number().int().positive("Use positive page numbers.")).max(200),
  /** Optional source reference shown with the citation ("Student Handbook 2026, Section 5.3"). */
  note: z.string().trim().max(300, "Use 300 characters or fewer for the source reference.").optional().default(""),
})

/** Page count recorded at extraction, when known. */
async function sourcePageCount(db: Awaited<ReturnType<typeof createClient>>, documentId: string) {
  const { data } = await db.from("document_chunks").select("metadata").eq("document_id", documentId).limit(1).maybeSingle()
  return (data?.metadata as { page_count?: number } | null)?.page_count ?? null
}

function pagesError(pages: number[], pageCount: number | null) {
  return pageCount && pages.some((page) => page > pageCount) ? `Use page numbers from the source (1–${pageCount}).` : null
}

/**
 * Saves a section's title, pages and text. The section keeps its status: edits to a
 * Published section are used in answers once saved (the admin saving it is the review).
 */
export async function saveSectionText(input: { id: string; updatedAt: string; title: string; content: string; pages: number[]; note?: string }): Promise<SaveGuideResult> {
  await requireAdmin()
  const ids = z.object({ id: z.uuid(), updatedAt: z.iso.datetime({ offset: true }) }).safeParse(input)
  const parsed = sectionTextSchema.safeParse(input)
  if (!ids.success) return { ok: false, error: "Invalid section." }
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the section." }
  const { title, content, pages, note } = parsed.data
  const db = await createClient()
  const { data: guide, error: guideError } = await db.from("guidelines").select("source_document_id, source_reference, description").eq("id", input.id).single()
  if (guideError || !guide?.source_document_id) return { ok: false, error: "The section could not be loaded." }
  const pageProblem = pagesError(pages, await sourcePageCount(db, guide.source_document_id))
  if (pageProblem) return { ok: false, error: pageProblem }

  const ref = readGuideReference(guide.source_reference)
  const { data: saved, error } = await db.from("guidelines").update({
    title, content,
    description: guide.description?.trim() ? guide.description : excerpt(content),
    source_reference: JSON.stringify({ version: 1, topic: ref?.topic ?? topicKey(title), chunkIds: ref?.chunkIds ?? [], pages, ...(note && { note }) }),
  }).eq("id", input.id).eq("updated_at", input.updatedAt).select("id").maybeSingle()
  revalidate(input.id, guide.source_document_id)
  if (error) return { ok: false, error: "The section could not be saved. Please try again." }
  return saved ? { ok: true } : { ok: false, error: "This section changed since you opened it. Reload the page before editing again." }
}

/**
 * Adds an admin-written section to a source (written in the rich text editor, no AI). It
 * starts as Draft, like AI-extracted sections. A supporting PDF that was never processed has
 * its text extracted first (no AI): that checks page references and makes the information
 * Ready, so its sections reach School Guides once they are published.
 */
export async function addSourceSection(input: { documentId: string; title: string; content: string; pages: number[]; note?: string }): Promise<SaveGuideResult> {
  await requireAdmin()
  const parsed = sectionTextSchema.safeParse(input)
  if (!z.uuid().safeParse(input.documentId).success) return { ok: false, error: "Invalid source." }
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the section." }
  const { title, content, pages, note } = parsed.data
  const db = await createClient()
  let { data: source, error: sourceError } = await db.from("documents").select("status, mime_type, visibility").eq("id", input.documentId).single()
  if (sourceError || !source) return { ok: false, error: "The source could not be loaded." }
  if (!isAnalyzable(source.mime_type)) return { ok: false, error: "Sections can only be added to PDF and text sources." }
  if (source.status === "archived") return { ok: false, error: "Restore the source before adding sections." }
  if (source.status === "processing") return { ok: false, error: "This information is being processed. Try again in a moment." }
  if (source.mime_type === PDF && source.status === "uploaded") {
    // Text extraction only. If the PDF has no selectable text the section is still added.
    await ingestDocument(input.documentId)
    ;({ data: source, error: sourceError } = await db.from("documents").select("status, mime_type, visibility").eq("id", input.documentId).single())
    if (sourceError || !source) return { ok: false, error: "The source could not be loaded." }
  }
  const pageProblem = pagesError(pages, await sourcePageCount(db, input.documentId))
  if (pageProblem) return { ok: false, error: pageProblem }

  // Same neutral category AI-extracted sections use (created by the first analysis if missing).
  const { error: categoryError } = await db.from("guideline_categories").upsert({ name: "Source guides", slug: "source-guides" }, { onConflict: "slug", ignoreDuplicates: true })
  const { data: category } = await db.from("guideline_categories").select("id").eq("slug", "source-guides").maybeSingle()
  if (categoryError || !category) return { ok: false, error: "The section could not be created. Please try again." }
  // A new section goes to the end of the list; admins drag it into place.
  const { data: siblings, error: siblingsError } = await db.from("guidelines").select("sort_order").eq("source_document_id", input.documentId)
  if (siblingsError) return { ok: false, error: "The section could not be created. Please try again." }
  const last = Math.max(siblings?.length ?? 0, ...(siblings ?? []).map((s) => s.sort_order ?? 0))

  const { error } = await db.from("guidelines").insert({
    title, content, description: excerpt(content), sort_order: last + 1,
    slug: `source-${input.documentId}-section-${randomUUID()}`, category_id: category.id,
    source_document_id: input.documentId, visibility: source.visibility, status: "draft",
    source_reference: JSON.stringify({ version: 1, topic: topicKey(title), chunkIds: [], pages, ...(note && { note }) }),
  })
  revalidate(undefined, input.documentId)
  return error ? { ok: false, error: "The section could not be created. Please try again." } : { ok: true }
}

const reorderSchema = z.object({ documentId: z.uuid(), ids: z.array(z.uuid()).min(1).max(500) })

/**
 * Saves the admin's order of a source's knowledge sections (drag and drop). `ids` must be
 * every section of the source, each once. Only sort_order changes: content, pages,
 * status and citations stay as they are.
 */
export async function reorderSourceSections(input: { documentId: string; ids: string[] }): Promise<SaveGuideResult> {
  await requireAdmin()
  const parsed = reorderSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: "Invalid section order." }
  const { documentId, ids } = parsed.data
  const db = await createClient()
  const { data: sections, error } = await db.from("guidelines").select("id, sort_order").eq("source_document_id", documentId)
  if (error || !sections) return { ok: false, error: "The sections could not be loaded. Refresh the page and try again." }
  const current = new Map(sections.map((s) => [s.id, s.sort_order]))
  if (new Set(ids).size !== ids.length || ids.length !== current.size || ids.some((id) => !current.has(id))) {
    return { ok: false, error: "The section list changed. Refresh the page and try again." }
  }
  for (const [index, id] of ids.entries()) {
    if (current.get(id) === index + 1) continue
    const { error: updateError } = await db.from("guidelines").update({ sort_order: index + 1 }).eq("id", id).eq("source_document_id", documentId)
    if (updateError) return { ok: false, error: "The new order could not be saved. Refresh the page and try again." }
  }
  revalidate(undefined, documentId)
  return { ok: true }
}
