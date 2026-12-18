import { BookOpen, ChevronRight, FileText, Globe, GraduationCap, Library } from "lucide-react"
import Link from "next/link"

import { EmptyState } from "@/components/shared/empty-state"
import { PageHeader } from "@/components/shared/page-header"
import { requireProfile } from "@/lib/auth"
import { type GuideArea, listGuideAreas } from "@/lib/knowledge/school-guides"
import { createClient } from "@/lib/supabase/server"

const AREA_ICONS = { visitor: Globe, enrolled: GraduationCap, other: Library } as const

// School Guides: the university's published information, grouped by knowledge area and
// information entry — the same Published sections WUP Agent answers from. RLS limits what each
// user receives: guests and unverified students see Visitor Information only.
export default async function GuidesPage() {
  await requireProfile()
  let areas: GuideArea[] | null = null
  try {
    areas = await listGuideAreas(await createClient())
  } catch {
    areas = null
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <PageHeader title="School Guides" description="Official university information — the same published information WUP Agent answers from." />

      {areas === null ? (
        <p role="alert" className="mt-6 text-sm text-destructive">School guides could not be loaded. Please try again.</p>
      ) : areas.length === 0 ? (
        <div className="mt-8">
          <EmptyState icon={BookOpen} title="No published guides yet." description="Guides appear here once the university publishes them. You can still ask a question from New conversation." />
        </div>
      ) : (
        <div className="mt-6 flex flex-col gap-8">
          {areas.map((area) => {
            const Icon = AREA_ICONS[area.key]
            return (
              <section key={area.key} id={area.key} aria-labelledby={`area-${area.key}`} className="scroll-mt-6">
                <div className="flex items-start gap-3">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-accent text-accent-foreground" aria-hidden="true">
                    <Icon className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <h2 id={`area-${area.key}`} className="font-semibold">{area.name}</h2>
                    <p className="text-sm text-muted-foreground">{area.description}</p>
                  </div>
                </div>
                <ul className="mt-3 divide-y overflow-hidden rounded-lg border bg-background">
                  {area.entries.map((entry) => (
                    <li key={entry.id}>
                      <Link
                        href={entry.kind === "source" ? `/app/guides/sources/${entry.id}` : `/app/guides/${entry.id}`}
                        className="flex items-center gap-4 px-5 py-4 transition-colors outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      >
                        <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium">{entry.title}</span>
                          {entry.description && <span className="mt-0.5 line-clamp-2 block text-sm text-muted-foreground">{entry.description}</span>}
                        </span>
                        {entry.kind === "source" && (
                          <span className="hidden shrink-0 text-xs text-muted-foreground sm:block">{entry.sections} {entry.sections === 1 ? "question" : "questions"}</span>
                        )}
                        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}
