"use client"

import { CircleCheck } from "lucide-react"
import { useEffect, useId, useState, useTransition } from "react"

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
  departmentName: string | null
  programName: string | null
  status: VerificationStatus
  /** Formatted dates (already in the university's time zone). */
  submittedAt: string
  reviewedAt: string
  verifiedAt: string
  expiresAt: string
  reviewerName: string | null
  rejectionReason: string | null
}

type Step = "details" | "approve" | "reject" | "revoke"

const REVIEWED_EVENT = "wupagent:verification-reviewed"

const COPY: Record<Exclude<Step, "details">, { title: string; description: string }> = {
  approve: {
    title: "Approve student verification?",
    description:
      "Confirm that this user's current enrollment has been verified. Approving this request will grant access to information intended for enrolled students.",
  },
  reject: {
    title: "Reject verification request?",
    description: "The user's student verification request will be rejected. They may correct their information and submit another request.",
  },
  revoke: {
    title: "Revoke student verification?",
    description: "This user will lose access to enrolled-student information until their enrollment is verified again.",
  },
}

const SUCCESS: Record<"verified" | "rejected" | "revoked", (name: string) => string> = {
  verified: (name) => `${name} is now a verified student.`,
  rejected: (name) => `${name}'s verification request was rejected.`,
  revoked: (name) => `${name}'s student verification was revoked.`,
}

/**
 * Review a student verification request: the submitted details, then Approve or Reject
 * (pending) or Revoke (verified), each behind its own confirmation. Approval asks the admin
 * to confirm they checked current enrollment against university records; nothing is
 * checked automatically. Rejection and revocation require a reason (shown to the user).
 */
export function VerificationReview({ request }: { request: VerificationRequest }) {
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

  function goTo(next: Step) {
    setError(null)
    setStep(next)
  }

  function decide(decision: "verified" | "rejected" | "revoked") {
    if (pending) return
    setError(null)
    startTransition(async () => {
      const result = await reviewStudentVerification({
        userId: request.userId,
        decision,
        reason: reason.trim() || undefined,
        validUntil: decision === "verified" && validUntil ? validUntil : undefined,
        enrollmentConfirmed: decision === "verified" ? confirmed : undefined,
      }).catch(() => null)
      if (!result?.ok) {
        setError(result?.error ?? "The decision could not be saved. Please try again.")
        return
      }
      window.dispatchEvent(new CustomEvent(REVIEWED_EVENT, { detail: SUCCESS[decision](request.name) }))
      setOpen(false)
      setStep("details")
      setReason("")
      setConfirmed(false)
    })
  }

  const needsReason = step === "reject" || step === "revoke"
  const reasonMissing = needsReason && !reason.trim()

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger render={<button type="button" className="cursor-pointer rounded-sm font-medium text-primary outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50" />}>
        {request.status === "pending" ? "Review" : "View"}
        <span className="sr-only"> verification for {request.name}</span>
      </DialogTrigger>
      <DialogContent showCloseButton={false} className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{step === "details" ? "Student verification" : COPY[step].title}</DialogTitle>
          <DialogDescription>{step === "details" ? `${request.name} · ${VERIFICATION_LABELS[request.status]}` : COPY[step].description}</DialogDescription>
        </DialogHeader>

        {step === "details" && (
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
            <Row label="Name" value={request.name} />
            <Row label="Account email" value={request.accountEmail ?? "—"} />
            <Row label="University email" value={request.schoolEmail ?? "Not provided"} />
            <Row label="Student ID" value={request.studentId ?? "Not provided"} mono />
            <Row label="Department" value={request.departmentName ?? "Not provided"} />
            <Row label="Program" value={request.programName ?? "Not provided"} />
            <Row label="Submitted" value={request.submittedAt} />
            <Row label="Status" value={VERIFICATION_LABELS[request.status]} />
            {request.verifiedAt && <Row label="Verified" value={request.verifiedAt} />}
            {request.expiresAt && <Row label="Valid until" value={request.expiresAt} />}
            {request.reviewedAt && <Row label="Reviewed" value={[request.reviewedAt, request.reviewerName && `by ${request.reviewerName}`].filter(Boolean).join(" ")} />}
            {request.rejectionReason && <Row label="Reason" value={request.rejectionReason} />}
          </dl>
        )}

        {step === "approve" && (
          <div className="flex flex-col gap-4 text-sm">
            <label className="flex items-start gap-2.5 rounded-lg border bg-muted/40 p-3">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="mt-0.5 size-4 shrink-0 accent-[var(--primary)]"
                autoFocus
              />
              <span>I confirmed {request.name}&apos;s current enrollment using official university records.</span>
            </label>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${id}-until`}>
                Valid until <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Input id={`${id}-until`} type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} aria-describedby={`${id}-until-hint`} />
              <p id={`${id}-until-hint`} className="text-xs text-muted-foreground">
                For example, the end of the current academic year. Leave empty to keep it until revoked.
              </p>
            </div>
          </div>
        )}

        {needsReason && (
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${id}-reason`}>
              Reason <span className="font-normal text-muted-foreground">(required, shown to the user)</span>
            </Label>
            <textarea
              id={`${id}-reason`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              required
              autoFocus
              className={textareaClass}
              aria-describedby={`${id}-reason-count`}
            />
            <p id={`${id}-reason-count`} className="text-right text-xs text-muted-foreground tabular-nums">
              {reason.length}/500
            </p>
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
              {request.status === "pending" && (
                <>
                  <Button variant="outline" onClick={() => goTo("reject")} className="border-destructive/30 text-destructive hover:bg-destructive/5 hover:text-destructive">
                    Reject
                  </Button>
                  <Button onClick={() => goTo("approve")}>Approve</Button>
                </>
              )}
              {request.status === "verified" && (
                <Button variant="outline" onClick={() => goTo("revoke")} className="border-destructive/30 text-destructive hover:bg-destructive/5 hover:text-destructive">
                  Revoke verification
                </Button>
              )}
            </>
          ) : (
            <>
              <Button variant="outline" disabled={pending} onClick={() => goTo("details")}>
                Cancel
              </Button>
              {step === "approve" ? (
                <Button disabled={pending || !confirmed} onClick={() => decide("verified")} className="bg-[#03452b] text-white hover:bg-[#03452b]/90">
                  {pending ? "Approving…" : "Approve verification"}
                </Button>
              ) : (
                <Button
                  variant="destructive"
                  disabled={pending || reasonMissing}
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

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={mono ? "break-words tabular-nums" : "break-words"}>{value}</dd>
    </>
  )
}

/** Success message after a review decision (the dialog itself has closed by then). */
export function ReviewNotice() {
  const [message, setMessage] = useState<string | null>(null)
  useEffect(() => {
    const onReviewed = (event: Event) => setMessage((event as CustomEvent<string>).detail)
    window.addEventListener(REVIEWED_EVENT, onReviewed)
    return () => window.removeEventListener(REVIEWED_EVENT, onReviewed)
  }, [])
  return (
    <div aria-live="polite">
      {message && (
        <p role="status" className="mt-4 flex items-center gap-2 rounded-lg border border-primary/20 bg-accent/60 px-3 py-2 text-sm text-accent-foreground">
          <CircleCheck className="size-4 shrink-0" aria-hidden="true" />
          {message}
        </p>
      )}
    </div>
  )
}
