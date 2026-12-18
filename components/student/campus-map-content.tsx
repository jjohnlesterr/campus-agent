import { Map as MapIcon } from "lucide-react"

import { CampusDirectory } from "@/components/student/campus-directory"
import { CampusMapViewer } from "@/components/student/campus-map-viewer"
import { PageHeader } from "@/components/shared/page-header"
import { directorySearchTerms } from "@/lib/campus/directory-search"
import { getActiveCampusMap, getCampusDirectory } from "@/lib/campus/locations"
import type { DbClient } from "@/lib/supabase/types"

/**
 * The official map image plus a searchable directory of buildings and the offices inside
 * them (the same records the assistant answers "Where is…?" from). Shared by /app/map
 * (the student's own session) and the public /campus-map (anonymous client); RLS and the
 * storage policy allow both to read the campus map, legend and directory.
 */
export async function CampusMapContent({ db }: { db: DbClient }) {
  const [{ map }, buildings, { data: legend }] = await Promise.all([
    getActiveCampusMap(db),
    getCampusDirectory(db),
    db.from("campus_map_legend").select("code, label").order("sort_order").order("code"),
  ])
  // Storage policy allows only the current campus map file to be signed.
  const { data: signed } =
    map && map.mime_type.startsWith("image/")
      ? await db.storage.from("documents").createSignedUrl(map.file_path, 60 * 60)
      : { data: null }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <PageHeader
        title="Campus Map"
        description="Find buildings, offices and colleges. Building numbers match the official campus map."
      />

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:items-start">
        <div className="flex flex-col gap-4 lg:sticky lg:top-6">
          {signed?.signedUrl ? (
            <CampusMapViewer src={signed.signedUrl} />
          ) : (
            <section aria-label="Campus map" className="flex aspect-[4/3] flex-col items-center justify-center gap-2 rounded-lg border border-dashed bg-muted/40 p-6 text-center">
              <MapIcon className="size-6 text-muted-foreground" aria-hidden="true" />
              <p className="font-medium">The official campus map isn&apos;t available yet</p>
              <p className="max-w-xs text-sm text-muted-foreground">Use the building list to find offices and colleges.</p>
            </section>
          )}

          {legend && legend.length > 0 && (
            <section aria-labelledby="legend-heading" className="rounded-lg border bg-background px-4 py-3">
              <h2 id="legend-heading" className="text-sm font-semibold">Map legend</h2>
              <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm sm:grid-cols-[auto_minmax(0,1fr)_auto_minmax(0,1fr)]">
                {legend.map((entry) => (
                  <div key={entry.code} className="contents">
                    <dt className="font-semibold tabular-nums">{entry.code}</dt>
                    <dd className="text-muted-foreground">{entry.label}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
        </div>

        {buildings.length > 0 ? (
          <CampusDirectory buildings={buildings} searchTerms={await directorySearchTerms(db, buildings)} />
        ) : (
          <p className="text-sm text-muted-foreground">No buildings have been added yet.</p>
        )}
      </div>
    </div>
  )
}
