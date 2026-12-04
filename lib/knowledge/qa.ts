// Numbered question-and-answer sources ("1. Where is the university located?" followed by
// its answer). Institutional sources are written this way so that each question and its
// complete answer becomes one knowledge section. For these sources the section boundaries
// are read deterministically from the text instead of being proposed by Claude:
//
// - A top-level question is a numbered line whose text ends with "?", possibly wrapped onto
//   up to three more lines ("5. What are the official contact numbers, website, and social
//   media" / "pages of WU-P?"). Numbered lines inside an answer (procedure steps, rules)
//   do not end with "?" and stay part of the answer.
// - Everything after a question, up to the next question, is its answer, across pages.
// - PDF lines keep their meaning: lines the PDF wrapped are rejoined into one paragraph or
//   list item, lists and short lines (a hymn, an address) keep their line breaks, and a
//   table laid out in columns becomes a Markdown table only when every piece of text sits
//   exactly at a column. Anything else is kept as source text and flagged for review.
// - The result is checked: numbering gaps, repeated numbers or questions, empty answers and
//   source text missing from the sections are reported, never silently accepted.
//
// Nothing is summarized, reworded or invented: section text is the source's own text.

import { type LineSegment, toMarkdownTable } from "@/lib/knowledge/tables"
import { type GuideTopic, type SourceSection, cleanTopicTitle, finishTopic, sortedPages, topicKey } from "@/lib/knowledge/topics"

/** One line of source text. PDF lines carry their positioned segments; a blank text-source line has text "". */
export type QaLine = { page: number | null; text: string; segments?: LineSegment[] }

export type QaEntry = {
  number: number
  /** The complete question, without its number ("Where is the university located?"). */
  question: string
  /** The complete answer, in the source's own words (Markdown tables for verified tables). */
  content: string
  pages: number[]
  /** A table-like layout could not be rebuilt exactly and is kept as source text. */
  tableReview: boolean
  /** A problem was found with this entry (missing text, a numbering gap after it…). */
  issues: string[]
}

export type QaStructure = {
  entries: QaEntry[]
  /** Problems found in the document's question structure. Empty when the extraction is complete. */
  issues: string[]
}

const QUESTION_START = /^(?:#{1,6}\s*)?(?:Q(?:uestion)?\s*)?(\d{1,3})\s*[.):]\s+(\S.*)$/i
const LIST_MARKER = /^(?:[•●○▪◦■□‣⁃\-–*]\s|\d{1,3}[.)]\s)/
const PAGE_NUMBER = /^(?:page\s*)?\d{1,4}(?:\s*(?:of|\/)\s*\d{1,4})?$/i
/** Columns may differ by this much (PDF units). */
const X_TOLERANCE = 3
/** A question may wrap onto at most this many further lines. */
const MAX_QUESTION_LINES = 4
/** Text before question 1 longer than this means the source is not a Q&A document. */
const MAX_PREAMBLE_CHARS = 400

const compact = (text: string) => text.normalize("NFKC").replace(/\s+/g, "")
const segmentsOf = (line: QaLine) => line.segments ?? []
const rightEdge = (line: QaLine) => Math.max(...segmentsOf(line).flatMap((s) => s.items.map((i) => i.x + i.width)))
const leftEdge = (line: QaLine) => segmentsOf(line)[0]?.x ?? 0
const topOf = (line: QaLine) => segmentsOf(line)[0]?.y ?? 0

/** Joins a line the source wrapped: "University–" + "Philippines?" has no space; other lines join with one. */
export function joinWrapped(first: string, next: string) {
  return /\p{L}[-–]$/u.test(first) ? `${first}${next}` : `${first} ${next}`
}

