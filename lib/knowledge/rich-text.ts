// Rich knowledge section text (the admin's rich text editor).
//
// Sections written or edited in the editor are stored in `guidelines.content` as a small,
// sanitized HTML subset: paragraphs, headings, bold/italic/underline/strikethrough, links,
// bulleted and numbered lists, and tables (with header cells and merged cells). Text
// extracted from PDFs keeps its existing plain-text/Markdown form; `isRichContent` tells
// them apart, and both render and search the same way.
//
// Safety: every piece of HTML (pasted, saved or rendered) goes through `sanitizeNodes`, an
// allowlist converter that keeps only the elements and attributes above. Scripts, styles,
// event handlers, embedded content and unsafe links are removed; it never uses the DOM, so
// it runs the same on the server (saving) and in the browser (rendering, pasting).
//
// Search: Postgres full-text search ignores HTML tags, so the stored HTML is searchable as
// is (title included, via the existing search vector). Claude receives `richToRetrievalText`:
// readable text with Markdown tables in which every cell keeps its own header and merged
// cells are repeated in each row and column they cover, so no value loses its context.

import type { ChildNode, Element } from "domhandler"
import { parseDocument } from "htmlparser2"

import { textBlocks, toMarkdownTable } from "@/lib/knowledge/tables"

type Align = "center" | "right" | "justify"
export type RichElement = {
  kind: "element"
  tag: "p" | "h2" | "h3" | "h4" | "strong" | "em" | "u" | "s" | "a" | "br" | "ul" | "ol" | "li" | "table" | "thead" | "tbody" | "tr" | "th" | "td"
  /** Only: href (a), start (ol), colspan/rowspan (th, td), align (p, h2–h4). */
  attrs: { href?: string; start?: number; colspan?: number; rowspan?: number; align?: Align }
  children: RichNode[]
}
export type RichNode = { kind: "text"; text: string } | RichElement

const BLOCK = new Set(["p", "h2", "h3", "h4", "ul", "ol", "table"])
const RENAME: Record<string, RichElement["tag"]> = {
  p: "p", h1: "h2", h2: "h2", h3: "h3", h4: "h4", h5: "h4", h6: "h4",
  strong: "strong", b: "strong", em: "em", i: "em", u: "u", ins: "u", s: "s", strike: "s", del: "s",
  a: "a", br: "br", ul: "ul", ol: "ol", li: "li",
  table: "table", thead: "thead", tbody: "tbody", tfoot: "tbody", tr: "tr", th: "th", td: "td",
}
/** Removed together with everything inside them. */
const DROP = new Set([
  "script", "style", "iframe", "frame", "frameset", "object", "embed", "applet", "noscript", "template", "svg", "math",
  "head", "title", "meta", "link", "base", "form", "input", "button", "select", "option", "textarea", "canvas",
  "video", "audio", "source", "track", "img", "picture", "map", "area", "xml", "colgroup", "col", "dialog",
])
/** Containers whose content is kept as its own paragraph (or unwrapped when it holds blocks). */
const CONTAINER = new Set(["div", "section", "article", "header", "footer", "main", "aside", "nav", "blockquote", "center", "address", "figure", "figcaption", "dd", "dt", "dl", "pre", "caption", "details", "summary"])

const SAFE_URL = /^(?:https?:\/\/|mailto:|tel:)/i
const MAX_SPAN = 50

/** A link target that is safe to keep: absolute http(s), mailto and tel only. */
export function safeUrl(value: string | undefined): string | null {
  // Browsers ignore control characters and whitespace inside a scheme ("java\nscript:").
  const url = (value ?? "").replace(/[\u0000- \u007f-\u009f]/g, "")
  return url && SAFE_URL.test(url) && url.length <= 2000 ? url : null
}

