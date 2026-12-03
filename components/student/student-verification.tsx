"use client"

import { BadgeCheck, Clock, ShieldAlert, ShieldX } from "lucide-react"
import { useActionState, useState } from "react"

import { type VerificationFormState, requestStudentVerification } from "@/app/app/(shell)/profile/actions"
import { Field as FormField } from "@/components/shared/form-field"
import { PendingSubmitButton } from "@/components/shared/pending-submit-button"
import { Input } from "@/components/ui/input"
import { type VerificationState, VERIFICATION_LABELS, maskEmail, maskStudentId } from "@/lib/verification-format"
import { cn } from "cn"

export type VerificationView = {
  state: VerificationState
  schoolEmail: string | null
  studentId: string | null
  rejectionReason: string | null
  submittedAt: string | null
  verifiedAt: string | null
  expiresAt: string | null
}

const STATUS_STYLE: Record<VerificationState, string> = {
  none: "border-border bg-muted text-muted-foreground",
  pending: "border-[var(--attention-border,#e9d6a8)] bg-[var(--attention-surface,#fbf6e8)] text-[var(--attention,#8a5a00)]",
  verified: "border-[#b9d8c2] bg-accent text-[#006838]",
  rejected: "border-destructive/25 bg-destructive/5 text-destructive",
  revoked: "border-destructive/25 bg-destructive/5 text-destructive",
  unavailable: "border-border bg-muted text-muted-foreground",
}

const ICONS = { none: ShieldAlert, pending: Clock, verified: BadgeCheck, rejected: ShieldX, revoked: ShieldX, unavailable: ShieldAlert }

/**
 * Student Verification on the Profile page. Users submit a school email and/or student ID;
 * an administrator reviews the request against university records. Nothing here grants
 * access: the database only treats an admin-approved request as verified.
 */
export function StudentVerification({ verification, formatDate }: { verification: VerificationView; formatDate: Record<string, string> }) {
  const { state } = verification
  const Icon = ICONS[state]
  // A verified user can update identifiers, which sends the account back for review.
  const [changing, setChanging] = useState(false)
  const showForm = state === "none" || state === "rejected" || state === "revoked" || (state === "verified" && changing)

  return (
    <section aria-labelledby="verification-heading" className="rounded-xl border bg-background p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-xl">
          <h2 id="verification-heading" className="text-lg font-semibold tracking-tight">Student Verification</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Verify your enrollment to unlock additional academic information and student-specific guidance.
          </p>
        </div>
        <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium", STATUS_STYLE[state])}>
          <Icon className="size-3.5" aria-hidden="true" />
          {VERIFICATION_LABELS[state]}
        </span>
      </div>

      {state === "unavailable" && (
        <p className="mt-5 rounded-lg border border-dashed bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
          Student verification isn&apos;t available yet. Please check back later.
        </p>
      )}

      {state === "pending" && (
        <div className="mt-5 rounded-lg border bg-muted/40 px-4 py-3 text-sm leading-relaxed">
          <p className="font-medium">Your request is waiting for review.</p>
          <p className="mt-1 text-muted-foreground">
            An administrator will check your enrollment with university records. You&apos;ll keep access to public information in the meantime.
            {verification.submittedAt && <> Submitted {formatDate.submittedAt}.</>}
          </p>
          <Identifiers verification={verification} />
        </div>
      )}

      {state === "verified" && !changing && (
        <div className="mt-5 rounded-lg border border-[#b9d8c2] bg-accent/50 px-4 py-3 text-sm leading-relaxed">
          <p className="font-medium text-[#03452b]">Your enrollment is verified.</p>
          <p className="mt-1 text-muted-foreground">
            You can now access enrolled-student information in WupAgent answers and School Guides.
            {verification.verifiedAt && <> Verified {formatDate.verifiedAt}.</>}
            {verification.expiresAt && <> Valid until {formatDate.expiresAt}.</>}
          </p>
          <Identifiers verification={verification} />
          <button
            type="button"
            onClick={() => setChanging(true)}
            className="mt-3 cursor-pointer rounded-sm text-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/40"
          >
            Update my school details
          </button>
        </div>
      )}

      {(state === "rejected" || state === "revoked") && (
        <div role="status" className="mt-5 rounded-lg border border-destructive/20 bg-destructive/5 px-4 py-3 text-sm leading-relaxed">
          <p className="font-medium text-destructive">
            {state === "rejected" ? "Your verification request was not approved." : "Your student verification is no longer active."}
          </p>
          {verification.rejectionReason && <p className="mt-1 text-foreground/80">Reason: {verification.rejectionReason}</p>}
          <p className="mt-1 text-muted-foreground">Check your details below and submit a new request.</p>
        </div>
      )}

      {showForm && (
        <VerificationForm
          defaults={{ school_email: verification.schoolEmail ?? "", student_id: verification.studentId ?? "" }}
          reverify={state === "verified"}
          onCancel={state === "verified" ? () => setChanging(false) : undefined}
        />
      )}
    </section>
  )
}

function Identifiers({ verification }: { verification: VerificationView }) {
  const email = maskEmail(verification.schoolEmail)
  const id = maskStudentId(verification.studentId)
  if (!email && !id) return null
  return (
    <dl className="mt-3 grid gap-x-6 gap-y-1 sm:grid-cols-[auto_1fr]">
      {email && (
        <>
          <dt className="text-muted-foreground">School email</dt>
          <dd className="font-medium">{email}</dd>
        </>
      )}
      {id && (
        <>
          <dt className="text-muted-foreground">Student ID</dt>
          <dd className="font-medium tabular-nums">{id}</dd>
        </>
      )}
    </dl>
  )
}

function VerificationForm({ defaults, reverify, onCancel }: { defaults: { school_email: string; student_id: string }; reverify: boolean; onCancel?: () => void }) {
  const [state, action] = useActionState<VerificationFormState, FormData>(requestStudentVerification, undefined)
  const e = state?.fieldErrors ?? {}
  return (
    <form action={action} noValidate className="mt-5 flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="school_email" label="University-issued school email" optional error={e.school_email}>
          <Input
            id="school_email"
            name="school_email"
            type="email"
            autoComplete="off"
            defaultValue={defaults.school_email}
            aria-invalid={e.school_email ? true : undefined}
            aria-describedby={e.school_email ? "school_email-error" : undefined}
          />
        </FormField>
        <FormField id="student_id" label="Student ID number" optional error={e.student_id}>
          <Input
            id="student_id"
            name="student_id"
            autoComplete="off"
            defaultValue={defaults.student_id}
            aria-invalid={e.student_id ? true : undefined}
            aria-describedby={e.student_id ? "student_id-error" : undefined}
          />
        </FormField>
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        Enter at least one. These are only used by an administrator to check your enrollment. We never ask for your school email
        password or student portal password.
        {reverify && " Changing them pauses enrolled-student access until an administrator verifies you again."}
      </p>
      {state?.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <PendingSubmitButton pendingLabel="Submitting…">Request student verification</PendingSubmitButton>
        {onCancel && (
          <button type="button" onClick={onCancel} className="h-9 cursor-pointer rounded-lg border px-4 text-sm font-medium transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/40">
            Cancel
          </button>
        )}
      </div>
    </form>
  )
}
