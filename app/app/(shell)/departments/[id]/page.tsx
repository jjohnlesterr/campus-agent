import { notFound } from "next/navigation"
import { z } from "zod"

import { DepartmentDetails } from "@/components/student/department-details"
import { requireProfile } from "@/lib/auth"
import { getPublishedDepartment } from "@/lib/campus/departments"
import { createClient } from "@/lib/supabase/server"

// One department for signed-in users; the same page is public at /departments/[id].
export default async function DepartmentPage({ params }: PageProps<"/app/departments/[id]">) {
  await requireProfile()
  const { id } = await params
  if (!z.uuid().safeParse(id).success) notFound()
  const department = await getPublishedDepartment(await createClient(), id)
  if (!department) notFound()
  return <DepartmentDetails department={department} listHref="/app/departments" />
}
