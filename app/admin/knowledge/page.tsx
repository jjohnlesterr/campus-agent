import { ArrowRight, Archive, Globe, GraduationCap } from "lucide-react"
import Link from "next/link"

import { PageHeader } from "@/components/shared/page-header"
import { requireAdmin } from "@/lib/auth"
import { KNOWLEDGE_AREAS, LEGACY_AREA, type KnowledgeArea } from "@/lib/knowledge/areas"
import { getCollections } from "@/lib/knowledge/collection-area"
import { createClient } from "@/lib/supabase/server"

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const categories = (n: number) => plural(n, "category", "categories")

// Admin → Knowledge Library: the two permanent knowledge areas. Collections live inside an
// area (/admin/knowledge/areas/[area]); sources inside a collection. Collections created
// before areas existed are listed separately for review (legacy).
export default async function KnowledgeLibraryPage({ searchParams }: PageProps<"/admin/knowledge">) {
  await requireAdmin()
  const params = await searchParams
  const db = await createClient()
  const [collections, uncategorized, documents, entries] = await Promise.all([
    getCollections(db),
    // Documents outside any category are reviewed with the legacy categories.
    db.from("documents").select("id", { count: "exact", head: true }).is("collection_id", null).neq("document_type", "campus_map"),
    db.from("documents").select("collection_id").not("collection_id", "is", null).neq("document_type", "campus_map"),
    db.from("guidelines").select("collection_id").is("source_document_id", null).not("collection_id", "is", null),
  ])
  const areaOf = new Map(collections.data.map((c) => [c.id, c.access_area]))
  // Information entries per area: documents plus older manual entries.
  const entryCount = (access: KnowledgeArea["access"]) =>
    [...(documents.data ?? []), ...(entries.data ?? [])].filter((row) => row.collection_id && areaOf.get(row.collection_id) === access).length
  const legacyCount = collections.data.filter((c) => c.access_area === null).length
  const looseSources = uncategorized.count ?? 0

  return (
    <div className="w-full min-w-0">
      <PageHeader
        title="Knowledge Library"
        description="University information is organized into two access areas. Add information to an area as a PDF or written text; it and its knowledge sections automatically follow that area's access."
      />

      {params.upload === "1" && (
        <p role="status" className="mt-5 rounded-md border bg-accent/40 px-4 py-3 text-sm">
          Open a knowledge area, then choose <span className="font-medium">Add information</span>.
        </p>
      )}

      {collections.error || documents.error || entries.error ? (
        <p role="alert" className="mt-6 text-sm text-destructive">The Knowledge Library could not be loaded. Please refresh this page.</p>
      ) : (
        <>
          {!collections.areasReady && (
            <p role="status" className="mt-5 rounded-md border border-[var(--attention-border)] bg-[var(--attention-surface)] px-4 py-3 text-sm">
              Knowledge areas will be available once the latest database update is applied. Until then, existing categories are listed under Legacy knowledge.
            </p>
          )}
          <ul className="mt-6 grid gap-4 md:grid-cols-2" aria-label="Knowledge areas">
            {KNOWLEDGE_AREAS.map((area) => (
              <li key={area.slug} className="flex">
                <AreaCard area={area} entries={entryCount(area.access)} disabled={!collections.areasReady} />
              </li>
            ))}
          </ul>

          {(legacyCount > 0 || looseSources > 0) && (
            <section aria-labelledby="legacy-heading" className="mt-6 flex flex-col gap-3 rounded-lg border bg-background p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground" aria-hidden="true">
                  <Archive className="size-4" />
                </span>
                <div className="min-w-0">
                  <h2 id="legacy-heading" className="text-sm font-semibold">{LEGACY_AREA.name}</h2>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    {[legacyCount && categories(legacyCount), looseSources && plural(looseSources, "uncategorized document")].filter(Boolean).join(" and ")} not in a knowledge area yet.
                    Review and assign them, or clean them up manually.
                  </p>
                </div>
              </div>
              <Link
                href={`/admin/knowledge/areas/${LEGACY_AREA.slug}`}
                className="inline-flex shrink-0 items-center gap-1 self-start rounded-sm text-sm font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring sm:self-center"
              >
                Review legacy knowledge <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </section>
          )}
        </>
      )}
    </div>
  )
}

/** One knowledge area. The whole card opens it. */
function AreaCard({ area, entries, disabled }: { area: KnowledgeArea; entries: number; disabled: boolean }) {
  const Icon = area.access === "public" ? Globe : GraduationCap
  const restricted = area.access === "authenticated"
  return (
    <article className="group relative flex w-full min-w-0 flex-col rounded-lg border bg-background p-5 transition-colors hover:border-primary/40 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-md bg-accent text-[#03452b]" aria-hidden="true">
          <Icon className="size-5" />
        </span>
        <span
          className={
            restricted
              ? "inline-flex items-center rounded-md border border-[#b9d8c2] bg-accent px-2 py-0.5 text-xs font-medium text-[#03452b]"
              : "inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium text-muted-foreground"
          }
        >
          {area.classification}
        </span>
      </div>
      <h2 className="mt-4 text-lg leading-snug font-semibold text-[var(--ink)]">
        {disabled ? (
          area.name
        ) : (
          <Link
            href={`/admin/knowledge/areas/${area.slug}`}
            className="cursor-pointer outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring group-hover:text-primary"
          >
            {area.name}
          </Link>
        )}
      </h2>
      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{area.description}</p>
      <p className="mt-3 text-xs text-muted-foreground">
        <span className="font-medium text-foreground/80">Who can access:</span> {area.audience}
      </p>
      <div className="flex-1" />
      <div className="mt-5 flex items-center justify-between gap-3 border-t pt-3 text-sm">
        <span className="text-muted-foreground">{plural(entries, "information entry", "information entries")}</span>
        {!disabled && (
          <span className="flex items-center gap-1 font-medium text-primary" aria-hidden="true">
            Open <ArrowRight className="size-3.5" />
          </span>
        )}
      </div>
    </article>
  )
}