const styleOf = (el: Element) => (el.attribs.style ?? "").toLowerCase().replace(/\s+/g, "")
function alignOf(el: Element): Align | undefined {
  const value = styleOf(el).match(/text-align:(center|right|justify)/)?.[1] ?? el.attribs.align?.toLowerCase()
  return value === "center" || value === "right" || value === "justify" ? value : undefined
}
function spanAttr(value: string | undefined) {
  const n = Number(value)
  return Number.isInteger(n) && n > 1 ? Math.min(n, MAX_SPAN) : undefined
}

const text = (value: string): RichNode => ({ kind: "text", text: value })
const element = (tag: RichElement["tag"], children: RichNode[], attrs: RichElement["attrs"] = {}): RichElement => ({ kind: "element", tag, attrs, children })
const isBlock = (node: RichNode) => node.kind === "element" && BLOCK.has(node.tag)
const isBlank = (node: RichNode) => node.kind === "text" && !node.text.trim()

/** Removes leading and trailing spaces of a run of inline content. */
function trimEdges(nodes: RichNode[]): RichNode[] {
  const out = [...nodes]
  while (out.length && isBlank(out[0])) out.shift()
  while (out.length && (isBlank(out.at(-1)!) || (out.at(-1)!.kind === "element" && (out.at(-1) as RichElement).tag === "br"))) out.pop()
  const first = out[0]
  if (first?.kind === "text") out[0] = text(first.text.replace(/^[ \t\r\n]+/, ""))
  const last = out.at(-1)
  if (last?.kind === "text") out[out.length - 1] = text(last.text.replace(/[ \t\r\n]+$/, ""))
  return out
}

/** Blocks only: runs of inline content become paragraphs; blank runs are dropped. */
function asBlocks(nodes: RichNode[]): RichNode[] {
  const out: RichNode[] = []
  let run: RichNode[] = []
  const flush = () => {
    const inline = trimEdges(run)
    if (inline.some((n) => !isBlank(n))) out.push(element("p", inline))
    run = []
  }
  for (const node of nodes) {
    if (isBlock(node)) { flush(); out.push(node) } else run.push(node)
  }
  flush()
  return out
}

/** Inline only: block content inside a paragraph or heading is flattened onto new lines. */
function asInline(nodes: RichNode[]): RichNode[] {
  return nodes.flatMap((node, i) => {
    if (!isBlock(node)) return [node]
    const inner = node.kind === "element" ? plainInline(node) : []
    return i > 0 ? [element("br", []), ...inner] : inner
  })
}
function plainInline(node: RichElement): RichNode[] {
  if (node.tag === "p" || node.tag.startsWith("h")) return node.children
  return [text(nodeText(node, " "))]
}

/** Content of a list item or table cell: inline content, or blocks when it holds any. */
const cellContent = (nodes: RichNode[]) => (nodes.some(isBlock) ? asBlocks(nodes) : trimEdges(nodes))

// Microsoft Word puts list items in paragraphs (style "mso-list:l0 level1 lfo1") with the
// bullet or number as text inside <![if !supportLists]>…<![endif]>. They are rebuilt as lists.
type WordItem = { list: string; level: number; marker: string; children: RichNode[] }
const wordList = (node: ChildNode) => node.type === "tag" && (node as Element).name === "p" && /mso-list:\s*l\d+/i.test((node as Element).attribs.style ?? "")
const ORDERED_MARKER = /^\(?(\d{1,3}|[a-z]{1,3}|[ivxlc]{1,6})[.)]/i

