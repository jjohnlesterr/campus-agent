import { notFound } from "next/navigation"
import { createPublicClient } from "@/lib/supabase/public"
import { PageHeader } from "@/components/shared/page-header"
import { academicYearInText } from "@/lib/academic-year"

export default async function CalendarImagePage({ params }: { params: Promise<{ label: string }> }) {
  const { label } = await params
  if (!/^20\d{2}-20\d{2}$/.test(label)) notFound()
  const db = createPublicClient()
  const { data: year } = await db.from("academic_years").select("label,content,image_path").eq("label", label).eq("published", true).maybeSingle()
  if (!year?.image_path) notFound()
  const { data: signed } = await db.storage.from("documents").createSignedUrl(year.image_path, 300)
  return <main className="mx-auto max-w-6xl p-4 sm:p-8">
    <PageHeader title={`Academic Calendar ${academicYearInText(year.content, year.label)}`} description="Official university academic calendar." />
    {signed ? <a href={signed.signedUrl} target="_blank" rel="noopener noreferrer" aria-label="View academic calendar at full size">
      {/* eslint-disable-next-line @next/next/no-img-element -- signed private storage URL */}
      <img src={signed.signedUrl} alt={`Academic calendar for ${academicYearInText(year.content, year.label)}`} className="mt-6 h-auto w-full rounded-lg border" />
    </a> : <p role="alert" className="mt-6">The calendar image could not be loaded. Please refresh to retry.</p>}
  </main>
}
