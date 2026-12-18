import type { Metadata } from "next"

import { CampusMapContent } from "@/components/student/campus-map-content"
import { createPublicClient } from "@/lib/supabase/public"

export const metadata: Metadata = { title: "Campus Map — WUP Agent" }

// Public Campus Map (anonymous client): the official map image, legend and building
// directory, which RLS and the storage policy make readable to everyone.
export default function PublicCampusMapPage() {
  return <CampusMapContent db={createPublicClient()} />
}
