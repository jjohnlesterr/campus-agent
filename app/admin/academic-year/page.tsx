import { PageHeader } from "@/components/shared/page-header"
import { AcademicYearManager } from "@/components/admin/academic-year-manager"
import { requireAdmin } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"
import { getBranding } from "@/lib/branding"
import { getDefaultAcademicCalendar } from "@/lib/academic-calendar"

export default async function AcademicYearPage() {
  await requireAdmin()
  const db = await createClient()
  const [calendar, { timezone }] = await Promise.all([getDefaultAcademicCalendar(db), getBranding()])
  const { data: image } = calendar.image_path
    ? await db.storage.from("documents").createSignedUrl(calendar.image_path, 3600)
    : { data: null }
  return <div data-layout="wide" className="w-full min-w-0">
    <PageHeader title="Academic Year" description="Manage the university's academic calendar and schedules that CECT Agent uses to answer academic year-related questions." />
    <AcademicYearManager key={calendar.id} calendar={calendar} image={image?.signedUrl} timezone={timezone} />
  </div>
}
