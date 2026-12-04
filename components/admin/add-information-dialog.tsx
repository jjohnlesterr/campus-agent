"use client"

import { cn } from "cn"
import { CircleAlert, FileText, Globe, GraduationCap, ListPlus, LoaderCircle, PenLine, Plus, Upload, X } from "lucide-react"
import { useRouter } from "next/navigation"
import { useRef, useState } from "react"

import { addManualInformation, addTextInformation, discardUnregisteredSource, registerInformation } from "@/app/admin/documents/actions"
import { checkSourceFile, uploadSourceFile } from "@/components/admin/source-uploader"
import { Field, fieldAria, textareaClass } from "@/components/shared/form-field"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { areaForAccess } from "@/lib/knowledge/areas"
import type { KnowledgeAccess } from "@/lib/knowledge-access"
import { MAX_TEXT_SOURCE_CHARS, PDF, formatFileSize } from "@/lib/sources"

type ContentType = "sections" | "pdf" | "text"
type Errors = Partial<Record<"title" | "file" | "content" | "form", string>>

const typeOptions: { value: ContentType; label: string; hint: string; icon: typeof Upload }[] = [
  { value: "sections", label: "Write sections", hint: "Enter each question and answer yourself", icon: ListPlus },
  { value: "pdf", label: "Upload PDF", hint: "Analyze an official document", icon: Upload },
  { value: "text", label: "Paste text", hint: "Organize pasted Q&A into sections", icon: PenLine },
]

/**
 * Add information for one knowledge area: title, optional description, and its content —
 * sections written in the rich text editor (optionally with a supporting PDF as the
 * reference), a PDF to analyze, or pasted text to organize. The area (and its access) is
 * fixed; the internal category and document type are chosen on the server. After saving,
 * the information page opens, where sections are added, analyzed and reviewed.
 */
export function AddInformationButton({ area }: { area: KnowledgeAccess }) {
  const [open, setOpen] = useState(false)
  // A new form (and request id) each time the dialog opens.
  const [formKey, setFormKey] = useState(0)
  return (
    <>
      <Button size="lg" onClick={() => { setFormKey((k) => k + 1); setOpen(true) }}>
        <Plus aria-hidden="true" />
        Add information
      </Button>
      <AddInformationDialog key={formKey} area={area} open={open} onOpenChange={setOpen} />
    </>
  )
}

