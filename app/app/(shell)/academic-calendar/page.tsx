import type { Metadata } from "next"

import { AcademicCalendarContent } from "@/components/academic-calendar/academic-calendar-content"
import { requireProfile } from "@/lib/auth"

export const metadata: Metadata = { title: "Academic Calendar — WUP Agent" }

// Academic Calendar inside the signed-in app (keeps the sidebar); the same published
// calendar is public at /academic-calendar.
export default async function AppAcademicCalendarPage() {
  await requireProfile()
  return <AcademicCalendarContent />
}
