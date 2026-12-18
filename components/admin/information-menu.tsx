"use client"

import { Archive, ArchiveRestore, Eye, MoreHorizontal, Pencil, Trash2 } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"

import { archiveDocument, deleteDocument, restoreDocument } from "@/app/admin/documents/actions"
import { EditSourceDetailsDialog } from "@/components/admin/source-details-dialog"
import { useToast } from "@/components/shared/toast"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"

/**
 * ⋯ menu for one information entry on a knowledge area page: View, Edit details,
 * Archive/Restore and Delete. Uses the same server actions as the information page;
 * archiving and deleting are confirmed first.
 */
export function InformationMenu({ id, title, description, archived, processing, publishedCount }: {
  id: string
  title: string
  description: string | null
  archived: boolean
  processing: boolean
  publishedCount: number
}) {
  const router = useRouter()
  const { toast, showToast } = useToast()
  const [open, setOpen] = useState<"details" | "archive" | "delete" | null>(null)
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  function close(next: boolean) {
    if (pending) return
    if (!next) { setOpen(null); setError(null) }
  }

  function run(action: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string) {
    setError(null)
    startTransition(async () => {
      try {
        const result = await action()
        if (!result.ok) return setError(result.error)
        setOpen(null)
        showToast(done)
        router.refresh()
      } catch (thrown) {
        // deleteDocument navigates by redirecting; anything else is a real failure.
        if (thrown && typeof thrown === "object" && "digest" in thrown && String((thrown as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) throw thrown
        setError("The request could not be completed. Refresh the page to check the current state.")
      }
    })
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`More actions for ${title}`} className="relative z-10 cursor-pointer" />}>
          <MoreHorizontal aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto min-w-44">
          <DropdownMenuItem render={<Link href={`/admin/documents/${id}`} />}>
            <Eye aria-hidden="true" />
            View information
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setOpen("details")}>
            <Pencil aria-hidden="true" />
            Edit details
          </DropdownMenuItem>
          {archived ? (
            <DropdownMenuItem disabled={pending} onClick={() => run(() => restoreDocument(id), "Information restored. Its sections stay Archived until you restore them.")}>
              <ArchiveRestore aria-hidden="true" />
              Restore
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem disabled={processing} onClick={() => setOpen("archive")}>
              <Archive aria-hidden="true" />
              Archive
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" disabled={processing} onClick={() => setOpen("delete")}>
            <Trash2 aria-hidden="true" />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <EditSourceDetailsDialog
        source={{ id, title, description }}
        open={open === "details"}
        onOpenChange={(next) => setOpen(next ? "details" : null)}
        onSaved={() => showToast("Details updated.")}
      />

      <Dialog open={open === "archive"} onOpenChange={close}>
        <DialogContent className="sm:max-w-md" showCloseButton={!pending}>
          <DialogHeader>
            <DialogTitle>Archive “{title}”?</DialogTitle>
            <DialogDescription>It and all of its sections stop being used by WUP Agent and shown to students right away. Nothing is deleted, and you can restore it later.</DialogDescription>
          </DialogHeader>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button variant="outline" size="lg" disabled={pending} onClick={() => close(false)}>Cancel</Button>
            <Button size="lg" disabled={pending} onClick={() => run(() => archiveDocument(id), "Information archived.")}>{pending ? "Archiving…" : "Archive"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={open === "delete"} onOpenChange={close}>
        <DialogContent className="sm:max-w-md" showCloseButton={!pending}>
          <DialogHeader>
            <DialogTitle>Delete “{title}”?</DialogTitle>
            <DialogDescription>
              {publishedCount > 0
                ? `It has ${publishedCount} Published ${publishedCount === 1 ? "section" : "sections"} that WUP Agent uses. Move them to Draft or archive this information instead.`
                : "The original file or text and its draft and archived sections are permanently deleted. This cannot be undone."}
            </DialogDescription>
          </DialogHeader>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button variant="outline" size="lg" disabled={pending} onClick={() => close(false)}>{publishedCount > 0 ? "Close" : "Cancel"}</Button>
            {publishedCount === 0 && (
              <Button variant="destructive" size="lg" disabled={pending} onClick={() => run(() => deleteDocument(id), "Information deleted.")}>
                {pending ? "Deleting…" : "Delete permanently"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {toast}
    </>
  )
}
