import "server-only"

import { requireAdmin } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"
import type { DbClient } from "@/lib/supabase/types"

/** Reuse existing data; administrators never need to create or activate a record. */
export async function getDefaultAcademicCalendar(db?: DbClient) {
  await requireAdmin()
  const client = db ?? await createClient()
  const readActive = () => client.from("academic_years").select("*").eq("active", true).maybeSingle()
  const { data: active, error: activeError } = await readActive()
  if (activeError) throw new Error("The academic calendar could not be loaded. Please refresh to retry.")
  if (active) return active

  // Historical archived records stay intact; only an unarchived calendar is reused.
  const { data: existing, error } = await client.from("academic_years").select("*")
    .eq("archived", false).order("label", { ascending: false }).limit(1).maybeSingle()
  if (error) throw new Error("The academic calendar could not be loaded. Please refresh to retry.")
  let calendar = existing
  if (!calendar) {
    const { data: latest, error: latestError } = await client.from("academic_years").select("*")
      .order("label", { ascending: false }).limit(1).maybeSingle()
    if (latestError) throw new Error("The academic calendar could not be loaded. Please refresh to retry.")
    if (latest && !latest.archived) calendar = latest
    else {
      const year = Math.max(new Date().getFullYear(), latest ? Number(latest.label.slice(0, 4)) + 1 : 0)
      const label = `${year}-${year + 1}`
      // Concurrent first visits share the unique label, without overwriting content.
      const { error: createError } = await client.from("academic_years").upsert({ label }, { onConflict: "label", ignoreDuplicates: true })
      if (createError) throw new Error("The academic calendar could not be initialized. Please refresh to retry.")
      const { data, error: readError } = await client.from("academic_years").select("*").eq("label", label).single()
      if (readError || !data) throw new Error("The academic calendar could not be loaded. Please refresh to retry.")
      calendar = data
    }
  }

  // Another request may have initialized the calendar while this one was reading.
  const { data: initialized, error: initializedError } = await readActive()
  if (initializedError) throw new Error("The academic calendar could not be loaded. Please refresh to retry.")
  if (initialized) return initialized
  const { error: activateError } = await client.rpc("set_active_academic_year", { year_id: calendar.id })
  if (activateError) throw new Error("The academic calendar could not be initialized. Please refresh to retry.")
  return { ...calendar, active: true, archived: false }
}
