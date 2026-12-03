import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { cache } from "react"
import { z } from "zod"

import { PUBLIC_NAME } from "@/components/landing/brand"
import { DepartmentDetails } from "@/components/student/department-details"
import { getPublishedDepartment } from "@/lib/campus/departments"
import { createPublicClient } from "@/lib/supabase/public"

// One public department (anonymous client; Published only). Cached per request so the
// tab title and the page share one query.
const loadDepartment = cache(async (id: string) =>
  z.uuid().safeParse(id).success ? getPublishedDepartment(createPublicClient(), id) : null,
)

export async function generateMetadata({ params }: PageProps<"/departments/[id]">): Promise<Metadata> {
  const department = await loadDepartment((await params).id)
  return { title: department ? `${department.name} — ${PUBLIC_NAME}` : `Departments — ${PUBLIC_NAME}` }
}

export default async function PublicDepartmentPage({ params }: PageProps<"/departments/[id]">) {
  const department = await loadDepartment((await params).id)
  if (!department) notFound()
  return <DepartmentDetails department={department} listHref="/departments" backLink />
}
