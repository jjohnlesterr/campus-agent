/**
 * Explicit university designations, keyed by immutable Knowledge Library source ID.
 * A designation applies only to questions the source actually answers. Upload date,
 * file name, title, and card order never grant authority. Renaming a source is safe;
 * replacing it with a new source ID requires a reviewed change here.
 */
export type SourceUpdate = { sourceId: string; reason: string }

// No source is designated right now (the legacy CECT Agent FAQ was deleted on 2026-12-04).
// To designate a finalized source, add { sourceId: "<its ID>", reason: "<why>" } here.
export const SOURCE_UPDATES: readonly SourceUpdate[] = []
