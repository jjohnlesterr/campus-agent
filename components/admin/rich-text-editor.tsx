"use client"

import { TableKit } from "@tiptap/extension-table"
import TextAlign from "@tiptap/extension-text-align"
import { Placeholder } from "@tiptap/extensions"
import { type Editor, EditorContent, useEditor, useEditorState } from "@tiptap/react"
import StarterKit from "@tiptap/starter-kit"
import { cn } from "cn"
import {
  AlignCenter, AlignLeft, AlignRight, BetweenHorizontalEnd, BetweenHorizontalStart, BetweenVerticalEnd, BetweenVerticalStart,
  Bold, Columns3, Heading2, Heading3, Italic, Link as LinkIcon, List, ListOrdered, PanelTop, Pilcrow, Redo2, RemoveFormatting,
  Rows3, Strikethrough, Table2, TableCellsMerge, TableCellsSplit, Trash2, Underline, Undo2, Unlink,
} from "lucide-react"
import { type ReactNode, useEffect, useId, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cleanPastedHtml, contentToEditorHtml, safeUrl, tsvToTableHtml } from "@/lib/knowledge/rich-text"

/**
 * Rich text editor for knowledge sections: paragraphs, headings, bold/italic/underline/
 * strikethrough, lists, alignment, links and tables, with undo and redo. Content pasted from
 * Word, Excel, Google Docs/Sheets or web pages keeps its structure (lists, tables, links)
 * and loses its styling; tab-separated rows pasted as plain text become a table. The value
 * is HTML that the server sanitizes again before saving.
 */
