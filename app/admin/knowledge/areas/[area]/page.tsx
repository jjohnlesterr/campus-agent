import { cn } from "cn"
import { Archive, ChevronRight, FileText, FolderOpen, Globe, GraduationCap, NotebookPen, Search, TextQuote } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"

import { AddInformationButton } from "@/components/admin/add-information-dialog"
import { CollectionCard } from "@/components/admin/collection-card"
import { InformationMenu } from "@/components/admin/information-menu"
import { EmptyState } from "@/components/shared/empty-state"
import { StatusBadge } from "@/components/shared/status-badge"
import { buttonVariants } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { requireAdmin } from "@/lib/auth"
import { getBranding } from "@/lib/branding"
import { formatDate } from "@/lib/datetime"
import { type KnowledgeArea, LEGACY_AREA, areaBySlug } from "@/lib/knowledge/areas"
import { getCollections } from "@/lib/knowledge/collection-area"
import { filterCollections, summarizeCollections } from "@/lib/knowledge/collections"
import { LIBRARY_TABS, type LibraryEntry, type LibraryItem, type LibraryTab, buildSources, documentWorkflowStatus, libraryTab, matchesSearch, matchesTab } from "@/lib/knowledge/library"
import { sourceFormat } from "@/lib/sources"
import { createClient } from "@/lib/supabase/server"

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`
const linkClass = "rounded-sm outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"

// Knowledge Library → one knowledge area. Visitor Information and Enrolled Student Information
// list their information entries directly (Add information files each one into the area's
// internal category). "legacy" is the temporary review view for categories created before
// knowledge areas existed.
export default async function KnowledgeAreaPage({ params, searchParams }: PageProps<"/admin/knowledge/areas/[area]">) {
  await requireAdmin()
  const { area: slug } = await params
  const area = areaBySlug(slug)
  if (!area && slug !== LEGACY_AREA.slug) notFound()
  const search = await searchParams
  const query = typeof search.q === "string" ? search.q.slice(0, 100) : ""
  return area
    ? <InformationArea area={area} query={query} tab={libraryTab(search.tab)} />
    : <LegacyArea query={query} />
}

function Breadcrumb({ name }: { name: string }) {
  return (
    <nav aria-label="Breadcrumb" className="text-sm">
      <ol className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
        <li className="shrink-0"><Link href="/admin/knowledge" className={linkClass}>Knowledge Library</Link></li>
        <li aria-hidden="true"><ChevronRight className="size-3.5" /></li>
        <li aria-current="page" className="min-w-0 truncate font-medium text-foreground">{name}</li>
      </ol>
    </nav>
  )
}

async function InformationArea({ area, query, tab }: { area: KnowledgeArea; query: string; tab: LibraryTab }) {
  const db = await createClient()
  const [{ timezone }, collections] = await Promise.all([getBranding(), getCollections(db)])
  if (!collections.areasReady && !collections.error) notFound()
  const ids = collections.data.filter((c) => c.access_area === area.access).map((c) => c.id)

  // Metadata and the few columns needed for counts; no file contents or section text.
  const empty = { data: [], error: null }
  const [documents, entries] = ids.length
    ? await Promise.all([
        db.from("documents")
          .select("id, title, status, mime_type, file_name, document_type, description, summary, key_topics, updated_at, sort_order")
          .in("collection_id", ids).neq("document_type", "campus_map"),
        // Older manual entries filed in this area (created before information entries).
        db.from("guidelines").select("id, title, status, description, updated_at, guideline_categories(name)")
          .is("source_document_id", null).in("collection_id", ids),
      ])
    : [empty, empty]
  // Section statuses of these documents only (for counts).
  const documentIds = (documents.data ?? []).map((d) => d.id)
  const sections = documentIds.length
    ? await db.from("guidelines").select("source_document_id, status, updated_at").in("source_document_id", documentIds)
    : empty
  const loadError = collections.error || !!documents.error || !!entries.error || !!sections.error

  const manual: LibraryEntry[] = (entries.data ?? []).map((s) => ({
    kind: "manual", id: s.id, title: s.title, status: s.status, category: s.guideline_categories?.name ?? null,
    description: s.description, updatedAt: s.updated_at,
  }))
  const items: LibraryItem[] = [...buildSources(documents.data ?? [], sections.data ?? []), ...manual]
  const visible = items
    .filter((item) => matchesTab(item, tab) && matchesSearch(item, query))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const basePath = `/admin/knowledge/areas/${area.slug}`
  const hrefFor = (nextTab: LibraryTab, q = query) => {
    const params = new URLSearchParams()
    if (nextTab !== "all") params.set("tab", nextTab)
    if (q) params.set("q", q)
    return `${basePath}${params.size ? `?${params}` : ""}`
  }
  const Icon = area.access === "public" ? Globe : GraduationCap

  return (
    <div data-layout="wide" className="w-full min-w-0">
      <Breadcrumb name={area.name} />

      <header className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-md bg-accent text-[#03452b]" aria-hidden="true">
            <Icon className="size-5" />
          </span>
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight break-words text-[var(--ink)]">{area.name}</h1>
            <p className="mt-1 max-w-prose text-sm text-muted-foreground">{area.description}</p>
            <p className="mt-1.5 text-xs text-muted-foreground">
              <span className="font-medium text-foreground/80">{area.classification}:</span> {area.audience} Everything added here inherits this access.
            </p>
          </div>
        </div>
        <AddInformationButton area={area.access} />
      </header>

      <div className="mt-6 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <nav aria-label="Filter information" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 lg:pb-0">
          {LIBRARY_TABS.map(({ value, label }) => (
            <Link
              key={value}
              href={hrefFor(value)}
              aria-current={tab === value ? "page" : undefined}
              className={cn(
                "flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring",
                tab === value ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              {label}
              <span className="text-xs tabular-nums opacity-70">{items.filter((item) => matchesTab(item, value)).length}</span>
            </Link>
          ))}
        </nav>
        <form action={basePath} role="search" className="relative w-full lg:w-72">
          {tab !== "all" && <input type="hidden" name="tab" value={tab} />}
          <label htmlFor="information-search" className="sr-only">Search information in {area.name}</label>
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input id="information-search" type="search" name="q" defaultValue={query} placeholder="Search information" autoComplete="off" className="h-9 pl-8" />
        </form>
      </div>

      {loadError ? (
        <p role="alert" className="mt-6 text-sm text-destructive">This knowledge area could not be loaded. Please refresh this page.</p>
      ) : visible.length > 0 ? (
        <ul className="mt-4 divide-y rounded-lg border bg-background" aria-label={`Information in ${area.name}`}>
          {visible.map((item) => <InformationRow key={item.id} item={item} timezone={timezone} />)}
        </ul>
      ) : (
        <div className="mt-4 rounded-lg border bg-background p-2">
          <EmptyState
            icon={FolderOpen}
            title={query ? "No information matches your search." : items.length ? "Nothing in this filter." : "No information in this area yet."}
            description={
              query
                ? "Try a different word, or clear the search to see everything."
                : items.length
                  ? "Choose All to see every entry."
                  : `Choose Add information to upload a PDF or write text. It is saved as a draft for review, and everything here is ${area.access === "public" ? "public once published" : "not shown on the public site (restricted, awaiting public review)"}.`
            }
          >
            {query && <Link href={hrefFor(tab, "")} className={buttonVariants({ variant: "outline" })}>Clear search</Link>}
          </EmptyState>
        </div>
      )}
    </div>
  )
}

/** One compact row: icon, title (opens it), short description, type · sections · updated, status, ⋯ menu. */
function InformationRow({ item, timezone }: { item: LibraryItem; timezone: string }) {
  const href = item.kind === "source" ? `/admin/documents/${item.id}` : `/admin/knowledge/${item.id}`
  const format = item.kind === "source" ? sourceFormat(item.mimeType) : null
  const analyzable = format === "pdf" || format === "text"
  const status = item.kind === "source"
    ? documentWorkflowStatus({ status: item.status, analyzable, published: item.counts.published, drafts: item.counts.draft })
    : { tone: item.status, label: undefined }
  const Icon = item.kind === "manual" ? NotebookPen : format === "text" ? TextQuote : FileText
  const type = item.kind === "manual" ? "Manual entry" : item.manual ? "Written sections" : format === "pdf" ? "PDF" : format === "text" ? "Text" : "Image"
  const sectionsLabel = item.kind === "source" && analyzable
    ? [plural(item.counts.published + item.counts.draft, "section"), item.counts.published && item.counts.draft ? `${item.counts.draft} awaiting review` : ""].filter(Boolean).join(" · ")
    : null
  const description = item.description ?? (item.kind === "source" ? item.summary : null)
  const updated = formatDate(item.updatedAt, timezone, { month: "short", day: "numeric", year: "numeric" })

  return (
    <li className="group relative flex items-start gap-3 px-4 py-3 transition-colors hover:bg-muted/40 sm:items-center">
      <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md bg-accent text-accent-foreground sm:mt-0" aria-hidden="true">
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-sm font-semibold">
          <Link href={href} className="outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset group-hover:text-primary">
            {item.title}
          </Link>
        </h2>
        {description && <p className="mt-0.5 line-clamp-1 text-sm text-muted-foreground">{description}</p>}
        <p className="mt-1 text-xs text-muted-foreground">
          {[type, sectionsLabel, `Updated ${updated}`].filter(Boolean).join(" · ")}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <StatusBadge status={status.tone} label={status.label} />
        <Link href={href} className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "relative z-10 hidden sm:inline-flex")}>View</Link>
        {item.kind === "source" && (
          <InformationMenu
            id={item.id}
            title={item.title}
            description={item.description}
            archived={item.status === "archived"}
            processing={item.status === "processing"}
            publishedCount={item.counts.published}
          />
        )}
      </div>
    </li>
  )
}

/** Categories created before knowledge areas (and uncategorized documents), for review. */
async function LegacyArea({ query }: { query: string }) {
  const db = await createClient()
  const [{ timezone }, collections, documents, sections] = await Promise.all([
    getBranding(),
    getCollections(db),
    db.from("documents").select("id, collection_id, updated_at").neq("document_type", "campus_map"),
    db.from("guidelines").select("source_document_id, collection_id, status, updated_at"),
  ])
  const loadError = collections.error || !!documents.error || !!sections.error
  // summarizeCollections also lists documents without a category, as "Uncategorized".
  const all = summarizeCollections(collections.data.filter((c) => c.access_area === null), documents.data ?? [], sections.data ?? [])
  const visible = filterCollections(all, query)
  const basePath = `/admin/knowledge/areas/${LEGACY_AREA.slug}`

  return (
    <div data-layout="wide" className="w-full min-w-0">
      <Breadcrumb name={LEGACY_AREA.name} />
      <header className="mt-3 flex min-w-0 items-start gap-3 border-b pb-5">
        <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground" aria-hidden="true">
          <Archive className="size-5" />
        </span>
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight break-words text-[var(--ink)]">{LEGACY_AREA.name}</h1>
          <p className="mt-1.5 max-w-prose text-sm text-muted-foreground">{LEGACY_AREA.description}</p>
        </div>
      </header>
      <p role="note" className="mt-5 rounded-md border border-[var(--attention-border)] bg-[var(--attention-surface)] px-4 py-3 text-sm">
        These categories keep their current access and are not shown in either knowledge area. Review each one, then use the
        <span className="font-medium"> ⋯ › Assign to knowledge area</span> action inside it, or clean it up manually. Nothing here is deleted or reclassified automatically.
      </p>
      {all.length > 0 && (
        <form action={basePath} role="search" className="relative mt-5 w-full sm:max-w-xs">
          <label htmlFor="collection-search" className="sr-only">Search legacy categories</label>
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input id="collection-search" type="search" name="q" defaultValue={query} placeholder="Search categories" autoComplete="off" className="h-9 pl-8" />
        </form>
      )}
      {loadError ? (
        <p role="alert" className="mt-6 text-sm text-destructive">This view could not be loaded. Please refresh this page.</p>
      ) : visible.length > 0 ? (
        <ul className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label="Legacy categories">
          {visible.map((collection) => (
            <li key={collection.id} className="flex"><CollectionCard collection={collection} timezone={timezone} /></li>
          ))}
        </ul>
      ) : (
        <div className="mt-5 rounded-lg border bg-background p-2">
          <EmptyState
            icon={FolderOpen}
            title={query ? "No categories match your search." : "No legacy knowledge left to review."}
            description={query ? "Try a different word, or clear the search." : "Every category now belongs to a knowledge area."}
          >
            {query && <Link href={basePath} className={buttonVariants({ variant: "outline" })}>Clear search</Link>}
          </EmptyState>
        </div>
      )}
    </div>
  )
}
