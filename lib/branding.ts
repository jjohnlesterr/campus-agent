import "server-only"

import { cache } from "react"

import { PRODUCT_NAME } from "@/lib/product"
import { createClient } from "@/lib/supabase/server"

export type Branding = {
  /** The product name: always PRODUCT_NAME ("WUP Agent"); not edited in Admin › Settings. */
  assistantName: string
  universityName: string | null
  universityShortName: string | null
  universityLogoUrl: string | null
  timezone: string
}

const DEFAULT_BRANDING: Branding = {
  assistantName: PRODUCT_NAME,
  universityName: null,
  universityShortName: null,
  universityLogoUrl: null,
  timezone: "Asia/Manila",
}

// White-label values from system_settings (readable by everyone): the school's name, short
// name, logo and time zone. The product name is fixed in code (system_settings.assistant_name
// is a leftover column that nothing edits, so it is not read).
export const getBranding = cache(async (): Promise<Branding> => {
  const supabase = await createClient()
  const { data } = await supabase
    .from("system_settings")
    .select("university_name, university_short_name, university_logo_url, timezone")
    .maybeSingle()
  if (!data) return DEFAULT_BRANDING
  return {
    assistantName: PRODUCT_NAME,
    universityName: data.university_name,
    universityShortName: data.university_short_name,
    universityLogoUrl: data.university_logo_url,
    timezone: data.timezone,
  }
})