export function RichTextEditor({ id, initialContent, onChange, labelledBy, ariaLabel, describedBy, placeholder, invalid }: {
  id: string
  /** Stored section text (rich HTML, or older plain text that is converted for editing). */
  initialContent: string
  /** Called with the editor's HTML, or "" when it is empty. */
  onChange: (html: string) => void
  /** Id of the visible label (preferred), or an accessible name in `ariaLabel`. */
  labelledBy?: string
  ariaLabel?: string
  describedBy?: string
  placeholder?: string
  invalid?: boolean
}) {
  const editorRef = useRef<Editor | null>(null)
  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3, 4] },
        code: false, codeBlock: false, blockquote: false, horizontalRule: false,
        link: {
          openOnClick: false, autolink: true, defaultProtocol: "https",
          isAllowedUri: (url, ctx) => ctx.defaultValidate(url) && !!safeUrl(/^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`),
        },
      }),
      TextAlign.configure({ types: ["heading", "paragraph"], alignments: ["left", "center", "right", "justify"] }),
      TableKit.configure({ table: { resizable: false } }),
      Placeholder.configure({ placeholder: placeholder ?? "" }),
    ],
    content: contentToEditorHtml(initialContent),
    editorProps: {
      attributes: {
        id,
        role: "textbox",
        "aria-multiline": "true",
        ...(labelledBy ? { "aria-labelledby": labelledBy } : { "aria-label": ariaLabel ?? "Content" }),
        ...(describedBy && { "aria-describedby": describedBy }),
        ...(invalid && { "aria-invalid": "true" }),
        class: "rich-content text-sm leading-relaxed",
      },
      // Word, Excel, Google Docs/Sheets and web pages: keep structure, drop styling and anything unsafe.
      transformPastedHTML: cleanPastedHtml,
      handlePaste: (_view, event) => {
        const data = event.clipboardData
        if (!data || data.getData("text/html")) return false
        // Spreadsheet rows copied as plain text (tab-separated) become a table.
        const table = tsvToTableHtml(data.getData("text/plain"))
        if (!table || !editorRef.current) return false
        editorRef.current.chain().focus().insertContent(table).run()
        return true
      },
    },
    onUpdate: ({ editor }) => onChange(editor.isEmpty ? "" : editor.getHTML()),
  })
  useEffect(() => { editorRef.current = editor }, [editor])

  return (
    <div className={cn("rich-editor overflow-hidden rounded-md border bg-background shadow-xs focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50", invalid && "border-destructive")}>
      {editor ? <Toolbar editor={editor} /> : <div className="h-10 border-b bg-muted/30" aria-hidden="true" />}
      <EditorContent editor={editor} />
    </div>
  )
}

function Toolbar({ editor }: { editor: Editor }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      paragraph: e.isActive("paragraph") && !e.isActive("heading"),
      h2: e.isActive("heading", { level: 2 }),
      h3: e.isActive("heading", { level: 3 }),
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      strike: e.isActive("strike"),
      bullet: e.isActive("bulletList"),
      ordered: e.isActive("orderedList"),
      center: e.isActive({ textAlign: "center" }),
      right: e.isActive({ textAlign: "right" }),
      link: e.isActive("link"),
      table: e.isActive("table"),
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
      canMerge: e.can().mergeCells(),
      canSplit: e.can().splitCell(),
    }),
  })
  const [panel, setPanel] = useState<"link" | "table" | null>(null)
  const chain = () => editor.chain().focus()

  return (
    <div className="border-b bg-muted/30">
      <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-0.5 px-1.5 py-1">
        <Tool label="Paragraph" active={state.paragraph} onClick={() => chain().setParagraph().run()}><Pilcrow /></Tool>
        <Tool label="Heading" active={state.h2} onClick={() => chain().toggleHeading({ level: 2 }).run()}><Heading2 /></Tool>
        <Tool label="Subheading" active={state.h3} onClick={() => chain().toggleHeading({ level: 3 }).run()}><Heading3 /></Tool>
        <Divider />
        <Tool label="Bold" shortcut="Ctrl+B" active={state.bold} onClick={() => chain().toggleBold().run()}><Bold /></Tool>
        <Tool label="Italic" shortcut="Ctrl+I" active={state.italic} onClick={() => chain().toggleItalic().run()}><Italic /></Tool>
        <Tool label="Underline" shortcut="Ctrl+U" active={state.underline} onClick={() => chain().toggleUnderline().run()}><Underline /></Tool>
        <Tool label="Strikethrough" active={state.strike} onClick={() => chain().toggleStrike().run()}><Strikethrough /></Tool>
        <Divider />
        <Tool label="Bulleted list" active={state.bullet} onClick={() => chain().toggleBulletList().run()}><List /></Tool>
        <Tool label="Numbered list" active={state.ordered} onClick={() => chain().toggleOrderedList().run()}><ListOrdered /></Tool>
        <Divider />
        <Tool label="Align left" active={!state.center && !state.right} onClick={() => chain().unsetTextAlign().run()}><AlignLeft /></Tool>
        <Tool label="Align center" active={state.center} onClick={() => chain().setTextAlign("center").run()}><AlignCenter /></Tool>
        <Tool label="Align right" active={state.right} onClick={() => chain().setTextAlign("right").run()}><AlignRight /></Tool>
        <Divider />
        <Tool label="Link" active={state.link || panel === "link"} onClick={() => setPanel(panel === "link" ? null : "link")}><LinkIcon /></Tool>
        <Tool label="Insert table" active={panel === "table"} onClick={() => setPanel(panel === "table" ? null : "table")}><Table2 /></Tool>
        <Divider />
        <Tool label="Clear formatting" onClick={() => chain().unsetAllMarks().clearNodes().unsetTextAlign().run()}><RemoveFormatting /></Tool>
        <Tool label="Undo" shortcut="Ctrl+Z" disabled={!state.canUndo} onClick={() => chain().undo().run()}><Undo2 /></Tool>
        <Tool label="Redo" shortcut="Ctrl+Y" disabled={!state.canRedo} onClick={() => chain().redo().run()}><Redo2 /></Tool>
      </div>

      {state.table && (
        <div role="toolbar" aria-label="Table" className="flex flex-wrap items-center gap-0.5 border-t px-1.5 py-1">
          <span className="px-1.5 text-xs font-medium text-muted-foreground">Table</span>
          <Tool label="Add row above" onClick={() => chain().addRowBefore().run()}><BetweenHorizontalStart /></Tool>
          <Tool label="Add row below" onClick={() => chain().addRowAfter().run()}><BetweenHorizontalEnd /></Tool>
          <Tool label="Add column before" onClick={() => chain().addColumnBefore().run()}><BetweenVerticalStart /></Tool>
          <Tool label="Add column after" onClick={() => chain().addColumnAfter().run()}><BetweenVerticalEnd /></Tool>
          <Divider />
          <Tool label="Delete row" onClick={() => chain().deleteRow().run()}><Rows3 /></Tool>
          <Tool label="Delete column" onClick={() => chain().deleteColumn().run()}><Columns3 /></Tool>
          <Tool label="Header row on or off" onClick={() => chain().toggleHeaderRow().run()}><PanelTop /></Tool>
          <Divider />
          <Tool label="Merge cells (select cells first)" disabled={!state.canMerge} onClick={() => chain().mergeCells().run()}><TableCellsMerge /></Tool>
          <Tool label="Split cell" disabled={!state.canSplit} onClick={() => chain().splitCell().run()}><TableCellsSplit /></Tool>
          <Divider />
          <Tool label="Delete table" danger onClick={() => chain().deleteTable().run()}><Trash2 /></Tool>
        </div>
      )}

      {panel === "link" && <LinkPanel editor={editor} onClose={() => setPanel(null)} />}
      {panel === "table" && <TablePanel onInsert={(rows, cols, header) => { chain().insertTable({ rows, cols, withHeaderRow: header }).run(); setPanel(null) }} onClose={() => setPanel(null)} />}
    </div>
  )
}

function Tool({ label, shortcut, active, disabled, danger, onClick, children }: {
  label: string
  shortcut?: string
  active?: boolean
  disabled?: boolean
  danger?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      title={shortcut ? `${label} (${shortcut})` : label}
      aria-pressed={active === undefined ? undefined : active}
      disabled={disabled}
      // Keep the editor's selection: act on mouse down without moving focus to the button.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={cn("cursor-pointer text-muted-foreground [&_svg]:size-4", active && "bg-accent text-accent-foreground", danger && "hover:text-destructive")}
    >
      {children}
    </Button>
  )
}

const Divider = () => <span aria-hidden="true" className="mx-1 h-5 w-px bg-border" />

function LinkPanel({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const fieldId = useId()
  const current = editor.getAttributes("link").href as string | undefined
  const [value, setValue] = useState(current ?? "")
  const [error, setError] = useState<string | null>(null)

  function apply(event: React.FormEvent) {
    event.preventDefault()
    const raw = value.trim()
    const href = safeUrl(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`)
    if (!raw || !href) return setError("Enter a web address (https://…), an email (mailto:…) or a phone number (tel:…).")
    editor.chain().focus().extendMarkRange("link").setLink({ href }).run()
    onClose()
  }

  return (
    <form onSubmit={apply} className="flex flex-col gap-2 border-t px-3 py-2.5 sm:flex-row sm:items-end">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <Label htmlFor={fieldId} className="text-xs">Link address</Label>
        <Input id={fieldId} value={value} onChange={(e) => { setValue(e.target.value); setError(null) }} placeholder="https://www.example.edu.ph" autoComplete="off" autoFocus className="h-8 bg-background" aria-invalid={!!error} />
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      </div>
      <div className="flex gap-1.5">
        <Button type="submit" size="sm">Apply</Button>
        {current && (
          <Button type="button" variant="outline" size="sm" onClick={() => { editor.chain().focus().extendMarkRange("link").unsetLink().run(); onClose() }}>
            <Unlink aria-hidden="true" />Remove
          </Button>
        )}
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
      </div>
    </form>
  )
}

