"use client"

import { useEffect, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { ExternalLink } from "lucide-react"

import { saveCalendar, setCalendarImage, removeCalendarImage, discardCalendarUpload } from "@/app/admin/academic-year/actions"
import { CampusMapImageControls } from "@/components/admin/campus-map-image-controls"
import { Button, buttonVariants } from "@/components/ui/button"
import { formatDate } from "@/lib/datetime"
import type { AcademicYear } from "@/lib/academic-year"

export function AcademicYearManager({ calendar, image, timezone }: { calendar: AcademicYear; image?: string; timezone: string }) {
  const [content, setContent] = useState(calendar.content)
  const [saved, setSaved] = useState(calendar)
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const router = useRouter()
  const dirty = content !== saved.content

  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault() }
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty])

  function save() {
    setError(null)
    start(async () => {
      try {
        const result = await saveCalendar({ id: saved.id, revision: saved.revision, content })
        if (!result.ok) return setError(result.error)
        setSaved(result.calendar)
        router.refresh()
      } catch {
        setError("The calendar could not be saved. Please try again.")
      }
    })
  }

  const date = (value: string) => formatDate(value, timezone, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })
  const status = pending ? "Saving and indexing…"
    : dirty ? "Unsaved changes"
    : saved.indexed_chunks > 0 ? "Saved · Available to the AI assistant"
    : saved.revision > 0 ? "Saved · No calendar information to index"
    : "Paste the calendar text, then save to make it available to the AI assistant."

  return <div className="mt-6 space-y-6">
    <section aria-labelledby="calendar-image-heading" className="overflow-hidden rounded-lg border bg-background">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <h2 id="calendar-image-heading" className="font-semibold">Academic Calendar Image</h2>
          <p className="text-xs text-muted-foreground">{calendar.image_updated_at ? `Updated ${date(calendar.image_updated_at)}` : "Upload the academic calendar as a visual reference."}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {image && <a href={image} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "outline" })}>
            <ExternalLink aria-hidden="true" />View full size
          </a>}
          <CampusMapImageControls hasMap={!!calendar.image_path} calendar={{
            folder: `academic-year/${calendar.id}`,
            save: input => setCalendarImage(calendar.id, input),
            remove: () => removeCalendarImage(calendar.id),
            discard: path => discardCalendarUpload(calendar.id, path),
          }} />
        </div>
      </div>
      {image ? <div className="bg-muted/30 p-3 sm:p-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- private storage signed URL */}
        <img src={image} alt="Official academic calendar" decoding="async" className="mx-auto max-h-[70vh] w-auto max-w-full rounded-md border bg-background" />
      </div> : <p className="p-6 text-sm text-muted-foreground">{calendar.image_path ? "The image preview could not be loaded. Refresh to retry." : "No academic calendar image uploaded."}</p>}
    </section>

    <section aria-labelledby="calendar-information-heading" className="rounded-lg border bg-background">
      <div className="border-b px-4 py-3 sm:px-5">
        <h2 id="calendar-information-heading" className="font-semibold">Academic Calendar Information</h2>
        {saved.revision > 0 && <p className="text-xs text-muted-foreground">Updated {date(saved.updated_at)}</p>}
      </div>
      <form className="space-y-4 p-4 sm:p-5" onSubmit={event => { event.preventDefault(); save() }}>
        <p id="calendar-help" className="text-sm text-muted-foreground">Type or paste the entire calendar, including its academic year, semesters and dates. Headings, lists and line breaks are preserved.</p>
        <label htmlFor="calendar-text" className="sr-only">Academic calendar information</label>
        <textarea id="calendar-text" aria-describedby="calendar-help" value={content} disabled={pending} maxLength={500000} onChange={event => setContent(event.target.value)} className="h-[500px] min-h-60 w-full resize-y overflow-y-auto overscroll-y-contain rounded-md border bg-background p-3 text-sm leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60" />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={pending || (!dirty && (saved.published || !content.trim()))}>Save Changes</Button>
          <p role="status" className="text-xs text-muted-foreground">{status}</p>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </form>
    </section>
  </div>
}
