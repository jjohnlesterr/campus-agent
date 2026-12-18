import type { Metadata } from "next"

import { DepartmentsDirectory } from "@/components/student/departments-directory"
import { createPublicClient } from "@/lib/supabase/public"

export const metadata: Metadata = { title: "Departments — WUP Agent" }

// Public Departments. Anonymous client: even a signed-in visitor sees only what RLS
// allows the public (Published departments and their programs).
export default function PublicDepartmentsPage() {
  return <DepartmentsDirectory db={createPublicClient()} basePath="/departments" />
}
