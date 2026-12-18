import { cn } from "cn"
import { ChevronRight, FileUp, Search } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"

import { CollectionMenu, LibraryCardMenu } from "@/components/admin/collection-dialogs"
import { LibraryCard } from "@/components/admin/library-card"
import { SortableSourceGrid } from "@/components/admin/sortable-source-grid"
import { AddSourceButton } from "@/components/admin/add-source-button"
import { AccessBadge } from "@/components/admin/source-access-control"
import { EmptyState } from "@/components/shared/empty-state"
import { buttonVariants } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { requireAdmin } from "@/lib/auth"
import { getBranding } from "@/lib/branding"
import { areaForAccess, areaHref, areaName } from "@/lib/knowledge/areas"
import { getCollection, getCollections } from "@/lib/knowledge/collection-area"
import { UNCATEGORIZED, collectionHref, parseCollectionId } from "@/lib/knowledge/collections"
import { LIBRARY_TABS, type LibraryEntry, type LibraryItem, buildSources, filterLibrary, libraryTab, matchesTab, orderLibrary } from "@/lib/knowledge/library"
import { collectionSourceType } from "@/lib/sources"
import { createClient } from "@/lib/supabase/server"

// Knowledge Library → one category (a knowledge_collections row): its documents and any older
// manual entries. "uncategorized" lists documents that are not in a category yet.
// Workflow: Create category → Upload document → Analyze → Review sections → Publish.
export default async function CollectionPage({ params, searchParams }: PageProps<"/admin/knowledge/collections/[id]">) {
  await requireAdmin()
  const id = parseCollectionId((await params).id)
  if (!id) notFound()
  const uncategorized = id === UNCATEGORIZED
  const search = await searchParams
  const tab = libraryTab(search.tab)
  const query = typeof search.q === "string" ? search.q.slice(0, 100) : ""
  const db = await createClient()

  let documentQuery = db.from("documents")
    .select("id, title, status, mime_type, document_type, file_path, description, summary, key_topics, updated_at, collection_id, sort_order, visibility")
    .neq("document_type", "campus_map")
  let entryQuery = db.from("guidelines")
    .select("id, title, status, description, updated_at, source_document_id, collection_id, visibility, guideline_categories(name)")
    .is("source_document_id", null)
  documentQuery = uncategorized ? documentQuery.is("collection_id", null) : documentQuery.eq("collection_id", id)
  entryQuery = uncategorized ? entryQuery.is("collection_id", null) : entryQuery.eq("collection_id", id)

  const [{ timezone }, collection, collections, documents, entries] = await Promise.all([
    getBranding(),
    uncategorized ? Promise.resolve({ data: null, error: false, areasReady: true }) : getCollection(db, id),
    getCollections(db),
    documentQuery,
    entryQuery,
  ])
  if (collection.error) throw new Error("The category could not be loaded.")
  if (!uncategorized && !collection.data) notFound()

  // Section statuses for these sources only (for counts; no section text).
  const documentIds = (documents.data ?? []).map((d) => d.id)
  const sections = documentIds.length
    ? await db.from("guidelines").select("source_document_id, status, updated_at").in("source_document_id", documentIds)
    : { data: [], error: null }
  const loadError = !!documents.error || !!entries.error || !!sections.error || collections.error

  const manual: LibraryEntry[] = (entries.data ?? []).map((s) => ({
    kind: "manual", id: s.id, title: s.title, status: s.status, category: s.guideline_categories?.name ?? null,
    description: s.description, updatedAt: s.updated_at,
  }))
  const accessById = new Map((documents.data ?? []).map((d) => [d.id, d.visibility]))
  const entryAccess = new Map((entries.data ?? []).map((e) => [e.id, e.visibility]))
  const items: LibraryItem[] = [...buildSources(documents.data ?? [], sections.data ?? []), ...manual]
  const visible = filterLibrary(items, tab, query)
  // Every source in the collection in its saved order (drag and drop saves into these positions).
  const sourceIds = orderLibrary(items).flatMap((item) => (item.kind === "source" ? [item.id] : []))

  // Small previews for image sources (private bucket → short-lived signed links).
  const images = (documents.data ?? []).filter((d) => d.mime_type.startsWith("image/") && visible.some((v) => v.id === d.id))
  const { data: signed } = images.length
    ? await db.storage.from("documents").createSignedUrls(images.map((d) => d.file_path), 60 * 60)
    : { data: [] }
  const thumbnails = new Map(images.map((d, i) => [d.id, signed?.[i]?.signedUrl ?? undefined]))

  const name = collection.data?.name ?? "Uncategorized"
  const description = uncategorized
    ? "Documents that are not in a category yet. Use the ⋯ menu on a card to move each one into a category."
    : collection.data?.description
  const basePath = collectionHref(id)
  const hrefFor = (nextTab: string) => {
    const params = new URLSearchParams()
    if (nextTab !== "all") params.set("tab", nextTab)
    if (query) params.set("q", query)
    return `${basePath}${params.size ? `?${params}` : ""}`
  }
  const moveTargets = collections.data.map(({ id, name, access_area }) => ({ id, name, access_area }))
  const collectionId = uncategorized ? null : id
  const access = collection.data?.access_area ?? null
  const area = areaForAccess(access)
  // Totals for the header: documents, and sections by status (document sections + manual entries).
  const documentCount = (documents.data ?? []).length
  const sectionCount = (status: "published" | "draft") =>
    (sections.data ?? []).filter((s) => s.status === status).length + manual.filter((m) => m.status === status).length
  const stats: [label: string, value: number][] = [
    ["Documents", documentCount],
    ["Published sections", sectionCount("published")],
    ["Draft sections", sectionCount("draft")],
  ]
  const addButtons = <AddSourceButton collectionId={collectionId} collectionType={collectionSourceType(collection.data?.name)} />

  return (
    <div data-layout="wide" className="w-full min-w-0">
      <nav aria-label="Breadcrumb" className="text-sm">
        <ol className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
          <li className="shrink-0"><Link href="/admin/knowledge" className="rounded-sm outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring">Knowledge Library</Link></li>
          <li aria-hidden="true"><ChevronRight className="size-3.5" /></li>
          <li className="min-w-0 max-w-64 truncate"><Link href={areaHref(access)} className="rounded-sm outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring">{areaName(access)}</Link></li>
          <li aria-hidden="true"><ChevronRight className="size-3.5" /></li>
          <li aria-current="page" className="min-w-0 truncate font-medium text-foreground">{name}</li>
        </ol>
      </nav>

      <header className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight break-words text-[var(--ink)]">{name}</h1>
          {description && <p className="mt-1.5 max-w-prose text-sm text-muted-foreground">{description}</p>}
          <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {area ? (
              <>
                <AccessBadge access={area.access} />
                <span>Inherited from {area.name}: every document and section here is {area.access === "public" ? "public" : "not shown on the public site (restricted, awaiting public review)"}.</span>
              </>
            ) : (
              <span>Legacy: not in a knowledge area. Each document keeps its own access until this category is assigned to an area.</span>
            )}
          </p>
        </div>
        {collection.data && <CollectionMenu collection={collection.data} sourceCount={items.length} access={access} canAssign={collections.areasReady} />}
      </header>

      {!loadError && (
        <dl aria-label="Category summary" className="mt-4 grid grid-cols-3 divide-x rounded-lg border bg-background sm:max-w-lg">
          {stats.map(([label, value]) => (
            <div key={label} className="min-w-0 px-4 py-3">
              <dt className="truncate text-xs text-muted-foreground">{label}</dt>
              <dd className="mt-0.5 text-lg font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t pt-6">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">Source documents</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">Upload a document, analyze it, review the draft sections, then publish them. Only Published sections are used by WUP Agent.</p>
        </div>
        <div className="flex flex-wrap gap-2">{addButtons}</div>
      </div>

      <div className="mt-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <nav aria-label="Filter documents" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 lg:pb-0">
          {LIBRARY_TABS.map(({ value, label }) => {
            const count = items.filter((item) => matchesTab(item, value)).length
            return (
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
                <span className="text-xs tabular-nums opacity-70">{count}</span>
              </Link>
            )
          })}
        </nav>
        <form action={basePath} role="search" className="relative w-full lg:w-72">
          {tab !== "all" && <input type="hidden" name="tab" value={tab} />}
          <label htmlFor="library-search" className="sr-only">Search documents in this category</label>
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input id="library-search" type="search" name="q" defaultValue={query} placeholder="Search documents" className="h-9 pl-8" />
        </form>
      </div>

      {loadError ? (
        <p role="alert" className="mt-6 text-sm text-destructive">This category could not be loaded. Please refresh this page.</p>
      ) : visible.length > 0 ? (
        <SortableSourceGrid
          collectionId={collectionId}
          sourceIds={sourceIds}
          cards={visible.map((item) => ({
            id: item.id,
            title: item.title,
            sortable: item.kind === "source",
            node: (
              <LibraryCard
                item={item}
                timezone={timezone}
                thumbnailUrl={thumbnails.get(item.id)}
                access={item.kind === "source" ? accessById.get(item.id) : undefined}
                menu={<LibraryCardMenu kind={item.kind} id={item.id} title={item.title} description={item.description} currentCollectionId={collectionId} collections={moveTargets} access={(item.kind === "source" ? accessById.get(item.id) : entryAccess.get(item.id)) ?? "authenticated"} />}
              />
            ),
          }))}
        />
      ) : (
        <div className="mt-5 rounded-lg border bg-background p-2">
          <EmptyState
            icon={FileUp}
            title={query ? "Nothing matches your search." : items.length ? "Nothing here yet." : "No documents in this category yet."}
            description={
              query
                ? "Try a different word, or clear the search to see everything in this category."
                : items.length
                  ? "Choose another filter to see the other documents."
                  : "Upload an official PDF to get started. Nothing is published automatically."
            }
          >
            {query && <Link href={tab === "all" ? basePath : `${basePath}?tab=${tab}`} className={buttonVariants({ variant: "outline" })}>Clear search</Link>}
            {!query && !items.length && (
              <>
                <ol aria-label="How it works" className="flex flex-wrap justify-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                  {["Upload document", "Analyze document", "Review sections", "Publish"].map((step, i) => (
                    <li key={step} className="flex items-center gap-2">
                      {i > 0 && <ChevronRight className="size-3" aria-hidden="true" />}
                      <span><span className="font-medium text-foreground/80">{i + 1}.</span> {step}</span>
                    </li>
                  ))}
                </ol>
                <div className="flex flex-wrap justify-center gap-2">{addButtons}</div>
              </>
            )}
          </EmptyState>
        </div>
      )}
    </div>
  )
}
