"use client"

import { useId, useState, useTransition } from "react"

import { reviewStudentVerification } from "@/app/admin/users/verification-actions"
import { textareaClass } from "@/components/shared/form-field"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { VERIFICATION_LABELS, type VerificationStatus } from "@/lib/verification-format"

export type VerificationRequest = {
  userId: string
  name: string
  accountEmail: string | null
  schoolEmail: string | null
  studentId: string | null
  status: VerificationStatus
  submittedAt: string
  verifiedAt: string | null
  expiresAt: string | null
  rejectionReason: string | null
}

type Step = "details" | "approve" | "reject" | "revoke"

/**
 * Review a student verification request: the submitted identifiers, then Approve or Reject
 * (pending) or Revoke (verified), each behind its own confirmation. Approval asks the admin
 * to confirm they checked current enrollment against university records; nothing is
 * checked automatically.
 */
export function VerificationReview({ request, dates }: { request: VerificationRequest; dates: { submittedAt: string; verifiedAt: string; expiresAt: string } }) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState<Step>("details")
  const [reason, setReason] = useState("")
  const [validUntil, setValidUntil] = useState("")
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function change(next: boolean) {
    if (pending) return
    setOpen(next)
    if (!next) {
      setStep("details")
      setReason("")
      setValidUntil("")
      setConfirmed(false)
      setError(null)
    }
  }

  function decide(decision: "verified" | "rejected" | "revoked") {
    setError(null)
    startTransition(async () => {
      const result = await reviewStudentVerification({
        userId: request.userId,
        decision,
        reason: reason.trim() || undefined,
        validUntil: decision === "verified" && validUntil ? validUntil : undefined,
      }).catch(() => null)
      if (!result?.ok) {
        setError(result?.error ?? "The decision could not be saved. Please try again.")
        return
      }
      setOpen(false)
      setStep("details")
    })
  }

  const canDecide = request.status === "pending" || request.status === "verified"

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger render={<button type="button" className="cursor-pointer rounded-sm font-medium text-primary outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50" />}>
        {request.status === "pending" ? "Review" : "Details"}
        <span className="sr-only"> verification for {request.name}</span>
      </DialogTrigger>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>
            {step === "approve" ? "Approve verification?" : step === "reject" ? "Reject request?" : step === "revoke" ? "Revoke verification?" : "Student verification"}
          </DialogTitle>
          <DialogDescription>
            {step === "approve"
              ? `${request.name} will get access to enrolled-student information.`
              : step === "reject"
                ? `${request.name} keeps public access and can correct and resubmit the request.`
                : step === "revoke"
                  ? `${request.name} loses access to enrolled-student information right away.`
                  : `${request.name} · ${VERIFICATION_LABELS[request.status]}`}
          </DialogDescription>
        </DialogHeader>

        {step === "details" && (
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Account email</dt>
            <dd className="break-words">{request.accountEmail ?? "—"}</dd>
            <dt className="text-muted-foreground">School email</dt>
            <dd className="break-words">{request.schoolEmail ?? "Not provided"}</dd>
            <dt className="text-muted-foreground">Student ID</dt>
            <dd className="tabular-nums">{request.studentId ?? "Not provided"}</dd>
            <dt className="text-muted-foreground">Submitted</dt>
            <dd>{dates.submittedAt}</dd>
            {request.verifiedAt && (
              <>
                <dt className="text-muted-foreground">Verified</dt>
                <dd>{dates.verifiedAt}</dd>
              </>
            )}
            {request.expiresAt && (
              <>
                <dt className="text-muted-foreground">Valid until</dt>
                <dd>{dates.expiresAt}</dd>
              </>
            )}
            {request.rejectionReason && (
              <>
                <dt className="text-muted-foreground">Reason</dt>
                <dd>{request.rejectionReason}</dd>
              </>
            )}
          </dl>
        )}

        {step === "approve" && (
          <div className="flex flex-col gap-4 text-sm">
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${id}-until`}>
                Valid until <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Input id={`${id}-until`} type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
              <p className="text-xs text-muted-foreground">For example, the end of the current academic year. Leave empty to keep it until revoked.</p>
            </div>
            <label className="flex items-start gap-2.5">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5 size-4 accent-[var(--primary)]" />
              <span>I confirmed this person&apos;s current enrollment using official university records.</span>
            </label>
          </div>
        )}

        {(step === "reject" || step === "revoke") && (
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${id}-reason`}>
              Reason <span className="font-normal text-muted-foreground">(shown to the user)</span>
            </Label>
            <textarea id={`${id}-reason`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} className={textareaClass} />
          </div>
        )}

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        <DialogFooter>
          {step === "details" ? (
            <>
              <DialogClose render={<Button variant="outline" />}>Close</DialogClose>
              {canDecide && request.status === "pending" && (
                <>
                  <Button variant="outline" onClick={() => setStep("reject")} className="text-destructive hover:text-destructive">
                    Reject
                  </Button>
                  <Button onClick={() => setStep("approve")}>Approve</Button>
                </>
              )}
              {request.status === "verified" && (
                <Button variant="destructive" onClick={() => setStep("revoke")} className="bg-destructive text-white hover:bg-destructive/90">
                  Revoke
                </Button>
              )}
            </>
          ) : (
            <>
              <Button variant="outline" disabled={pending} onClick={() => setStep("details")}>
                Back
              </Button>
              {step === "approve" ? (
                <Button disabled={pending || !confirmed} onClick={() => decide("verified")}>
                  {pending ? "Approving…" : "Approve verification"}
                </Button>
              ) : (
                <Button
                  variant="destructive"
                  disabled={pending}
                  onClick={() => decide(step === "reject" ? "rejected" : "revoked")}
                  className="bg-destructive text-white hover:bg-destructive/90"
                >
                  {pending ? "Saving…" : step === "reject" ? "Reject request" : "Revoke verification"}
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
