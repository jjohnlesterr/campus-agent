// Knowledge areas: the two permanent top levels of the Knowledge Library. Each collection
// belongs to exactly one (knowledge_collections.access_area); its sources, sections and
// retrieval chunks inherit the area's access classification in the database
// (20261205090000_knowledge_areas.sql). Collections created before areas existed have no
// area: they are "legacy" and only appear in the temporary legacy view for review.
// Pure module, shared by server pages, client components and tests.

import type { KnowledgeAccess } from "@/lib/knowledge-access"

export type AreaSlug = "visitor" | "enrolled"
export type AreaRouteSlug = AreaSlug | "legacy"

export type KnowledgeArea = {
  slug: AreaSlug
  access: KnowledgeAccess
  name: string
  description: string
  audience: string
  classification: string
}

export const KNOWLEDGE_AREAS: readonly KnowledgeArea[] = [
  {
    slug: "visitor",
    access: "public",
    name: "Visitor Information",
    description: "Admission, enrollment, programs and other information the university has approved for the public.",
    audience: "Guests, visitors, applicants, registered users and verified students.",
    classification: "Public access",
  },
  {
    slug: "enrolled",
    access: "authenticated",
    name: "Enrolled Student Information",
    description: "Academic policies, standing and other information meant only for current students.",
    audience: "Verified enrolled students and administrators only.",
    classification: "Restricted access",
  },
] as const

export const LEGACY_AREA = {
  slug: "legacy" as const,
  name: "Legacy knowledge",
  description:
    "Categories created before knowledge areas. They keep their current access until you review them and assign each one to an area.",
}

export function areaBySlug(slug: unknown): KnowledgeArea | null {
  return KNOWLEDGE_AREAS.find((area) => area.slug === slug) ?? null
}

/** The area for a collection's access_area; null for a legacy (unclassified) collection. */
export function areaForAccess(access: KnowledgeAccess | null | undefined): KnowledgeArea | null {
  return access ? (KNOWLEDGE_AREAS.find((area) => area.access === access) ?? null) : null
}

export function areaHref(access: KnowledgeAccess | null | undefined) {
  return `/admin/knowledge/areas/${areaForAccess(access)?.slug ?? LEGACY_AREA.slug}`
}

/** Display name of a collection's area (legacy included), for breadcrumbs and labels. */
export function areaName(access: KnowledgeAccess | null | undefined) {
  return areaForAccess(access)?.name ?? LEGACY_AREA.name
}

/**
 * True when moving content with `from` access into a collection of area `to` makes it public
 * (restricted or legacy-restricted content entering Visitor Information). The database
 * refuses such a move unless the admin confirms it.
 */
export function movingIntoPublic(from: KnowledgeAccess, to: KnowledgeAccess | null | undefined) {
  return from === "authenticated" && to === "public"
}
