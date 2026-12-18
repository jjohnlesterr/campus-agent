"use client"

import { cn } from "cn"
import { Folder, FolderInput, FolderPlus, Globe, GraduationCap, Layers, Loader2, MoreHorizontal, Pencil, Trash2 } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"

import { assignCollectionArea, createCollection, deleteCollection, moveToCollection, updateCollection } from "@/app/admin/knowledge/collections/actions"
import { EditSourceDetailsDialog } from "@/components/admin/source-details-dialog"
import { Field, fieldAria, selectClass, textareaClass } from "@/components/shared/form-field"
import { useToast } from "@/components/shared/toast"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { KNOWLEDGE_AREAS, areaForAccess, areaHref, movingIntoPublic } from "@/lib/knowledge/areas"
import { collectionHref, nonEmptyCollectionMessage } from "@/lib/knowledge/collections"
import type { KnowledgeAccess } from "@/lib/knowledge-access"

/** A move target. access_area null: a legacy collection (not in a knowledge area). */
export type CollectionOption = { id: string; name: string; access_area: KnowledgeAccess | null }
type Result = { ok: true } | { ok: false; error: string }

/** Runs a server action, keeping the dialog open with the error if it fails. */
function useAction() {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  function run<T extends Result>(action: () => Promise<T>, onDone: (result: T & { ok: true }) => void) {
    setError(null)
    startTransition(async () => {
      try {
        const result = await action()
        if (!result.ok) return setError(result.error)
        onDone(result as T & { ok: true })
        router.refresh()
      } catch {
        setError("The request could not be completed. Refresh the page to check the current state.")
      }
    })
  }
  return { pending, error, setError, run, router }
}

/**
 * Category name + optional description. Creates a category (a knowledge_collections row) in
 * `area`, or edits `collection` when given. After creating, opens the new category.
 */
