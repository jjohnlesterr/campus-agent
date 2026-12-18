"use client"

import { useState, useTransition } from "react"

import { logout } from "@/app/(auth)/actions"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"

/**
 * Asks before logging out. Opened by `trigger`, or controlled with `open` / `onOpenChange`
 * (e.g. from a menu item). Logging out runs the existing logout action, which ends the
 * session and redirects to /login.
 */
export function SignOutDialog({
  trigger,
  appName = "WUP Agent",
  open: controlledOpen,
  onOpenChange,
}: {
  trigger?: React.ReactElement
  appName?: string
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false)
  const open = controlledOpen ?? uncontrolledOpen
  const setOpen = onOpenChange ?? setUncontrolledOpen
  const [pending, startTransition] = useTransition()

  return (
    // Stays open while logging out, so Escape or an outside click can't interrupt it.
    <Dialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
      {trigger && <DialogTrigger render={trigger} />}
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Log out?</DialogTitle>
          <DialogDescription>Are you sure you want to log out of {appName}?</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" disabled={pending} />}>Cancel</DialogClose>
          <Button disabled={pending} onClick={() => startTransition(() => logout())}>
            {pending ? "Logging out…" : "Log out"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
