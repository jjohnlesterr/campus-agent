import type { DbClient } from "@/lib/supabase/types"

export type PublishedAcademicCalendar = {
  label: string
  content: string
  imagePath: string | null
  /** The later of the text and image updates. */
  updatedAt: string
}

/**
 * The calendar the public sees: the active published academic year, else the latest
 * published, unarchived one. Read-only (unlike getDefaultAcademicCalendar, which is the
 * admin's and may create a record). RLS limits anonymous reads to published years.
 */
export async function getPublishedAcademicCalendar(db: DbClient): Promise<PublishedAcademicCalendar | null> {
  const { data, error } = await db
    .from("academic_years")
    .select("label, content, image_path, image_updated_at, updated_at")
    .eq("published", true)
    .eq("archived", false)
    .order("active", { ascending: false })
    .order("label", { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw new Error("The academic calendar could not be loaded.")
  if (!data) return null
  const updatedAt = data.image_updated_at && data.image_updated_at > data.updated_at ? data.image_updated_at : data.updated_at
  return { label: data.label, content: data.content, imagePath: data.image_path, updatedAt }
}