function buildWordList(items: WordItem[]): RichNode[] {
  const ordered = (item: WordItem) => ORDERED_MARKER.test(item.marker)
  const listFor = (item: WordItem) => {
    const start = Number(item.marker.match(/^\(?(\d{1,3})[.)]/)?.[1])
    return element(ordered(item) ? "ol" : "ul", [], ordered(item) && start > 1 ? { start } : {})
  }
  const roots: RichElement[] = []
  const stack: { level: number; list: RichElement }[] = []
  for (const item of items) {
    while (stack.length && stack.at(-1)!.level > item.level) stack.pop()
    let top = stack.at(-1)
    if (!top || top.level < item.level || (top.level === item.level && (top.list.tag === "ol") !== ordered(item))) {
      if (top && top.level === item.level) stack.pop()
      const list = listFor(item)
      const parent = stack.at(-1)
      const parentItem = parent?.list.children.at(-1)
      if (parent && parentItem?.kind === "element") parentItem.children.push(list)
      else roots.push(list)
      top = { level: item.level, list }
      stack.push(top)
    }
    top.list.children.push(element("li", trimEdges(item.children)))
  }
  return roots
}

/** Converts parsed HTML to the allowlisted structure. */
function convertChildren(nodes: ChildNode[]): RichNode[] {
  const out: RichNode[] = []
  for (let i = 0; i < nodes.length; i++) {
    if (wordList(nodes[i])) {
      const items: WordItem[] = []
      let j = i
      for (; j < nodes.length; j++) {
        const node = nodes[j]
        if (node.type === "text" && !(node as unknown as { data: string }).data.trim()) continue
        if (!wordList(node)) break
        const el = node as Element
        const style = el.attribs.style ?? ""
        const { marker, rest } = wordMarker(el.children)
        items.push({ list: style.match(/mso-list:\s*(l\d+)/i)![1], level: Number(style.match(/level(\d+)/i)?.[1] ?? 1), marker, children: convertChildren(rest) })
        i = j
      }
      // A different Word list (another lN id) starts a new list.
      let start = 0
      for (let k = 1; k <= items.length; k++) {
        if (k === items.length || items[k].list !== items[start].list) {
          out.push(...buildWordList(items.slice(start, k)))
          start = k
        }
      }
      continue
    }
    out.push(...convertNode(nodes[i]))
  }
  return out
}

/** The bullet or number Word prints before a list item, and the item's content without it. */
function wordMarker(children: ChildNode[]): { marker: string; rest: ChildNode[] } {
  let marker = ""
  let skipping = false
  const rest: ChildNode[] = []
  for (const child of children) {
    const data = child.type === "directive" || child.type === "comment" ? String((child as unknown as { data: string }).data) : ""
    if (/\[if !supportLists\]/i.test(data)) { skipping = true; continue }
    if (/\[endif\]/i.test(data) && skipping) { skipping = false; continue }
    const ignore = child.type === "tag" && /mso-list:\s*ignore/i.test((child as Element).attribs.style ?? "")
    if (skipping || ignore) { marker += rawText(child); continue }
    rest.push(child)
  }
  return { marker: marker.replace(/[\s ]+/g, " ").trim(), rest }
}

function rawText(node: ChildNode): string {
  if (node.type === "text") return (node as unknown as { data: string }).data
  return "children" in node ? (node as Element).children.map(rawText).join("") : ""
}