function CollectionFormDialog({ open, onOpenChange, collection, area }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  collection?: { id: string; name: string; description: string | null }
  /** Knowledge area a new category is created in (required when creating). */
  area?: KnowledgeAccess
}) {
  const areaInfo = areaForAccess(area)
  const { pending, error, setError, run, router } = useAction()
  const [name, setName] = useState(collection?.name ?? "")
  const [description, setDescription] = useState(collection?.description ?? "")
  const [nameError, setNameError] = useState<string | undefined>()
  const AreaIcon = areaInfo?.access === "public" ? Globe : GraduationCap

  function close(next: boolean) {
    if (pending) return
    if (!next) {
      setError(null)
      setNameError(undefined)
      setName(collection?.name ?? "")
      setDescription(collection?.description ?? "")
    }
    onOpenChange(next)
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (name.trim().length < 2) return setNameError("Enter a category name (at least 2 characters).")
    setNameError(undefined)
    const input = { name, description }
    if (collection) run(() => updateCollection(collection.id, input), () => onOpenChange(false))
    else if (area) run(() => createCollection({ ...input, area }), (result) => router.push(collectionHref(result.id)))
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-md" showCloseButton={!pending}>
        <DialogHeader>
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-accent text-[#03452b]" aria-hidden="true">
              <Folder className="size-5" />
            </span>
            <div className="flex min-w-0 flex-col gap-1">
              <DialogTitle>{collection ? "Edit category" : "Create category"}</DialogTitle>
              <DialogDescription>
                {collection
                  ? "Update the category name or description. Its documents and their access stay the same."
                  : "Categories organize related university information, such as admission requirements or academic policies. You can upload documents into it right after."}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          {!collection && areaInfo && (
            <div className="flex items-start gap-2.5 rounded-md border bg-muted/40 px-3 py-2.5 text-sm">
              <AreaIcon className="mt-0.5 size-4 shrink-0 text-[#03452b]" aria-hidden="true" />
              <div className="min-w-0">
                <p className="font-medium">{areaInfo.name}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground/80">{areaInfo.classification}.</span>{" "}
                  {areaInfo.access === "public"
                    ? "Documents and sections in this category will be public."
                    : "Documents and sections in this category will be restricted: not shown on the public site or used by the public assistant."}
                </p>
              </div>
            </div>
          )}
          <Field id="collection-name" label="Category name" error={nameError}>
            <Input
              id="collection-name"
              value={name}
              onChange={(e) => { setName(e.target.value); if (nameError) setNameError(undefined) }}
              maxLength={100}
              required
              autoFocus
              disabled={pending}
              placeholder={area === "public" ? "e.g. Admission and Application" : "e.g. Academic Policies"}
              {...fieldAria("collection-name", nameError)}
            />
          </Field>
          <Field id="collection-description" label="Description" optional>
            <textarea
              id="collection-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={500}
              disabled={pending}
              className={cn(textareaClass, "min-h-20")}
              placeholder={area === "public" ? "e.g. Admission requirements and application steps." : "e.g. Grading system and academic standing rules."}
            />
          </Field>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" size="lg" disabled={pending} onClick={() => close(false)}>Cancel</Button>
            <Button type="submit" size="lg" disabled={pending}>
              {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
              {pending ? (collection ? "Saving…" : "Creating…") : collection ? "Save changes" : "Create category"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Creates a category in one knowledge area. */
export function CreateCollectionButton({ area }: { area: KnowledgeAccess }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button size="lg" onClick={() => setOpen(true)}>
        <FolderPlus aria-hidden="true" />
        Create category
      </Button>
      <CollectionFormDialog open={open} onOpenChange={setOpen} area={area} />
    </>
  )
}

/**
 * Edit / Delete for one collection. Deleting is refused while it has sources. A legacy
 * collection (no knowledge area) can also be assigned to an area.
 */
export function CollectionMenu({ collection, sourceCount, access = null, canAssign = true }: {
  collection: { id: string; name: string; description: string | null }
  sourceCount: number
  /** The collection's knowledge area; null for a legacy collection. */
  access?: KnowledgeAccess | null
  /** False until the knowledge-areas database update is applied. */
  canAssign?: boolean
}) {
  const [open, setOpen] = useState<"edit" | "delete" | "assign" | null>(null)
  const { pending, error, setError, run, router } = useAction()

  function closeDelete(next: boolean) {
    if (pending) return
    if (!next) { setOpen(null); setError(null) }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="outline" size="icon-lg" aria-label="More category actions" />}>
          <MoreHorizontal aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto min-w-44">
          <DropdownMenuItem onClick={() => setOpen("edit")}>
            <Pencil aria-hidden="true" />
            Edit category
          </DropdownMenuItem>
          {!access && canAssign && (
            <DropdownMenuItem onClick={() => setOpen("assign")}>
              <Layers aria-hidden="true" />
              Assign to knowledge area
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={() => setOpen("delete")}>
            <Trash2 aria-hidden="true" />
            Delete category
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <CollectionFormDialog key={`${collection.name}\n${collection.description}`} open={open === "edit"} onOpenChange={(next) => setOpen(next ? "edit" : null)} collection={collection} />

      <Dialog open={open === "delete"} onOpenChange={closeDelete}>
        <DialogContent className="sm:max-w-md" showCloseButton={!pending}>
          <DialogHeader>
            <DialogTitle>Delete “{collection.name}”?</DialogTitle>
            <DialogDescription>
              {sourceCount > 0
                ? nonEmptyCollectionMessage(sourceCount)
                : "This empty category will be deleted. No knowledge is affected."}
            </DialogDescription>
          </DialogHeader>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button variant="outline" size="lg" disabled={pending} onClick={() => closeDelete(false)}>{sourceCount > 0 ? "Close" : "Cancel"}</Button>
            {sourceCount === 0 && (
              <Button variant="destructive" size="lg" disabled={pending} onClick={() => run(() => deleteCollection(collection.id), () => router.push(areaHref(access)))}>
                {pending ? "Deleting…" : "Delete category"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {!access && canAssign && <AssignAreaDialog collection={collection} open={open === "assign"} onOpenChange={(next) => setOpen(next ? "assign" : null)} />}
    </>
  )
}

/** Required acknowledgement before restricted content becomes public. */
function ConfirmPublicCheckbox({ id, checked, onChange, disabled }: { id: string; checked: boolean; onChange: (checked: boolean) => void; disabled: boolean }) {
  return (
    <label htmlFor={id} className="flex items-start gap-2.5 rounded-md border border-[var(--attention-border)] bg-[var(--attention-surface)] p-3 text-sm">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} disabled={disabled} className="mt-0.5 size-4 shrink-0 accent-[#03452b]" />
      <span>
        <span className="font-medium">This information is approved for the public.</span>{" "}
        <span className="text-muted-foreground">It becomes available to everyone on the public site, without an account, and the public assistant can use it in its answers.</span>
      </span>
    </label>
  )
}

/** Assigns a legacy collection to a knowledge area. Its sources and sections take the area's access. */
function AssignAreaDialog({ collection, open, onOpenChange }: {
  collection: { id: string; name: string }
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { pending, error, setError, run, router } = useAction()
  const [area, setArea] = useState<KnowledgeAccess | "">("")
  const [confirmed, setConfirmed] = useState(false)
  const needsConfirmation = area === "public"

  function close(next: boolean) {
    if (pending) return
    if (!next) { setError(null); setArea(""); setConfirmed(false) }
    onOpenChange(next)
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-md" showCloseButton={!pending}>
        <DialogHeader>
          <DialogTitle>Assign “{collection.name}” to a knowledge area</DialogTitle>
          <DialogDescription>
            Every document and section in this category takes the area’s access right away. Review the content first. This cannot be undone, but the category can be moved between areas later.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (!area) return setError("Choose a knowledge area.")
            if (needsConfirmation && !confirmed) return setError("Confirm that this information is approved for the public.")
            run(() => assignCollectionArea({ id: collection.id, area, confirmPublic: needsConfirmation && confirmed }), () => { onOpenChange(false); router.push(areaHref(area)) })
          }}
        >
          <fieldset className="flex flex-col gap-2" disabled={pending}>
            <legend className="mb-2 text-sm font-medium">Knowledge area</legend>
            {KNOWLEDGE_AREAS.map((option) => (
              <label key={option.slug} className={cn("flex cursor-pointer items-start gap-2.5 rounded-md border p-3 text-sm", area === option.access && "border-primary bg-accent/40")}>
                <input type="radio" name="area" value={option.access} checked={area === option.access} onChange={() => { setArea(option.access); setConfirmed(false); setError(null) }} className="mt-0.5 size-4 shrink-0 accent-[#03452b]" />
                <span>
                  <span className="font-medium">{option.name}</span>
                  <span className="block text-xs text-muted-foreground">{option.classification} · {option.audience}</span>
                </span>
              </label>
            ))}
          </fieldset>
          {needsConfirmation && <ConfirmPublicCheckbox id={`assign-confirm-${collection.id}`} checked={confirmed} onChange={setConfirmed} disabled={pending} />}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" size="lg" disabled={pending} onClick={() => close(false)}>Cancel</Button>
            <Button type="submit" size="lg" disabled={pending || !area || (needsConfirmation && !confirmed)}>{pending ? "Assigning…" : "Assign"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

type MoveProps = {
  kind: "source" | "manual"
  id: string
  title: string
  currentCollectionId: string | null
  collections: CollectionOption[]
  /** The item's current access; moving restricted content into Visitor Information needs confirmation. */
  access: KnowledgeAccess
}

/** Picks another collection (or Uncategorized) for a source or manual entry. */
export function MoveToCollectionDialog({ open, onOpenChange, kind, id, title, currentCollectionId, collections, access, onMoved }: MoveProps & {
  open: boolean
  onOpenChange: (open: boolean) => void
  onMoved?: (collectionId: string | null) => void
}) {
  const { pending, error, setError, run } = useAction()
  const [target, setTarget] = useState(currentCollectionId ?? "")
  const [confirmed, setConfirmed] = useState(false)
  const unchanged = target === (currentCollectionId ?? "")
  const targetArea = collections.find((c) => c.id === target)?.access_area ?? null
  const needsConfirmation = !unchanged && movingIntoPublic(access, targetArea)
  const legacy = collections.filter((c) => !c.access_area)

  function close(next: boolean) {
    if (pending) return
    if (!next) { setError(null); setTarget(currentCollectionId ?? ""); setConfirmed(false) }
    onOpenChange(next)
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-md" showCloseButton={!pending}>
        <DialogHeader>
          <DialogTitle>Move “{title}”</DialogTitle>
          <DialogDescription>Its sections move with it and take the new category’s knowledge area access. Statuses stay the same.</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            const collectionId = target || null
            if (needsConfirmation && !confirmed) return setError("Confirm that this information is approved for the public.")
            run(() => moveToCollection({ kind, id, collectionId, confirmPublic: needsConfirmation && confirmed }), () => { onOpenChange(false); onMoved?.(collectionId) })
          }}
        >
          <Field id={`move-${id}`} label="Category">
            <select id={`move-${id}`} value={target} onChange={(e) => { setTarget(e.target.value); setConfirmed(false); setError(null) }} disabled={pending} className={selectClass}>
              {KNOWLEDGE_AREAS.map((area) => {
                const options = collections.filter((c) => c.access_area === area.access)
                return options.length ? (
                  <optgroup key={area.slug} label={`${area.name} (${area.access === "public" ? "public" : "restricted"})`}>
                    {options.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </optgroup>
                ) : null
              })}
              {legacy.length > 0 && (
                <optgroup label="Legacy categories">
                  {legacy.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </optgroup>
              )}
              {!currentCollectionId && <option value="">Uncategorized</option>}
            </select>
          </Field>
          {needsConfirmation && <ConfirmPublicCheckbox id={`move-confirm-${id}`} checked={confirmed} onChange={setConfirmed} disabled={pending} />}
          {collections.length === 0 && <p className="text-sm text-muted-foreground">Create a category in the Knowledge Library first.</p>}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" size="lg" disabled={pending} onClick={() => close(false)}>Cancel</Button>
            <Button type="submit" size="lg" disabled={pending || unchanged || (needsConfirmation && !confirmed)}>{pending ? "Moving…" : "Move"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Overflow menu on a Knowledge Library card (sits above the card's full-size link). */
export function LibraryCardMenu({ description, ...props }: MoveProps & { description: string | null }) {
  const [open, setOpen] = useState<"move" | "details" | null>(null)
  const { toast, showToast } = useToast()
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`More actions for ${props.title}`} className="relative z-10 cursor-pointer" />}>
          <MoreHorizontal aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto min-w-44">
          {props.kind === "source" && (
            <DropdownMenuItem onClick={() => setOpen("details")}>
              <Pencil aria-hidden="true" />
              Edit details
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={() => setOpen("move")}>
            <FolderInput aria-hidden="true" />
            Move to category
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <MoveToCollectionDialog {...props} open={open === "move"} onOpenChange={(next) => setOpen(next ? "move" : null)} />
      {props.kind === "source" && (
        <EditSourceDetailsDialog
          source={{ id: props.id, title: props.title, description }}
          open={open === "details"}
          onOpenChange={(next) => setOpen(next ? "details" : null)}
          onSaved={() => showToast("Document details updated.")}
        />
      )}
      {toast}
    </>
  )
}

/** "Move to collection" button for detail pages (manual entries). */
export function MoveToCollectionButton(props: MoveProps) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="outline" size="lg" onClick={() => setOpen(true)}>
        <FolderInput aria-hidden="true" />
        Move to category
      </Button>
      <MoveToCollectionDialog {...props} open={open} onOpenChange={setOpen} />
    </>
  )
}
