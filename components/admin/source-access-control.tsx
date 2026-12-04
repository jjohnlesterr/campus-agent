"use client"

import { Globe, GraduationCap } from "lucide-react"
import { useState, useTransition } from "react"

import { setSourceAccess } from "@/app/admin/documents/actions"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { ACCESS_DESCRIPTIONS, ACCESS_LABELS, type KnowledgeAccess } from "@/lib/knowledge-access"
import { cn } from "cn"

/** Small Public / Enrolled Students label for sources and sections. */
export function AccessBadge({ access }: { access: KnowledgeAccess }) {
  const Icon = access === "public" ? Globe : GraduationCap
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-1.5 py-px text-xs font-medium",
        access === "public" ? "border-border bg-background text-muted-foreground" : "border-[#b9d8c2] bg-accent text-[#03452b]",
      )}
    >
      <Icon className="size-3" aria-hidden="true" />
      {ACCESS_LABELS[access]}
    </span>
  )
}

/**
 * Who may read a source and its sections. In a knowledge area the area sets it (shown, not
 * editable). A legacy source can be changed here; it applies to every section of the source
 * at once, after a confirmation.
 */
export function SourceAccessControl({ id, access, areaName = null }: { id: string; access: KnowledgeAccess; areaName?: string | null }) {
  const next: KnowledgeAccess = access === "public" ? "authenticated" : "public"
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  if (areaName) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
        <span className="text-xs text-muted-foreground">Access</span>
        <AccessBadge access={access} />
        <span className="text-xs text-muted-foreground">Set by {areaName}. {ACCESS_DESCRIPTIONS[access]}</span>
      </div>
    )
  }

  function confirm() {
    setError(null)
    startTransition(async () => {
      const result = await setSourceAccess({ id, visibility: next, confirmPublic: next === "public" }).catch(() => null)
      if (!result?.ok) {
        setError(result?.error ?? "Access could not be updated. Please try again.")
        return
      }
      setOpen(false)
    })
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
      <span className="text-xs text-muted-foreground">Access</span>
      <AccessBadge access={access} />
      <span className="text-xs text-muted-foreground">{ACCESS_DESCRIPTIONS[access]}</span>
      <Dialog open={open} onOpenChange={(value) => !pending && setOpen(value)}>
        <DialogTrigger render={<button type="button" className="cursor-pointer rounded-sm text-xs font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring" />}>
          Change access
        </DialogTrigger>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Make this source {ACCESS_LABELS[next]}?</DialogTitle>
            <DialogDescription>
              {next === "public"
                ? "This document and all of its sections become available to guests, registered users and verified students once published. Only choose this for information the university has approved for the public."
                : "This document and all of its sections become available only to verified students and administrators. Guests and unverified users stop seeing them right away."}
            </DialogDescription>
          </DialogHeader>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" disabled={pending} />}>Cancel</DialogClose>
            <Button onClick={confirm} disabled={pending}>
              {pending ? "Saving…" : `Make ${ACCESS_LABELS[next]}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