function convertNode(node: ChildNode): RichNode[] {
  if (node.type === "text") return [text((node as unknown as { data: string }).data.replace(/[ \t\r\n\f]+/g, " "))]
  if (node.type !== "tag") return [] // comments, directives, scripts, styles, CDATA
  const el = node as Element
  const name = el.name.toLowerCase()
  if (DROP.has(name)) return []
  const children = () => convertChildren(el.children)

  if (CONTAINER.has(name)) {
    const inner = name === "pre" ? preformatted(el) : children()
    return inner.some(isBlock) ? asBlocks(inner) : inner.some((n) => !isBlank(n)) ? [element("p", trimEdges(inner), { align: alignOf(el) })] : []
  }
  if (name === "span" || name === "font" || (name === "b" && /font-weight:(normal|400)/.test(styleOf(el)))) {
    // Google Docs marks formatting with styles: keep bold, italic, underline and strikethrough.
    const style = styleOf(el)
    let inner = children()
    if (/text-decoration[^;]*line-through/.test(style)) inner = [element("s", inner)]
    if (/text-decoration[^;]*underline/.test(style)) inner = [element("u", inner)]
    if (/font-style:italic/.test(style)) inner = [element("em", inner)]
    if (/font-weight:(bold|[6-9]00)/.test(style)) inner = [element("strong", inner)]
    return inner
  }
  const tag = RENAME[name]
  if (!tag) return children() // unknown wrapper (o:p, google-sheets-html-origin…): keep its content

  switch (tag) {
    case "br":
      return [element("br", [])]
    case "a": {
      const href = safeUrl(el.attribs.href)
      return href ? [element("a", asInline(children()), { href })] : children()
    }
    case "p": case "h2": case "h3": case "h4": {
      const inner = trimEdges(asInline(children()))
      return inner.some((n) => !isBlank(n)) ? [element(tag, inner, { align: alignOf(el) })] : []
    }
    case "ul": case "ol": {
      const items = children().flatMap((child): RichNode[] =>
        child.kind === "element" && child.tag === "li" ? [child] : isBlank(child) ? [] : [element("li", cellContent([child]))])
      if (!items.length) return []
      const start = tag === "ol" ? Number(el.attribs.start) : NaN
      return [element(tag, items, Number.isInteger(start) && start > 1 ? { start } : {})]
    }
    case "li":
      return [element("li", cellContent(children()))]
    case "table":
      return table(el)
    case "th": case "td":
      return [element(tag, cellContent(children()), { colspan: spanAttr(el.attribs.colspan), rowspan: spanAttr(el.attribs.rowspan) })]
    default:
      return [element(tag, asInline(children()))]
  }
}

/** Preformatted text keeps its line breaks. */
function preformatted(el: Element): RichNode[] {
  return rawText(el).split(/\r?\n/).flatMap((line, i) => (i ? [element("br", []), text(line)] : [text(line)]))
}

/** A table: its rows (from thead/tbody/tfoot), with a caption kept as a paragraph before it. */
function table(el: Element): RichNode[] {
  const before: RichNode[] = []
  const rows: RichElement[] = []
  const collect = (nodes: ChildNode[]) => {
    for (const node of nodes) {
      if (node.type !== "tag") continue
      const child = node as Element
      const name = child.name.toLowerCase()
      if (name === "caption") before.push(...convertNode(child))
      else if (name === "thead" || name === "tbody" || name === "tfoot") collect(child.children)
      else if (name === "tr") {
        const cells = convertChildren(child.children).filter((c): c is RichElement => c.kind === "element" && (c.tag === "th" || c.tag === "td"))
        if (cells.length) rows.push(element("tr", cells))
      } else if (!DROP.has(name)) before.push(...asBlocks(convertNode(child)))
    }
  }
  collect(el.children)
  return rows.length ? [...before, element("table", [element("tbody", rows)])] : before
}

function parse(html: string) {
  return parseDocument(html, { decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: true }).children
}

/** Sanitized structure of HTML (blocks at the top level). Use for rendering. */
export function richNodes(html: string): RichNode[] {
  return asBlocks(convertChildren(parse(html)))
}

const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

export function serializeRich(nodes: RichNode[]): string {
  return nodes.map((node) => {
    if (node.kind === "text") return escapeHtml(node.text)
    if (node.tag === "br") return "<br>"
    const { href, start, colspan, rowspan, align } = node.attrs
    const attrs = [
      href && ` href="${escapeHtml(href)}"`,
      start && ` start="${start}"`,
      colspan && ` colspan="${colspan}"`,
      rowspan && ` rowspan="${rowspan}"`,
      align && ` style="text-align: ${align}"`,
    ].filter(Boolean).join("")
    return `<${node.tag}${attrs}>${serializeRich(node.children)}</${node.tag}>`
  }).join("")
}

/** Allowlisted HTML: the only form in which rich section text is stored. */
export function sanitizeRichHtml(html: string): string {
  return serializeRich(richNodes(html))
}

