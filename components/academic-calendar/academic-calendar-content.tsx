import { CalendarDays } from "lucide-react"

import { CalendarImage } from "@/components/academic-calendar/calendar-image"
import { EmptyState } from "@/components/shared/empty-state"
import { PageHeader } from "@/components/shared/page-header"
import { academicYearInText } from "@/lib/academic-year"
import { getBranding } from "@/lib/branding"
import { formatDate } from "@/lib/datetime"
import { type PublishedAcademicCalendar, getPublishedAcademicCalendar } from "@/lib/public-academic-calendar"
import { createPublicClient } from "@/lib/supabase/public"

/**
 * The published academic calendar from Admin › Academic Year: its image and text version.
 * Shared by the public /academic-calendar and the signed-in /app/academic-calendar. Both
 * read with the anonymous client, so only published years and their images are shown.
 */
export async function AcademicCalendarContent() {
  const db = createPublicClient()
  let calendar: PublishedAcademicCalendar | null = null
  let failed = false
  try {
    calendar = await getPublishedAcademicCalendar(db)
  } catch {
    failed = true
  }
  const [{ timezone }, signed] = await Promise.all([
    getBranding(),
    // Storage policy allows only images of published years to be signed.
    calendar?.imagePath ? db.storage.from("documents").createSignedUrl(calendar.imagePath, 60 * 60).then((r) => r.data) : null,
  ])
  const year = calendar ? academicYearInText(calendar.content, calendar.label) : null

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <PageHeader
        title="Academic Calendar"
        description="Stay informed about enrollment periods, examination schedules, holidays, and important academic dates at Wesleyan University–Philippines."
      />

      {failed ? (
        <p role="alert" className="mt-6 text-sm text-destructive">The academic calendar could not be loaded. Please try again.</p>
      ) : !calendar ? (
        <div className="mt-8">
          <EmptyState icon={CalendarDays} title="No academic calendar yet." description="The calendar appears here once the university publishes it." />
        </div>
      ) : (
        <>
          <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <span className="inline-flex items-center gap-2 rounded-full bg-accent px-3 py-1 font-medium text-accent-foreground">
              <CalendarDays className="size-4" aria-hidden="true" />
              Academic Year {year}
            </span>
            <span className="text-muted-foreground">
              Last updated {formatDate(calendar.updatedAt, timezone, { month: "long", day: "numeric", year: "numeric" })}
            </span>
          </div>

          <div className="mt-6">
            {signed?.signedUrl ? (
              <CalendarImage src={signed.signedUrl} alt={`Wesleyan University–Philippines academic calendar for ${year}`} />
            ) : (
              <p className="rounded-2xl border border-dashed bg-muted/40 px-5 py-8 text-center text-sm text-muted-foreground">
                The calendar image isn&apos;t available right now. The dates are listed below.
              </p>
            )}
          </div>

          {calendar.content.trim() && (
            // Text version of the same published calendar (open by default when there is no image).
            <details className="group mt-6 rounded-2xl border bg-background" open={!signed?.signedUrl}>
              <summary className="cursor-pointer list-none rounded-2xl px-5 py-4 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/40 [&::-webkit-details-marker]:hidden">
                <span className="text-primary group-open:hidden">Show</span>
                <span className="hidden text-primary group-open:inline">Hide</span> calendar dates as text
              </summary>
              <div className="border-t px-5 py-4 text-sm leading-relaxed whitespace-pre-line text-foreground/90">{calendar.content.trim()}</div>
            </details>
          )}
        </>
      )}
    </div>
  )
}
