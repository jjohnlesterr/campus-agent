import { ChevronDown } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { z } from "zod"

import { PageHeader } from "@/components/shared/page-header"
import { SourceText } from "@/components/shared/source-text"
import { requireProfile } from "@/lib/auth"
import { getGuideSource } from "@/lib/knowledge/school-guides"
import { readGuideReference, referenceLabel } from "@/lib/knowledge/topics"
import { createClient } from "@/lib/supabase/server"

// School Guides › one information entry: its Published sections as expandable questions and
// answers, in the order the admin arranged them, with their source references. Read-only.
export default async function GuideSourcePage({ params }: PageProps<"/app/guides/sources/[id]">) {
  await requireProfile()
  const { id } = await params
  if (!z.uuid().safeParse(id).success) notFound()
  const data = await getGuideSource(await createClient(), id)
  if (!data || data.sections.length === 0) notFound()
  const { source, sections } = data
  const access = source.knowledge_collections?.access_area
  const area = access === "public" ? { key: "visitor", name: "Visitor Information" } : access === "authenticated" ? { key: "enrolled", name: "Enrolled Student Information" } : { key: "other", name: "Other guides" }

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <nav aria-label="Breadcrumb" className="mb-4 flex flex-wrap items-center gap-1.5 text-sm">
        <Link href="/app/guides" className="font-medium text-primary hover:underline">School Guides</Link>
        <span aria-hidden="true" className="text-muted-foreground">/</span>
        <Link href={`/app/guides#${area.key}`} className="font-medium text-primary hover:underline">{area.name}</Link>
      </nav>
      <PageHeader title={source.title} description={source.description ?? undefined} />

      <div className="mt-6 divide-y overflow-hidden rounded-lg border bg-background">
        {sections.map((s) => {
          const steps = [...s.guideline_steps].sort((a, b) => a.step_number - b.step_number)
          const pages = referenceLabel(s.source_reference)
          const note = readGuideReference(s.source_reference)?.note
          const reference = [pages, note].filter(Boolean).join(" · ")
          return (
            // One question per row; a single question starts open.
            <details key={s.id} id={`section-${s.id}`} open={sections.length === 1} className="group scroll-mt-6">
              <summary className="flex cursor-pointer list-none items-start justify-between gap-4 px-5 py-4 font-medium outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-6 [&::-webkit-details-marker]:hidden">
                <h2 className="min-w-0 leading-snug">{s.title}</h2>
                <ChevronDown className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
              </summary>
              <div className="px-5 pb-5 sm:px-6">
                {s.requirements.length > 0 && (
                  <div className="mb-4">
                    <h3 className="text-sm font-medium">Requirements</h3>
                    <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm leading-relaxed">{s.requirements.map((r, i) => <li key={i}>{r}</li>)}</ul>
                  </div>
                )}
                {steps.length > 0 && (
                  <div className="mb-4">
                    <h3 className="text-sm font-medium">Steps</h3>
                    <ol className="mt-1.5 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed">
                      {steps.map((step) => <li key={step.step_number}><span className="font-medium">{step.title}</span>{step.description && <span className="text-muted-foreground"> — {step.description}</span>}</li>)}
                    </ol>
                  </div>
                )}
                {s.content && <SourceText text={s.content} className="text-sm leading-relaxed" />}
                {s.offices && <p className="mt-4 text-sm"><span className="font-medium">Responsible office:</span> {s.offices.name}</p>}
                {reference && <p className="mt-4 text-xs text-muted-foreground">Source: {source.title} · {reference}</p>}
              </div>
            </details>
          )
        })}
      </div>

      <p className="mt-6 text-xs text-muted-foreground">Source: {source.title}</p>
    </div>
  )
}