function TablePanel({ onInsert, onClose }: { onInsert: (rows: number, cols: number, header: boolean) => void; onClose: () => void }) {
  const fieldId = useId()
  const [rows, setRows] = useState(3)
  const [cols, setCols] = useState(2)
  const [header, setHeader] = useState(true)
  const clamp = (n: number) => Math.min(30, Math.max(1, Math.round(n) || 1))

  return (
    <div className="flex flex-wrap items-end gap-3 border-t px-3 py-2.5">
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${fieldId}-rows`} className="text-xs">Rows</Label>
        <Input id={`${fieldId}-rows`} type="number" min={1} max={30} value={rows} onChange={(e) => setRows(clamp(Number(e.target.value)))} className="h-8 w-20 bg-background" />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${fieldId}-cols`} className="text-xs">Columns</Label>
        <Input id={`${fieldId}-cols`} type="number" min={1} max={12} value={cols} onChange={(e) => setCols(Math.min(12, clamp(Number(e.target.value))))} className="h-8 w-20 bg-background" />
      </div>
      <label className="flex h-8 items-center gap-2 text-sm">
        <input type="checkbox" checked={header} onChange={(e) => setHeader(e.target.checked)} className="size-4 accent-[var(--primary)]" />
        Header row
      </label>
      <div className="flex gap-1.5">
        <Button type="button" size="sm" onClick={() => onInsert(rows, cols, header)}>Insert table</Button>
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
      </div>
    </div>
  )
}
