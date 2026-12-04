"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { requireAdmin } from "@/lib/auth"
import { nonEmptyCollectionMessage } from "@/lib/knowledge/collections"
import { createClient } from "@/lib/supabase/server"
import { isMissingSchema } from "@/lib/verification-format"

// Knowledge Library collections. Each collection belongs to one knowledge area (Visitor
// Information or Enrolled Student Information), whose access its sources and sections
// inherit in the database. Grouping and ordering never change statuses or text.

const AREAS_NOT_READY = "Knowledge areas will be available once the latest database update is applied."
const CONFIRM_PUBLIC = "Confirm that this information is approved for the public before moving it into Visitor Information."
const areaSchema = z.enum(["public", "authenticated"], "Choose a knowledge area.")

const collectionSchema = z.object({
  name: z.string().trim().min(2, "Enter a name (at least 2 characters).").max(100, "Use 100 characters or fewer for the name."),
  description: z.string().trim().max(500, "Keep the description under 500 characters."),
})
export type CollectionInput = z.input<typeof collectionSchema>
export type NewCollectionInput = CollectionInput & { area: z.input<typeof areaSchema> }
export type CollectionResult = { ok: true; id: string } | { ok: false; error: string }
export type CollectionActionResult = { ok: true } | { ok: false; error: string }

function revalidate(documentId?: string, entryId?: string) {
  revalidatePath("/admin/knowledge")
  revalidatePath("/admin/knowledge/areas/[area]", "page")
  revalidatePath("/admin/knowledge/collections/[id]", "page")
  if (documentId) revalidatePath(`/admin/documents/${documentId}`)
  if (entryId) revalidatePath(`/admin/knowledge/${entryId}`)
}

const duplicateName = (code?: string) => code === "23505" ? "A category with this name already exists." : null

/** Creates a collection in a knowledge area. The area cannot be left out (the database refuses it too). */
export async function createCollection(input: NewCollectionInput): Promise<CollectionResult> {
  await requireAdmin()
  const parsed = collectionSchema.extend({ area: areaSchema }).safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the category fields." }
  const db = await createClient()
  const { data, error } = await db.from("knowledge_collections")
    .insert({ name: parsed.data.name, description: parsed.data.description || null, access_area: parsed.data.area })
    .select("id").single()
  if (isMissingSchema(error)) return { ok: false, error: AREAS_NOT_READY }
  if (error || !data) return { ok: false, error: duplicateName(error?.code) ?? "The category could not be created. Please try again." }
  revalidate()
  return { ok: true, id: data.id }
}

export async function updateCollection(id: string, input: CollectionInput): Promise<CollectionResult> {
  await requireAdmin()
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Invalid category." }
  const parsed = collectionSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the category fields." }
  const db = await createClient()
  const { data, error } = await db.from("knowledge_collections")
    .update({ name: parsed.data.name, description: parsed.data.description || null })
    .eq("id", id).select("id").maybeSingle()
  if (error || !data) return { ok: false, error: duplicateName(error?.code) ?? "The category could not be saved. Please try again." }
  revalidate()
  return { ok: true, id: data.id }
}

/** Sources (uploads + manual entries) in a collection, counted without loading them. */
async function countSources(db: Awaited<ReturnType<typeof createClient>>, id: string) {
  const [documents, entries] = await Promise.all([
    db.from("documents").select("id", { count: "exact", head: true }).eq("collection_id", id),
    db.from("guidelines").select("id", { count: "exact", head: true }).eq("collection_id", id).is("source_document_id", null),
  ])
  if (documents.error || entries.error) return null
  return (documents.count ?? 0) + (entries.count ?? 0)
}

/**
 * Deletes an empty collection. Never cascades: a collection with sources is refused here,
 * and the database (on delete restrict) refuses it too if a source was added meanwhile.
 */
export async function deleteCollection(id: string): Promise<CollectionActionResult> {
  await requireAdmin()
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Invalid category." }
  const db = await createClient()
  const count = await countSources(db, id)
  if (count === null) return { ok: false, error: "The category could not be checked. Please try again." }
  if (count > 0) return { ok: false, error: nonEmptyCollectionMessage(count) }
  const { data, error } = await db.from("knowledge_collections").delete().eq("id", id).select("id").maybeSingle()
  if (error?.code === "23503") {
    return { ok: false, error: nonEmptyCollectionMessage((await countSources(db, id)) ?? 1) }
  }
  if (error || !data) return { ok: false, error: "The category could not be deleted. Please try again." }
  revalidate()
  return { ok: true }
}

