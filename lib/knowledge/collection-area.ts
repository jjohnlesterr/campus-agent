import "server-only"

import type { KnowledgeAccess } from "@/lib/knowledge-access"
import type { DbClient } from "@/lib/supabase/types"
import { isMissingSchema } from "@/lib/verification-format"

// Collections with their knowledge area. Until the knowledge-areas database update
// (20261205090000_knowledge_areas.sql) is applied, the access_area column does not exist:
// every collection then reads as legacy (null) and `areasReady` is false, so pages can say so
// instead of failing.

export type CollectionWithArea = {
  id: string
  name: string
  description: string | null
  updated_at: string
  access_area: KnowledgeAccess | null
}

const BASE = "id, name, description, updated_at"

export async function getCollections(db: DbClient): Promise<{ data: CollectionWithArea[]; error: boolean; areasReady: boolean }> {
  const result = await db.from("knowledge_collections").select(`${BASE}, access_area`).order("name")
  if (!isMissingSchema(result.error)) return { data: result.data ?? [], error: !!result.error, areasReady: true }
  const legacy = await db.from("knowledge_collections").select(BASE).order("name")
  return { data: (legacy.data ?? []).map((c) => ({ ...c, access_area: null })), error: !!legacy.error, areasReady: false }
}

export async function getCollection(db: DbClient, id: string): Promise<{ data: CollectionWithArea | null; error: boolean; areasReady: boolean }> {
  const result = await db.from("knowledge_collections").select(`${BASE}, access_area`).eq("id", id).maybeSingle()
  if (!isMissingSchema(result.error)) return { data: result.data, error: !!result.error, areasReady: true }
  const legacy = await db.from("knowledge_collections").select(BASE).eq("id", id).maybeSingle()
  return { data: legacy.data ? { ...legacy.data, access_area: null } : null, error: !!legacy.error, areasReady: false }
}

/**
 * The internal category that new information in a knowledge area goes into. Administrators
 * no longer create categories: Add information picks the area's oldest category (for
 * Visitor Information that reuses the existing "General University Information"), or
 * creates one named after the area the first time. The unique name index makes concurrent
 * first saves safe: a losing insert re-reads the winner instead of creating a duplicate.
 */
export async function resolveAreaCollection(db: DbClient, access: KnowledgeAccess, areaName: string): Promise<{ id: string } | { error: string }> {
  const find = () => db.from("knowledge_collections").select("id").eq("access_area", access).order("created_at").order("id").limit(1).maybeSingle()
  const existing = await find()
  if (isMissingSchema(existing.error)) return { error: "Knowledge areas will be available once the latest database update is applied." }
  if (existing.error) return { error: "The knowledge area could not be checked. Please try again." }
  if (existing.data) return { id: existing.data.id }

  for (const name of [areaName, `${areaName} (information)`]) {
    const created = await db.from("knowledge_collections")
      .insert({ name, description: `Information added to ${areaName}.`, access_area: access })
      .select("id").single()
    if (created.data) return { id: created.data.id }
    if (created.error?.code !== "23505") break
    // Name taken: another save created this area's category first, or a category in
    // another area already uses the name. Re-read before trying the fallback name.
    const again = await find()
    if (again.data) return { id: again.data.id }
  }
  return { error: "The information could not be saved to this knowledge area. Please try again." }
}