/** Removes running page headers and footers, and bare page numbers, from PDF lines. */
export function stripPageFurniture(lines: QaLine[]): QaLine[] {
  const pages = [...new Set(lines.map((l) => l.page))]
  const edges = new Map<number | null, QaLine[]>()
  for (const page of pages) {
    const onPage = lines.filter((l) => l.page === page && l.text.trim())
    edges.set(page, [onPage[0], onPage.at(-1)].filter((l): l is QaLine => !!l))
  }
  const shape = (text: string) => text.replace(/\d+/g, "#").replace(/\s+/g, " ").trim().toLowerCase()
  const counts = new Map<string, number>()
  for (const page of pages) for (const text of new Set((edges.get(page) ?? []).map((l) => shape(l.text)))) counts.set(text, (counts.get(text) ?? 0) + 1)
  // A line repeated at the top or bottom of most pages is a running header or footer.
  const running = new Set([...counts].filter(([, n]) => pages.length >= 3 && n >= Math.max(3, Math.ceil(pages.length * 0.6))).map(([text]) => text))
  return lines.filter((line) => {
    if (!(edges.get(line.page) ?? []).includes(line)) return true
    return !running.has(shape(line.text)) && !PAGE_NUMBER.test(line.text.trim())
  })
}

type Question = { number: number; text: string; start: number; end: number }

/** Numbered lines that read as a question, with a wrapped question rejoined. */
function findQuestions(lines: QaLine[]): Question[] {
  const questions: Question[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (segmentsOf(line).length > 1) continue // a table row, not a heading
    const match = line.text.trim().match(QUESTION_START)
    if (!match) continue
    let text = match[2].trim()
    let end = i
    while (!text.endsWith("?") && end - i < MAX_QUESTION_LINES - 1) {
      const next = lines[end + 1]
      if (!next?.text.trim() || segmentsOf(next).length > 1 || LIST_MARKER.test(next.text.trim()) || next.page !== line.page) break
      if (line.segments && Math.abs(leftEdge(next) - leftEdge(line)) > X_TOLERANCE + 30) break
      text = joinWrapped(text, next.text.trim())
      end++
    }
    if (!text.endsWith("?")) continue
    questions.push({ number: Number(match[1]), text: cleanTopicTitle(text), start: i, end })
    i = end
  }
  return questions
}

/** Spacing between the lines of one paragraph (PDF units): the smallest common line gap. */
function lineSpacing(lines: QaLine[]) {
  const gaps: number[] = []
  for (let i = 1; i < lines.length; i++) {
    const [a, b] = [lines[i - 1], lines[i]]
    if (a.page === b.page && a.segments && b.segments) {
      const gap = topOf(a) - topOf(b)
      if (gap > 4) gaps.push(gap)
    }
  }
  gaps.sort((a, b) => a - b)
  return gaps[Math.floor(gaps.length * 0.2)] ?? 14
}

/** Line spacing, each page's right text edge, and the document's left text margin (its most common line start). */
type Layout = { spacing: number; right: Map<number | null, number>; margin: number | null }

