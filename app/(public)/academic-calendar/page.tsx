import type { Metadata } from "next"

import { AcademicCalendarContent } from "@/components/academic-calendar/academic-calendar-content"

export const metadata: Metadata = { title: "Academic Calendar — WUP Agent" }

// Public Academic Calendar (no sign-in); the same content is at /app/academic-calendar.
export default function PublicAcademicCalendarPage() {
  return <AcademicCalendarContent />
}
