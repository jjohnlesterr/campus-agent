"use client"

import { Menu } from "@base-ui/react/menu"
import { Ellipsis, Pencil, Pin, PinOff, Trash2 } from "lucide-react"
import { useRouter } from "next/navigation"
import { useId, useState, useTransition } from "react"

import { deleteConversation, renameConversation, setConversationPinned } from "@/app/app/(shell)/chat/actions"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { CONVERSATION_DELETED_EVENT } from "@/lib/ai/chat-types"
import { cn } from "cn"

const itemClass = "flex h-8 cursor-default items-center gap-2 rounded-md px-2 outline-none select-none"

/**
 * Three-dot menu for a Recent conversations row: Pin / Unpin, Rename and a confirmed Delete.
 * The button sits beside the row's link (not inside it), so opening the menu never
 * navigates. It shows on hover, keyboard focus, for the open conversation (`active`)
 * and while its menu is open; on touch screens (no hover) it is always visible.
 */
export function ConversationActions({
  conversation,
  active = false,
  onDeleted,
  onRenamed,
  onPinned,
  onError,
}: {
  conversation: { id: string; title: string; pinned: boolean }
  active?: boolean
  onDeleted: (id: string) => void
  onRenamed: (id: string, title: string) => void
  onPinned: (id: string, pinned: boolean) => void
  /** Reports pin failures (the menu itself has closed by then). */
  onError: (message: string) => void
}) {
  const router = useRouter()
  const inputId = useId()
  const [dialog, setDialog] = useState<"rename" | "delete" | null>(null)
  const [title, setTitle] = useState(conversation.title)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function open(which: "rename" | "delete") {
    setError(null)
    setTitle(conversation.title)
    setDialog(which)
  }

  function confirmDelete() {
    setError(null)
    startTransition(async () => {
      const result = await deleteConversation(conversation.id).catch(() => null)
      if (!result?.ok) {
        setError(result?.error ?? "This conversation could not be deleted. Please try again.")
        return
      }
      setDialog(null)
      window.dispatchEvent(new CustomEvent(CONVERSATION_DELETED_EVENT, { detail: conversation.id }))
      // Read the real address: a new chat moves to /app/chat/[id] via history.replaceState.
      if (window.location.pathname === `/app/chat/${conversation.id}`) router.replace("/app")
      onDeleted(conversation.id)
    })
  }

  function togglePin() {
    const next = !conversation.pinned
    onPinned(conversation.id, next)
    startTransition(async () => {
      const result = await setConversationPinned(conversation.id, next).catch(() => null)
      if (!result?.ok) {
        onPinned(conversation.id, !next)
        onError(result?.error ?? "This conversation could not be updated. Please try again.")
      }
    })
  }

  function saveTitle(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    startTransition(async () => {
      const result = await renameConversation(conversation.id, title).catch(() => null)
      if (!result?.ok) {
        setError(result?.error ?? "This conversation could not be renamed. Please try again.")
        return
      }
      onRenamed(conversation.id, result.title)
      setDialog(null)
    })
  }

  return (
    <>
      <Menu.Root>
        <Menu.Trigger
          aria-label={`More options for “${conversation.title}”`}
          className={cn(
            "absolute top-1/2 right-1 inline-flex size-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-[opacity,color,background-color] outline-none hover:bg-background/70 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-ring/50 data-popup-open:bg-background/70 data-popup-open:text-foreground data-popup-open:opacity-100",
            // Hidden until hover / keyboard focus on pointer devices; always shown on touch screens.
            !active && "[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-focus-within:opacity-100 [@media(hover:hover)]:group-hover:opacity-100",
          )}
        >
          <Ellipsis className="size-4" aria-hidden="true" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner side="bottom" align="end" sideOffset={4} collisionPadding={8} className="z-50">
            <Menu.Popup className="min-w-44 rounded-lg bg-popover p-1 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none">
              <Menu.Item onClick={togglePin} className={cn(itemClass, "data-highlighted:bg-muted")}>
                {conversation.pinned ? <PinOff className="size-4 text-muted-foreground" aria-hidden="true" /> : <Pin className="size-4 text-muted-foreground" aria-hidden="true" />}
                {conversation.pinned ? "Unpin" : "Pin"}
              </Menu.Item>
              <Menu.Item onClick={() => open("rename")} className={cn(itemClass, "data-highlighted:bg-muted")}>
                <Pencil className="size-4 text-muted-foreground" aria-hidden="true" />
                Rename
              </Menu.Item>
              <Menu.Item onClick={() => open("delete")} className={cn(itemClass, "text-destructive data-highlighted:bg-destructive/10")}>
                <Trash2 className="size-4" aria-hidden="true" />
                Delete
              </Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>

      <Dialog open={dialog === "rename"} onOpenChange={(next) => !pending && setDialog(next ? "rename" : null)}>
        <DialogContent showCloseButton={false}>
          <form onSubmit={saveTitle} className="contents">
            <DialogHeader>
              <DialogTitle>Rename conversation</DialogTitle>
              <DialogDescription>Give this conversation a title that is easy to find later.</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-2">
              <Label htmlFor={inputId}>Title</Label>
              <Input
                id={inputId}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={80}
                autoFocus
                onFocus={(e) => e.currentTarget.select()}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? `${inputId}-error` : undefined}
              />
              {error && (
                <p id={`${inputId}-error`} role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
            </div>
            <DialogFooter>
              <DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>Cancel</DialogClose>
              <Button type="submit" disabled={pending || !title.trim()}>
                {pending ? "Saving…" : "Save"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "delete"} onOpenChange={(next) => !pending && setDialog(next ? "delete" : null)}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Delete conversation?</DialogTitle>
            <DialogDescription>
              This conversation and its messages will be permanently deleted. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" disabled={pending} />}>Cancel</DialogClose>
            <Button
              variant="destructive"
              onClick={confirmDelete}
              disabled={pending}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              {pending ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