/** True for section text written in the rich text editor (stored as sanitized HTML). */
export function isRichContent(content: string) {
  return /^\s*<(?:p|h[1-6]|ul|ol|table)[\s>]/i.test(content)
}

/** Prepares clipboard HTML from Word, Excel, Google Docs/Sheets or web pages for the editor. */
export function cleanPastedHtml(html: string): string {
  // Word and Excel wrap the copied fragment in a full document; only <body> matters.
  const body = html.match(/<body[^>]*>([\s\S]*)<\/body>/i)?.[1] ?? html
  return sanitizeRichHtml(body.replace(/<!--(?:Start|End)Fragment-->/gi, ""))
}

/** Tab-separated rows copied from a spreadsheet (as plain text), as a table; null when it isn't one. */
export function tsvToTableHtml(value: string): string | null {
  const rows: string[][] = [[]]
  let cell = ""
  let quoted = false
  const input = value.replace(/\r\n?/g, "\n").replace(/\n+$/, "")
  for (let i = 0; i < input.length; i++) {
    const c = input[i]
    if (quoted) {
      if (c === '"' && input[i + 1] === '"') { cell += '"'; i++ }
      else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"' && cell === "") quoted = true
    else if (c === "\t") { rows.at(-1)!.push(cell); cell = "" }
    else if (c === "\n") { rows.at(-1)!.push(cell); cell = ""; rows.push([]) }
    else cell += c
  }
  rows.at(-1)!.push(cell)
  const width = Math.max(...rows.map((r) => r.length))
  if (width < 2 || rows.length < 1 || !input.includes("\t")) return null
  const cells = (row: string[]) => Array.from({ length: width }, (_, i) => `<td>${(row[i] ?? "").split("\n").map((line) => `<p>${escapeHtml(line.trim())}</p>`).join("")}</td>`).join("")
  return `<table><tbody>${rows.map((row) => `<tr>${cells(row)}</tr>`).join("")}</tbody></table>`
}

/** Text of a node; blocks end a line, table cells are separated by `cellSeparator`. */
function nodeText(node: RichNode, cellSeparator = " | "): string {
  if (node.kind === "text") return node.text
  if (node.tag === "br") return "\n"
  const inner = node.children.map((c) => nodeText(c, cellSeparator))
  if (node.tag === "tr") return inner.join(cellSeparator)
  if (node.tag === "table" || node.tag === "tbody" || node.tag === "thead" || node.tag === "ul" || node.tag === "ol") return inner.join("\n")
  return inner.join(node.children.some(isBlock) ? "\n" : "")
}

/** Plain text of rich content (summaries, empty checks). */
export function richToPlainText(html: string) {
  return richNodes(html).map((n) => nodeText(n)).join("\n").replace(/[ \t ]+/g, " ").replace(/ *\n */g, "\n").trim()
}

/** Rows of a table with merged cells expanded: a merged value appears in every cell it covers. */
export function tableGrid(tableNode: RichElement): { rows: string[][]; header: boolean } {
  const rows = tableNode.children.flatMap((c) => (c.kind === "element" && c.tag === "tbody" ? c.children : [c]))
    .filter((r): r is RichElement => r.kind === "element" && r.tag === "tr")
  const grid: string[][] = []
  rows.forEach((row, r) => {
    grid[r] ??= []
    let col = 0
    for (const cell of row.children) {
      if (cell.kind !== "element") continue
      while (grid[r][col] !== undefined) col++
      const value = inlineText(cell)
      for (let dr = 0; dr < (cell.attrs.rowspan ?? 1); dr++) {
        for (let dc = 0; dc < (cell.attrs.colspan ?? 1); dc++) {
          (grid[r + dr] ??= [])[col + dc] = value
        }
      }
      col += cell.attrs.colspan ?? 1
    }
  })
  const width = Math.max(0, ...grid.map((r) => r.length))
  const first = rows[0]?.children ?? []
  return {
    rows: grid.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? "")),
    header: first.length > 0 && first.every((c) => c.kind === "element" && c.tag === "th"),
  }
}