function pageLayout(lines: QaLine[]): Layout {
  const right = new Map<number | null, number>()
  const single = lines.filter((l) => segmentsOf(l).length === 1)
  for (const page of new Set(single.map((l) => l.page))) right.set(page, Math.max(...single.filter((l) => l.page === page).map(rightEdge)))
  const counts = new Map<number, number>()
  for (const l of single) counts.set(Math.round(leftEdge(l)), (counts.get(Math.round(leftEdge(l))) ?? 0) + 1)
  return { spacing: lineSpacing(lines), right, margin: [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null }
}

/** True when the PDF wrapped `line` and `next` continues the same paragraph or list item. */
function wraps(line: QaLine, next: QaLine, layout: Layout) {
  if (!line.segments || !next.segments || line.segments.length !== 1 || next.segments.length !== 1) return false
  const text = line.text.trim()
  if (LIST_MARKER.test(next.text.trim()) || text.endsWith(":")) return false
  const right = layout.right.get(line.page)
  const margin = Math.min(layout.margin ?? leftEdge(line), leftEdge(line))
  if (right === undefined || rightEdge(line) < right - (right - margin) * 0.15) return false // the line ended early
  if (next.page !== line.page) {
    // A paragraph continuing on the next page: the line filled the page width and ended mid-sentence.
    return next.page === (line.page ?? 0) + 1 && !/[.!?;:]["”’)]?$/.test(text)
  }
  const gap = topOf(line) - topOf(next)
  return gap > 0 && gap <= layout.spacing * 1.25
}

type Table = { end: number; markdown: string }

/** A line with text only in the first column continues the row above when it is set like a wrapped line. */
function continuesFirstCell(previous: QaLine, line: QaLine, layout: Layout) {
  const gap = topOf(previous) - topOf(line)
  return previous.page === line.page && layout.margin !== null && Math.abs(leftEdge(line) - layout.margin) > X_TOLERANCE && gap > 0 && gap <= layout.spacing * 1.25
}

/**
 * A table laid out in columns, starting at line `start` (its header row). Columns start where
 * the header's pieces of text start; each later line must have every piece of text at a
 * column. A line with text in the first column starts a row; a line without it continues the
 * row's wrapped cells; a first-column cell that wraps continues only at normal line spacing and
 * indented from the page margin. The table may continue on the next page (a repeated header is skipped).
 */
function readTable(lines: QaLine[], start: number, end: number, layout: Layout): Table | null {
  const header = segmentsOf(lines[start])
  if (header.length < 2) return null
  const anchors = header.map((s) => s.x)
  const headerText = compact(lines[start].text)
  const columnsOf = (line: QaLine) => {
    const columns = segmentsOf(line).map((s) => anchors.findIndex((x) => Math.abs(x - s.x) <= X_TOLERANCE))
    return columns.some((c) => c < 0) || new Set(columns).size !== columns.length ? null : columns
  }
  const rows: string[][] = [header.map((s) => s.text)]
  let last = start
  for (let i = start + 1; i <= end; i++) {
    const line = lines[i]
    const columns = columnsOf(line)
    if (!columns) break
    if (line.page !== lines[i - 1].page && compact(line.text) === headerText) { last = i; continue } // repeated header
    const segments = segmentsOf(line)
    if (columns.includes(0) && segments.length >= 2) {
      const row = anchors.map(() => "")
      columns.forEach((column, s) => { row[column] = segments[s].text })
      rows.push(row)
    } else if (rows.length > 1 && (!columns.includes(0) || continuesFirstCell(lines[i - 1], line, layout))) {
      const row = rows.at(-1)!
      columns.forEach((column, s) => { row[column] = row[column] ? joinWrapped(row[column], segments[s].text) : segments[s].text })
    } else {
      break
    }
    last = i
  }
  return rows.length >= 2 ? { end: last, markdown: toMarkdownTable(rows) } : null
}

/** An answer's lines as section text: paragraphs rejoined, lists and line breaks kept, tables rebuilt. */
function answerText(lines: QaLine[], from: number, to: number, layout: Layout) {
  const parts: string[] = []
  let tableReview = false
  for (let i = from; i <= to; i++) {
    const line = lines[i]
    const text = line.text.trim()
    if (!line.segments) {
      // Text source: the author's own lines; consecutive blank lines collapse to one.
      if (text || (parts.length && parts.at(-1) !== "")) parts.push(text)
      continue
    }
    const table = readTable(lines, i, to, layout)
    if (table) {
      parts.push(table.markdown)
      i = table.end
      continue
    }
    if (line.segments.length > 1) {
      // Columns that could not be read as a table: kept as the source text, flagged for review.
      tableReview = true
      parts.push(line.segments.map((s) => s.text).join(" "))
      continue
    }
    let paragraph = text
    while (i < to && wraps(lines[i], lines[i + 1], layout)) {
      paragraph = joinWrapped(paragraph, lines[++i].text.trim())
    }
    parts.push(paragraph)
  }
  while (parts.at(-1) === "") parts.pop()
  return { content: parts.join("\n").trim(), tableReview }
}

/** True when every piece of source text in lines `from`–`to` appears in the section text. */
function covers(content: string, lines: QaLine[], from: number, to: number) {
  // Table syntax (cell bars, divider rows) is not source text on either side.
  const plain = (text: string) => compact(text.replace(/^\s*\|(?:\s*:?-{3,}:?\s*\|)+\s*$/gm, "").replace(/\\?\|/g, ""))
  const section = plain(content)
  for (let i = from; i <= to; i++) {
    const pieces = lines[i].segments?.map((s) => s.text) ?? [lines[i].text]
    if (pieces.some((piece) => !section.includes(plain(piece)))) return false
  }
  return true
}

/**
 * Reads a numbered question-and-answer source. Returns null when the source is not one
 * (fewer than two questions, or substantial text before the first question), so other
 * sources keep the existing analysis.
 */
export function parseQaDocument(input: QaLine[]): QaStructure | null {
  const lines = stripPageFurniture(input)
  const questions = findQuestions(lines)
  if (questions.length < 2) return null
  const preamble = lines.slice(0, questions[0].start).map((l) => l.text.trim()).filter(Boolean)
  if (preamble.join(" ").length > MAX_PREAMBLE_CHARS) return null

  const layout = pageLayout(lines)
  const issues: string[] = []
  const entries: QaEntry[] = questions.map((question, index) => {
    const from = question.end + 1
    const to = (questions[index + 1]?.start ?? lines.length) - 1
    const { content, tableReview } = answerText(lines, from, to, layout)
    const pages = sortedPages(lines.slice(question.start, to + 1).map((l) => l.page))
    const entryIssues: string[] = []
    if (!content) entryIssues.push(`Question ${question.number} has no answer text.`)
    else if (!covers(content, lines, from, to)) entryIssues.push(`Some text of question ${question.number} may be missing from its section.`)
    return { number: question.number, question: question.text, content, pages, tableReview, issues: entryIssues }
  })

  // Numbering: 1, 2, 3… in order, each question once.
  if (entries[0].number !== 1) {
    issues.push(`The first question found is number ${entries[0].number}; ${entries[0].number === 2 ? "question 1 was" : `questions 1–${entries[0].number - 1} were`} not found.`)
    entries[0].issues.push("Questions before this one were not found.")
  }
  for (let i = 1; i < entries.length; i++) {
    const [previous, entry] = [entries[i - 1], entries[i]]
    if (entry.number === previous.number) {
      issues.push(`Question number ${entry.number} appears more than once.`)
      entry.issues.push(`Another question is also numbered ${entry.number}.`)
    } else if (entry.number < previous.number) {
      issues.push(`Question ${entry.number} comes after question ${previous.number}; check the order.`)
      entry.issues.push(`This question comes after question ${previous.number} in the source.`)
    } else if (entry.number > previous.number + 1) {
      const missing = entry.number - previous.number === 2 ? `Question ${previous.number + 1} was` : `Questions ${previous.number + 1}–${entry.number - 1} were`
      issues.push(`${missing} not found. It may be missing from the source, or its heading may not end with "?" and so be merged into question ${previous.number}.`)
      previous.issues.push(`The answer may include question ${previous.number + 1}, whose heading was not recognized.`)
    }
  }
  const seen = new Map<string, number>()
  for (const entry of entries) {
    const key = topicKey(entry.question)
    const first = seen.get(key)
    if (first !== undefined) {
      issues.push(`Questions ${first} and ${entry.number} have the same wording.`)
      entry.issues.push(`Question ${first} has the same wording.`)
    } else seen.set(key, entry.number)
  }
  for (const entry of entries) issues.push(...entry.issues.filter((issue) => issue.startsWith("Question ") || issue.startsWith("Some text")))
  return { entries, issues: [...new Set(issues)] }
}

/** One knowledge section per question: its complete question as the title, its complete answer as the text. */
export function topicsFromQa(structure: QaStructure, chunks: SourceSection[]): GuideTopic[] {
  const used = new Set<string>()
  return structure.entries.map((entry) => {
    let key = topicKey(entry.question)
    if (used.has(key)) key = `${key} ${entry.number}`
    used.add(key)
    // Retrieval chunks of this question (the chunker starts a chunk at each question), else of its pages.
    const own = chunks.filter((c) => c.section_title && topicKey(c.section_title) === topicKey(entry.question))
    const sections = own.length ? own : chunks.filter((c) => (entry.pages.length ? c.page_number !== null && entry.pages.includes(c.page_number) : c.page_number === null))
    const topic: GuideTopic = {
      key, title: entry.question, description: "", sections, content: entry.content, pages: entry.pages, parent: "", requirements: [], steps: [],
      ...(entry.tableReview && { tableReview: true }),
      ...(entry.issues.length && { structureReview: true }),
    }
    return finishTopic(topic, null)
  })
}
