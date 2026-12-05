// Shape of a Campus Agent answer, shared by the server (generation, storage)
// and the client (rendering). Stored in messages.response_metadata.

export type AnswerStatus = "answered" | "partial" | "not_found" | "error"

export type AnswerSource = {
  /** e.g. "Student Handbook — Page 1" */
  label: string
  documentTitle: string
  pageNumber: number | null
  sectionTitle: string | null
  /** Link to the original notice (announcements with a source URL). */
  url?: string
}

/** Location answers: which numbered map buildings they refer to, and whether a map can be shown. */
export type LocationInfo = {
  buildingNumbers: number[]
  mapAvailable: boolean
}

export type StructuredAnswer = {
  status: AnswerStatus
  /** One or two sentences that directly answer the question. */
  summary: string
  /** Ordered steps, only when the source states a procedure. */
  steps: string[]
  /** Requirements, conditions, documents or fees the source lists. */
  requirements: string[]
  /** Other relevant information as short Markdown (bullets allowed). */
  details: string
  /** What the source does not cover, if anything. */
  gaps: string
  sources: AnswerSource[]
  /** Present only on campus location answers. */
  location?: LocationInfo
  /** A follow-up page for structured answers, e.g. "View all announcements" → /app/announcements. */
  link?: { label: string; href: string }
}

// A step's own leading number ("1. Visit…", "**2)** Pay…", "Step 3: …", "Hakbang 4 -"). Steps are
// numbered by the list, so this prefix would show twice. Decimals ("1.5 units") and amounts are
// kept: the number must be followed by its punctuation and then a space.
const STEP_NUMBER = /^\s*(?:\*\*|__)?\s*(?:(?:step|hakbang|ika)\s*-?\s*)?\d{1,2}\s*[.):\-–]?(?:\*\*|__)?\s*[.):\-–]?\s+(?=\S)/i

/** The step text without a leading step number. */
export function stripStepNumber(step: string) {
  const match = step.match(STEP_NUMBER)
  // A bare number needs punctuation ("1. Visit") or a "Step" label ("Step 1 Visit"); "3 copies of…" stays.
  if (!match || !/[.):\-–]|step|hakbang|ika/i.test(match[0])) return step.trim()
  return step.slice(match[0].length).trim()
}

/** Plain Markdown version of an answer (stored as messages.content). */
export function answerToMarkdown(a: StructuredAnswer) {
  const parts = [a.summary]
  if (a.steps.length) parts.push(a.steps.map((s, i) => `${i + 1}. ${stripStepNumber(s)}`).join("\n"))
  if (a.requirements.length) parts.push(`**Requirements**\n${a.requirements.map((r) => `- ${r}`).join("\n")}`)
  if (a.details) {
    parts.push(a.steps.length || a.requirements.length ? `**Good to know**\n${a.details}` : a.details)
  }
  if (a.status === "partial" && a.gaps) parts.push(a.gaps)
  if (a.sources.length) parts.push(`Source: ${a.sources.map((s) => (s.url ? `${s.label} (${s.url})` : s.label)).join("; ")}`)
  return parts.filter(Boolean).join("\n\n")
}