/** Inline text with links as "text (url)", for retrieval. */
function inlineText(node: RichNode): string {
  if (node.kind === "text") return node.text
  if (node.tag === "br") return "\n"
  const inner = node.children.map(inlineText).join(node.children.some(isBlock) ? "\n" : "")
  if (node.tag === "a" && node.attrs.href) {
    const href = node.attrs.href.replace(/^mailto:/i, "")
    return inner.includes(href) ? inner : `${inner} (${href})`
  }
  return inner
}

function retrievalBlock(node: RichNode, depth = 0): string {
  if (node.kind === "text") return node.text
  switch (node.tag) {
    case "h2": return `## ${inlineText(node)}`
    case "h3": return `### ${inlineText(node)}`
    case "h4": return `#### ${inlineText(node)}`
    case "ul": case "ol": {
      const start = node.attrs.start ?? 1
      return node.children.map((li, i) => {
        if (li.kind !== "element") return ""
        const marker = node.tag === "ol" ? `${start + i}.` : "-"
        const own = li.children.filter((c) => !(c.kind === "element" && (c.tag === "ul" || c.tag === "ol")))
        const nested = li.children.filter((c) => c.kind === "element" && (c.tag === "ul" || c.tag === "ol"))
        const line = `${"  ".repeat(depth)}${marker} ${own.map(inlineText).join(" ").replace(/\s*\n\s*/g, " ").trim()}`
        return [line, ...nested.map((n) => retrievalBlock(n, depth + 1))].join("\n")
      }).join("\n")
    }
    case "table": {
      const { rows } = tableGrid(node)
      const flat = rows.map((r) => r.map((c) => c.replace(/\s*\n\s*/g, " ").trim()))
      return flat.length ? toMarkdownTable(flat.length === 1 ? [flat[0].map(() => ""), flat[0]] : flat) : ""
    }
    default: return inlineText(node)
  }
}

/**
 * Section text as Claude reads it: plain readable text, Markdown tables (first row as the
 * header, merged cells repeated), lists with their numbers, links with their address.
 * Non-rich (extracted) text is returned unchanged.
 */
export function richToRetrievalText(content: string) {
  if (!isRichContent(content)) return content
  return richNodes(content).map((n) => retrievalBlock(n)).filter((b) => b.trim()).join("\n").trim()
}

/** Existing plain-text/Markdown section text as editor HTML, so it can be edited as rich text. */
export function contentToEditorHtml(content: string) {
  if (!content.trim()) return ""
  if (isRichContent(content)) return sanitizeRichHtml(content)
  return textBlocks(content).map((block) => {
    if (block.kind === "text") return block.text.split("\n").filter((l) => l.trim()).map((l) => `<p>${escapeHtml(l.trim())}</p>`).join("")
    if (block.kind === "list") {
      const start = block.ordered && block.items[0]?.number && block.items[0].number > 1 ? ` start="${block.items[0].number}"` : ""
      return `<${block.ordered ? "ol" : "ul"}${start}>${block.items.map((i) => `<li><p>${escapeHtml(i.text)}</p></li>`).join("")}</${block.ordered ? "ol" : "ul"}>`
    }
    const head = `<tr>${block.header.map((c) => `<th><p>${escapeHtml(c)}</p></th>`).join("")}</tr>`
    const body = block.rows.map((r) => `<tr>${block.header.map((_, i) => `<td><p>${escapeHtml(r[i] ?? "")}</p></td>`).join("")}</tr>`).join("")
    return `<table><tbody>${head}${body}</tbody></table>`
  }).join("")
}

/** Stored form of section text from the editor: sanitized HTML, or "" when it has no text. */
export function normalizeSectionContent(content: string) {
  if (!isRichContent(content)) return content.trim()
  const html = sanitizeRichHtml(content)
  return richToPlainText(html) ? html : ""
}
