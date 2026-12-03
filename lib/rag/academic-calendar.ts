import "server-only"

import { academicYearInText, requestedAcademicYear } from "@/lib/academic-year"
import { expandQuery } from "@/lib/ai/query-expansion"
import { embedTexts, embeddingsAvailable, toVectorLiteral } from "@/lib/rag/embeddings"
import type { KnowledgePassage } from "@/lib/rag/search"
import { createClient } from "@/lib/supabase/server"
import type { DbClient } from "@/lib/supabase/types"

/** Keep historical lookup working when the year is supplied in the editor itself. */
export async function publishedCalendarForQuestion(question: string, db: DbClient) {
  let requested = requestedAcademicYear(question)
  const query = db.from("academic_years").select("label,content,image_path,active,archived").eq("published", true)
  if (!requested) {
    const { data, error } = await query.eq("active", true).eq("archived", false).maybeSingle()
    if (error) throw new Error("The published academic calendar could not be loaded.")
    return data
  }
  const { data, error } = await query.order("active", { ascending: false }).order("label", { ascending: false })
  if (error) throw new Error("The published academic calendars could not be loaded.")
  if (requested === "previous") {
    const active = data?.find(year => year.active)
    if (!active) return null
    requested = academicYearInText(active.content, active.label).split("-").map(year => Number(year) - 1).join("-")
  }
  return data?.find(year => {
    const label = academicYearInText(year.content, year.label)
    return requested!.length === 4 ? label.startsWith(`${requested}-`) : label === requested
  }) ?? null
}

export async function academicCalendarPassages(question: string, client?: DbClient): Promise<KnowledgePassage[]> {
  const db = client ?? await createClient()
  let requested = requestedAcademicYear(question)
  if (requested) {
    const calendar = await publishedCalendarForQuestion(question, db)
    if (!calendar) return []
    requested = calendar.label // Existing RPC uses the immutable storage label.
  }
  let vector: string | null = null
  if (embeddingsAvailable()) {
    try { vector = toVectorLiteral((await embedTexts([question]))[0]) } catch { /* Full-text remains available during provider failures. */ }
  }
  const { data, error } = await db.rpc("search_academic_calendar", {
    query_text: expandQuery(question), requested_year: requested, query_vector: vector,
  })
  if (error) throw new Error(`Academic calendar search failed: ${error.message}`)
  return (data ?? []).map(row => {
    const label = academicYearInText(row.content, row.label)
    return {
    sectionId: row.chunk_id, documentTitle: `Academic Calendar ${label}`, pageNumber: null,
    sectionTitle: row.section, content: row.content, rank: row.rank,
    sourceLabel: `Academic Calendar ${label} — ${row.section}`,
  }})
}