function AddInformationDialog({ area, open, onOpenChange }: { area: KnowledgeAccess; open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter()
  const info = areaForAccess(area)
  const AreaIcon = area === "public" ? Globe : GraduationCap
  const inputRef = useRef<HTMLInputElement>(null)
  const [requestId] = useState(() => crypto.randomUUID())
  const [type, setType] = useState<ContentType>("sections")
  const [title, setTitle] = useState("")
  const [description, setDescription] = useState("")
  const [file, setFile] = useState<File | null>(null)
  const [content, setContent] = useState("")
  const [referenceLabel, setReferenceLabel] = useState("")
  const [sourceUrl, setSourceUrl] = useState("")
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Errors>({})

  function close(next: boolean) {
    if (busy) return // never close mid-save
    onOpenChange(next)
  }

  function pick(selected: File | undefined) {
    if (!selected || busy) return
    if (inputRef.current) inputRef.current.value = ""
    const problem = checkSourceFile(selected)
    if (problem) return setErrors((e) => ({ ...e, file: problem }))
    setFile(selected)
    setErrors((e) => ({ ...e, file: undefined, form: undefined }))
  }

  function validate(): Errors {
    const next: Errors = {}
    if (title.trim().length < 2) next.title = "Enter a title (at least 2 characters)."
    if (type === "pdf" && !file) next.file = "Choose a PDF to upload."
    if (type === "text" && content.trim().length < 10) next.content = "Add the information text (at least 10 characters)."
    return next
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return // one submission at a time
    const found = validate()
    setErrors(found)
    if (Object.keys(found).length) return
    setBusy(true)
    let uploadedPath: string | null = null
    try {
      let result: { ok: true; id: string } | { ok: false; error: string }
      if ((type === "pdf" || type === "sections") && file) {
        const uploaded = await uploadSourceFile(file)
        if ("error" in uploaded) throw new Error(uploaded.error)
        uploadedPath = uploaded.filePath
        result = await registerInformation({ area, title: title.trim(), description: description.trim(), filePath: uploaded.filePath, fileName: file.name, fileSize: file.size })
      } else if (type === "sections") {
        // No supporting PDF: the sections written next are the information.
        result = await addManualInformation({ area, requestId, title, description })
      } else {
        result = await addTextInformation({ area, requestId, title, description, content, referenceLabel, sourceUrl })
      }
      if (!result.ok) {
        setErrors({ form: result.error })
        setBusy(false)
        return
      }
      router.push(`/admin/documents/${result.id}`)
    } catch (error) {
      // The server removes a file it could not register; this covers a lost connection.
      if (uploadedPath) {
        try { await discardUnregisteredSource(uploadedPath) } catch { /* referenced files are never removed */ }
      }
      setErrors({ form: error instanceof Error && error.message.startsWith("Upload failed") ? error.message : "The information could not be saved. Check your connection and try again." })
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] grid-cols-1 gap-0 overflow-y-auto p-0 sm:max-w-xl" showCloseButton={!busy}>
        <DialogHeader className="border-b px-6 pt-5 pb-4">
          <DialogTitle className="text-base font-semibold">Add information</DialogTitle>
          <DialogDescription>Saved as a draft for your review. Nothing is published automatically.</DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="flex min-w-0 flex-col gap-5 px-6 py-5" noValidate>
          {info && (
            <div className="flex items-center gap-2.5 rounded-md border bg-muted/40 px-3 py-2 text-sm">
              <AreaIcon className="size-4 shrink-0 text-[#03452b]" aria-hidden="true" />
              <span className="min-w-0">
                <span className="font-medium">{info.name}</span>
                <span className="text-muted-foreground"> · {info.classification}{area === "public" ? "" : ": verified enrolled students only"}</span>
              </span>
            </div>
          )}

          <Field id="info-title" label="Title" error={errors.title} hint="Shown to students in source citations.">
            <Input
              id="info-title"
              name="info-title"
              value={title}
              onChange={(e) => { setTitle(e.target.value); if (errors.title) setErrors((x) => ({ ...x, title: undefined })) }}
              maxLength={200}
              required
              autoFocus
              autoComplete="off"
              disabled={busy}
              placeholder={area === "public" ? "e.g. Admission Requirements" : "e.g. Grading System"}
              {...fieldAria("info-title", errors.title, true)}
            />
          </Field>

          <Field id="info-description" label="Description" optional>
            <textarea
              id="info-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              maxLength={1000}
              disabled={busy}
              className={cn(textareaClass, "min-h-0 resize-y")}
              placeholder="A short note for administrators. Not used to answer students."
            />
          </Field>

          <fieldset className="flex flex-col gap-2" disabled={busy}>
            <legend className="mb-2 text-sm font-medium">Content</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {typeOptions.map((option) => (
                <label
                  key={option.value}
                  className={cn(
                    "flex cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2.5 text-sm transition-colors has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50",
                    type === option.value ? "border-primary bg-accent/50" : "hover:bg-muted/50"
                  )}
                >
                  <input type="radio" name="content-type" value={option.value} checked={type === option.value} onChange={() => { setType(option.value); setErrors({}) }} className="sr-only" />
                  <option.icon className={cn("mt-0.5 size-4 shrink-0", type === option.value ? "text-primary" : "text-muted-foreground")} aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block font-medium">{option.label}</span>
                    <span className="block text-xs text-muted-foreground">{option.hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          {type === "pdf" || type === "sections" ? (
            <div className="flex flex-col gap-2">
              <span id="info-file-label" className="text-sm font-medium">
                {type === "sections" ? <>Supporting PDF <span className="font-normal text-muted-foreground">(optional)</span></> : "PDF file"}
              </span>
              {type === "sections" && <p className="-mt-1 text-xs text-muted-foreground">Kept as the original reference for your sections. It is not analyzed unless you choose to.</p>}
              <input ref={inputRef} id="info-file" type="file" accept={`.pdf,${PDF}`} disabled={busy} onChange={(e) => pick(e.target.files?.[0])} aria-labelledby="info-file-label" className="peer sr-only" />
              <div className="relative">
                <label
                  htmlFor="info-file"
                  onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => { e.preventDefault(); setDragging(false); pick(e.dataTransfer.files?.[0]) }}
                  className={cn(
                    "flex cursor-pointer items-center gap-3 rounded-lg border border-dashed border-input px-4 py-4 text-sm transition-colors hover:border-ring/50 hover:bg-muted/50 peer-focus-visible:border-ring peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50 peer-disabled:cursor-not-allowed peer-disabled:opacity-60",
                    dragging && "border-ring bg-accent",
                    errors.file && "border-destructive",
                    file && "pr-14"
                  )}
                >
                  {file ? (
                    <>
                      <FileText className="size-5 shrink-0 text-primary" aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{file.name}</span>
                        <span className="block text-xs text-muted-foreground">{formatFileSize(file.size)} · click or drop to replace</span>
                      </span>
                    </>
                  ) : (
                    <>
                      <Upload className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span>
                        <span className="font-medium text-primary">Choose a PDF</span>
                        <span className="text-muted-foreground"> or drag it here</span>
                        <span className="block text-xs text-muted-foreground">Text-selectable PDF, up to 25 MB</span>
                      </span>
                    </>
                  )}
                </label>
                {file && (
                  <button
                    type="button"
                    onClick={() => { setFile(null); inputRef.current?.focus() }}
                    disabled={busy}
                    aria-label="Remove file"
                    title="Remove file"
                    className="absolute top-1/2 right-3 flex size-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                )}
              </div>
              {errors.file && <p role="alert" className="text-sm text-destructive">{errors.file}</p>}
            </div>
          ) : (
            <>
              <Field id="info-content" label="Information" error={errors.content} hint="Use headings like “## Late enrollment” to separate topics. Organize turns them into draft sections.">
                <textarea
                  id="info-content"
                  value={content}
                  onChange={(e) => { setContent(e.target.value); if (errors.content) setErrors((x) => ({ ...x, content: undefined })) }}
                  maxLength={MAX_TEXT_SOURCE_CHARS}
                  disabled={busy}
                  className={cn(textareaClass, "min-h-56 resize-y font-normal leading-relaxed")}
                  placeholder={"## How do I request a Transcript of Records?\n1. Fill out the request form at the Registrar's Office.\n2. Pay the fee at the Cashier.\n3. Claim it after 5 working days."}
                  {...fieldAria("info-content", errors.content, true)}
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="info-reference" label="Source reference" optional>
                  <Input id="info-reference" value={referenceLabel} onChange={(e) => setReferenceLabel(e.target.value)} maxLength={300} autoComplete="off" disabled={busy} placeholder="e.g. Registrar Memo 2026-04" />
                </Field>
                <Field id="info-url" label="Original link" optional>
                  <Input id="info-url" type="url" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} maxLength={2000} autoComplete="off" disabled={busy} placeholder="https://" />
                </Field>
              </div>
            </>
          )}

          {errors.form && (
            <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {errors.form}
            </p>
          )}

          <DialogFooter className="-mx-6 -mb-5 mt-1 border-t px-6 py-4">
            <Button type="button" variant="outline" size="lg" disabled={busy} onClick={() => close(false)}>Cancel</Button>
            <Button type="submit" size="lg" disabled={busy} aria-busy={busy}>
              {busy && <LoaderCircle className="animate-spin" aria-hidden="true" />}
              {busy ? (file && type !== "text" ? "Uploading…" : "Saving…") : type === "sections" ? "Save and add sections" : "Save information"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
