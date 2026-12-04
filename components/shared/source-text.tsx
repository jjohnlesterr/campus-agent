import { cn } from "cn"
import { Fragment, type ReactNode } from "react"

import { type RichNode, isRichContent, richNodes } from "@/lib/knowledge/rich-text"
import { textBlocks } from "@/lib/knowledge/tables"

/**
 * Knowledge section text: source paragraphs keep their line breaks, bulleted and numbered
 * lines render as lists (keeping the source's numbers), and Markdown tables
 * (rebuilt from source PDFs) render as real tables. Wide tables scroll sideways on small
 * screens instead of squeezing their columns.
 */
export function SourceText({ text, className }: { text: string; className?: string }) {
  // Written in the rich text editor: sanitized again here and rendered from the allowlist.
  if (isRichContent(text)) return <div className={cn("rich-content", className)}>{renderRich(richNodes(text))}</div>
  return (
    <div className={cn("flex flex-col gap-3 break-words", className)}>
      {textBlocks(text).map((block, i) =>
        block.kind === "text" ? (
          <p key={i} className="whitespace-pre-line">{block.text}</p>
        ) : block.kind === "list" ? (
          block.ordered ? (
            // The source's own numbers are kept, even when they skip or restart.
            <ol key={i} className="flex list-decimal flex-col gap-1 pl-6 marker:text-muted-foreground">
              {block.items.map((item, n) => <li key={n} value={item.number ?? undefined} className="pl-1">{item.text}</li>)}
            </ol>
          ) : (
            <ul key={i} className="flex list-disc flex-col gap-1 pl-6 marker:text-muted-foreground">
              {block.items.map((item, n) => <li key={n} className="pl-1">{item.text}</li>)}
            </ul>
          )
        ) : (
          <div key={i} className="-mx-1 overflow-x-auto px-1" tabIndex={0} role="region" aria-label={`Table: ${block.header.join(", ")}`}>
            <table className="w-full min-w-max border-collapse text-left text-sm">
              <thead>
                <tr className="border-b">
                  {block.header.map((cell, c) => (
                    <th key={c} scope="col" className="min-w-28 max-w-72 bg-muted/50 px-3 py-2 align-bottom font-medium whitespace-normal text-foreground">{cell}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, r) => (
                  <tr key={r} className="border-b last:border-b-0">
                    {block.header.map((_, c) => (
                      <td key={c} className="min-w-28 max-w-72 px-3 py-2 align-top whitespace-normal">{row[c] ?? ""}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
    </div>
  )
}

/**
 * Rich section text as React elements. Only the allowlisted elements and attributes of
 * lib/knowledge/rich-text.ts exist in the tree; text is escaped by React and links were
 * checked (http(s), mailto, tel). No HTML string is ever injected.
 */
function renderRich(nodes: RichNode[]): ReactNode[] {
  return nodes.map((node, i) => {
    if (node.kind === "text") return <Fragment key={i}>{node.text}</Fragment>
    const children = renderRich(node.children)
    const style = node.attrs.align ? { textAlign: node.attrs.align } : undefined
    switch (node.tag) {
      case "br": return <br key={i} />
      case "a": return <a key={i} href={node.attrs.href} target="_blank" rel="noopener noreferrer nofollow">{children}</a>
      case "ol": return <ol key={i} start={node.attrs.start}>{children}</ol>
      case "th": case "td": {
        const Cell = node.tag
        return <Cell key={i} colSpan={node.attrs.colspan} rowSpan={node.attrs.rowspan} scope={Cell === "th" ? "col" : undefined}>{children}</Cell>
      }
      case "table":
        return <div key={i} className="rich-table" tabIndex={0} role="region" aria-label="Table"><table>{children}</table></div>
      case "p": case "h2": case "h3": case "h4": {
        // Blank lines (empty paragraphs) add no space when reading; stored content is unchanged.
        if (node.children.every((c) => c.kind === "text" ? !c.text.trim() : c.tag === "br")) return null
        const Block = node.tag
        return <Block key={i} style={style}>{children}</Block>
      }
      default: {
        const Inline = node.tag
        return <Inline key={i}>{children}</Inline>
      }
    }
  })
}
