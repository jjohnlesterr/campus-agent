import { CampusMapContent } from "@/components/student/campus-map-content"
import { requireProfile } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"

// Campus map for signed-in users, read with their own session; the same page is public
// at /campus-map.
export default async function CampusMapPage() {
  await requireProfile()
  return <CampusMapContent db={await createClient()} />
}
