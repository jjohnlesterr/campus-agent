import { DepartmentsDirectory } from "@/components/student/departments-directory"
import { requireProfile } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"

// Departments for signed-in users; the same list is public at /departments.
export default async function DepartmentsPage() {
  await requireProfile()
  return <DepartmentsDirectory db={await createClient()} basePath="/app/departments" />
}
