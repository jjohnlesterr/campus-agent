"use client"

import { Menu } from "@base-ui/react/menu"
import { Ellipsis, Pencil, Trash2 } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useId, useState } from "react"

import { usePublicChat } from "@/components/public/public-chat-provider"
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
import { cn } from "cn"

const itemClass = "flex h-8 cursor-default items-center gap-2 rounded-md px-2 outline-none select-none"

/**
 * Three-dot menu for the saved conversation in the public sidebar: Rename and a confirmed
 * Delete. Same look as the signed-in menu, but it changes only this browser's copy.
 */
export function PublicConversationActions({ conversation, active = false }: { conversation: { id: string; title: string }; active?: boolean }) {
  const { rename, remove, pending } = usePublicChat()
  const inputId = useId()
  const [dialog, setDialog] = useState<"rename" | "delete" | null>(null)
  const [title, setTitle] = useState(conversation.title)

  function saveTitle(event: React.FormEvent) {
    event.preventDefault()
    if (rename(conversation.id, title)) setDialog(null)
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
              <Menu.Item
                onClick={() => {
                  setTitle(conversation.title)
                  setDialog("rename")
                }}
                className={cn(itemClass, "data-highlighted:bg-muted")}
              >
                <Pencil className="size-4 text-muted-foreground" aria-hidden="true" />
                Rename
              </Menu.Item>
              <Menu.Item
                onClick={() => setDialog("delete")}
                disabled={pending !== null}
                className={cn(itemClass, "text-destructive data-disabled:opacity-50 data-highlighted:bg-destructive/10")}
              >
                <Trash2 className="size-4" aria-hidden="true" />
                Delete
              </Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>

      <Dialog open={dialog === "rename"} onOpenChange={(next) => setDialog(next ? "rename" : null)}>
        <DialogContent showCloseButton={false}>
          <form onSubmit={saveTitle} className="contents">
            <DialogHeader>
              <DialogTitle>Rename conversation</DialogTitle>
              <DialogDescription>Give this conversation a title that is easy to find on this browser.</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-2">
              <Label htmlFor={inputId}>Title</Label>
              <Input id={inputId} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} autoFocus onFocus={(e) => e.currentTarget.select()} />
            </div>
            <DialogFooter>
              <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
              <Button type="submit" disabled={!title.trim()}>
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "delete"} onOpenChange={(next) => setDialog(next ? "delete" : null)}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Delete conversation?</DialogTitle>
            <DialogDescription>This conversation will be removed from this browser. This cannot be undone.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
            <Button
              variant="destructive"
              onClick={() => {
                remove(conversation.id)
                setDialog(null)
              }}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

type NewConversationLinkProps = Omit<React.ComponentProps<typeof Link>, "href"> & {
  /** Called once a new, empty conversation is open (e.g. to close the mobile drawer). */
  onStarted?: () => void
}

/**
 * "New conversation" link for the public sidebar, collapsed rail and mobile top bar. Only one
 * conversation is saved per browser, so when one exists the visitor confirms replacing it
 * first. Other props (tooltip trigger props, ref, class names) go to the link.
 */
export function NewConversationLink({ onStarted, onClick, ...props }: NewConversationLinkProps) {
  const router = useRouter()
  const { conversations, pending, startNew } = usePublicChat()
  const [confirming, setConfirming] = useState(false)

  function handleClick(event: React.MouseEvent<HTMLAnchorElement>) {
    onClick?.(event)
    if (event.defaultPrevented) return
    // While an answer is on its way the conversation can't be replaced: just go to the chat.
    if (conversations.length > 0 && pending === null) {
      event.preventDefault()
      setConfirming(true)
      return
    }
    startNew()
    onStarted?.()
  }

  function replace() {
    startNew()
    setConfirming(false)
    router.push("/")
    onStarted?.()
  }

  return (
    <>
      <Link href="/" onClick={handleClick} {...props} />
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Start a new conversation?</DialogTitle>
            <DialogDescription>
              Only one conversation is saved on this browser, so your current conversation will be replaced. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
            <Button onClick={replace}>Start new conversation</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