const moveSchema = z.object({
  kind: z.enum(["source", "manual"]),
  id: z.uuid(),
  collectionId: z.uuid().nullable(),
  // The admin confirmed that restricted content may become public (moving into Visitor Information).
  confirmPublic: z.boolean().default(false),
})
export type MoveInput = z.input<typeof moveSchema>

/**
 * Moves an uploaded source or a manual entry into another collection; it then takes that
 * collection's area access, with its sections. Nothing is copied. The database function
 * refuses moving restricted content into Visitor Information without confirmation.
 */
export async function moveToCollection(input: MoveInput): Promise<CollectionActionResult> {
  await requireAdmin()
  const parsed = moveSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: "Choose a valid category." }
  const { kind, id, collectionId, confirmPublic } = parsed.data
  const db = await createClient()
  const { error } = await db.rpc("move_knowledge_item", { p_kind: kind, p_id: id, p_collection_id: collectionId, p_confirm_public: confirmPublic })
  if (error) {
    if (isMissingSchema(error)) return { ok: false, error: AREAS_NOT_READY }
    if (error.code === "42501") return { ok: false, error: CONFIRM_PUBLIC }
    if (error.code === "23503") return { ok: false, error: "That category no longer exists. Refresh the page and try again." }
    console.error("moveToCollection failed", error.code)
    return { ok: false, error: "The item could not be moved. Please try again." }
  }
  revalidate(kind === "source" ? id : undefined, kind === "manual" ? id : undefined)
  return { ok: true }
}

const assignSchema = z.object({ id: z.uuid(), area: areaSchema, confirmPublic: z.boolean().default(false) })

/**
 * Assigns a collection (typically a legacy one) to a knowledge area. Its sources, sections and
 * retrieval chunks take the area's access. Visitor Information needs explicit confirmation;
 * a collection cannot be returned to legacy afterwards.
 */
export async function assignCollectionArea(input: z.input<typeof assignSchema>): Promise<CollectionActionResult> {
  await requireAdmin()
  const parsed = assignSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: "Choose a knowledge area." }
  const { id, area, confirmPublic } = parsed.data
  if (area === "public" && !confirmPublic) return { ok: false, error: CONFIRM_PUBLIC }
  const db = await createClient()
  const { error } = await db.rpc("set_knowledge_collection_area", { p_collection_id: id, p_area: area, p_confirm_public: confirmPublic })
  if (error) {
    if (isMissingSchema(error)) return { ok: false, error: AREAS_NOT_READY }
    if (error.code === "42501") return { ok: false, error: CONFIRM_PUBLIC }
    console.error("assignCollectionArea failed", error.code)
    return { ok: false, error: "The category could not be assigned. Please try again." }
  }
  revalidate()
  revalidatePath("/admin/documents/[id]", "page")
  return { ok: true }
}

const reorderSchema = z.object({ collectionId: z.uuid().nullable(), ids: z.array(z.uuid()).min(1).max(1000) })

/**
 * Saves the admin's order of the source cards in a collection (null: Uncategorized).
 * `ids` must be every source in it, each once. Only sort_order changes, which does not
 * touch updated_at, titles, files, statuses, sections or citations.
 */
export async function reorderCollectionSources(input: { collectionId: string | null; ids: string[] }): Promise<CollectionActionResult> {
  await requireAdmin()
  const parsed = reorderSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: "Invalid source order." }
  const { collectionId, ids } = parsed.data
  const db = await createClient()
  const query = db.from("documents").select("id, sort_order").neq("document_type", "campus_map")
  const { data: sources, error } = await (collectionId ? query.eq("collection_id", collectionId) : query.is("collection_id", null))
  if (error || !sources) return { ok: false, error: "The documents could not be loaded. Refresh the page and try again." }
  const current = new Map(sources.map((s) => [s.id, s.sort_order]))
  if (new Set(ids).size !== ids.length || ids.length !== current.size || ids.some((id) => !current.has(id))) {
    return { ok: false, error: "The documents in this category changed. Refresh the page and try again." }
  }
  for (const [index, id] of ids.entries()) {
    if (current.get(id) === index + 1) continue
    const { error: updateError } = await db.from("documents").update({ sort_order: index + 1 }).eq("id", id)
    if (updateError) return { ok: false, error: "The new order could not be saved. Refresh the page and try again." }
  }
  revalidate()
  return { ok: true }
}
