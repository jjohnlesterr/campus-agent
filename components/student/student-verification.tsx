"use client"

import { BadgeCheck, Clock, Info, ShieldAlert, ShieldX } from "lucide-react"
import { useActionState, useState } from "react"

import { type VerificationFormState, requestStudentVerification } from "@/app/app/(shell)/profile/actions"
import { type DepartmentOption, DepartmentProgramFields, type ProgramOption } from "@/components/shared/department-program-fields"
import { Field as FormField } from "@/components/shared/form-field"
import { PendingSubmitButton } from "@/components/shared/pending-submit-button"
import { Input } from "@/components/ui/input"
import { IDENTIFIER_REQUIRED_MESSAGE, type VerificationState, VERIFICATION_LABELS, hasIdentifier, maskEmail, maskStudentId } from "@/lib/verification-format"
import { cn } from "cn"

export type VerificationView = {
  state: VerificationState
  schoolEmail: string | null
  studentId: string | null
  departmentId: string | null
  programId: string | null
  /** Display names of the submitted department / program (null when unknown or removed). */
  departmentName: string | null
  programName: string | null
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
 * Student Verification on the Profile page. Users submit their department, program and a
 * school email and/or student ID; an administrator reviews the request against university
 * records. Nothing here grants access: the database only treats an admin-approved request
 * as verified. Department and program live only here (not in Personal Information); a
 * verified student sees the administrator-approved values, which only a new request changes.
 */
export function StudentVerification({
  verification,
  formatDate,
  departments,
  programs,
  profileDepartmentId,
  profileProgramId,
}: {
  verification: VerificationView
  formatDate: Record<string, string>
  departments: DepartmentOption[]
  programs: ProgramOption[]
  /** Department / program saved on the account earlier, used only to prefill a first request. */
  profileDepartmentId: string
  profileProgramId: string
}) {
  const { state } = verification
  const Icon = ICONS[state]
  // A verified user can update their details, which sends the account back for review.
  const [changing, setChanging] = useState(false)
  const showForm = state === "none" || state === "rejected" || state === "revoked" || (state === "verified" && changing)
  // Re-submissions start from what was submitted before; first requests from the profile.
  const defaults = {
    department_id: (state === "none" ? profileDepartmentId : verification.departmentId) ?? "",
    program_id: (state === "none" ? profileProgramId : verification.programId) ?? "",
    school_email: verification.schoolEmail ?? "",
    student_id: verification.studentId ?? "",
  }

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
          <Details verification={verification} heading="Submitted details" />
        </div>
      )}

      {state === "verified" && !changing && (
        <div className="mt-5 rounded-lg border border-[#b9d8c2] bg-accent/50 px-4 py-3 text-sm leading-relaxed">
          <p className="font-medium text-[#03452b]">Your enrollment is verified.</p>
          <p className="mt-1 text-muted-foreground">
            You can now access enrolled-student information in WUP Agent answers and School Guides.
            {verification.verifiedAt && <> Verified {formatDate.verifiedAt}.</>}
            {verification.expiresAt && <> Valid until {formatDate.expiresAt}.</>}
          </p>
          <Details verification={verification} heading="Approved enrollment" />
          <button
            type="button"
            onClick={() => setChanging(true)}
            className="mt-3 cursor-pointer rounded-sm text-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/40"
          >
            Update my verified details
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
          defaults={defaults}
          departments={departments}
          programs={programs}
          reverify={state === "verified"}
          onCancel={state === "verified" ? () => setChanging(false) : undefined}
        />
      )}
    </section>
  )
}

function Details({ verification, heading }: { verification: VerificationView; heading: string }) {
  const email = maskEmail(verification.schoolEmail)
  const id = maskStudentId(verification.studentId)
  const rows: [string, string, string?][] = []
  if (verification.departmentName) rows.push(["Department", verification.departmentName])
  if (verification.programName) rows.push(["Program", verification.programName])
  if (email) rows.push(["WU-P email", email])
  if (id) rows.push(["Student ID", id, "tabular-nums"])
  if (rows.length === 0) return null
  return (
    <>
    <p className="mt-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">{heading}</p>
    <dl className="mt-1.5 grid gap-x-6 gap-y-1 sm:grid-cols-[auto_1fr]">
      {rows.map(([label, value, extra]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className={cn("font-medium break-words", extra)}>{value}</dd>
        </div>
      ))}
    </dl>
    </>
  )
}

function VerificationForm({
  defaults,
  departments,
  programs,
  reverify,
  onCancel,
}: {
  defaults: { department_id: string; program_id: string; school_email: string; student_id: string }
  departments: DepartmentOption[]
  programs: ProgramOption[]
  reverify: boolean
  onCancel?: () => void
}) {
  const [state, action] = useActionState<VerificationFormState, FormData>(requestStudentVerification, undefined)
  const e = state?.fieldErrors ?? {}
  // Client check for "at least one identifier"; the server and database repeat it.
  const [missingIdentifier, setMissingIdentifier] = useState(false)
  const identifierError = missingIdentifier ? IDENTIFIER_REQUIRED_MESSAGE : e.identifiers
  const describedBy = (field: "school_email" | "student_id") =>
    [e[field] && `${field}-error`, "identifiers-help", identifierError && "identifiers-error"].filter(Boolean).join(" ")
  return (
    <form
      action={action}
      noValidate
      onSubmit={(event) => {
        const data = new FormData(event.currentTarget)
        if (!hasIdentifier(String(data.get("school_email") ?? ""), String(data.get("student_id") ?? ""))) {
          event.preventDefault()
          setMissingIdentifier(true)
          event.currentTarget.querySelector<HTMLInputElement>("#school_email")?.focus()
        }
      }}
      onChange={() => missingIdentifier && setMissingIdentifier(false)}
      className="mt-5 flex flex-col gap-5 border-t pt-5"
    >
      <DepartmentProgramFields
        idPrefix="verification_"
        departments={departments}
        programs={programs}
        defaultDepartmentId={defaults.department_id}
        defaultProgramId={defaults.program_id}
        required
        errors={{ department_id: e.department_id, program_id: e.program_id }}
      />
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-3 flex w-full gap-2 rounded-lg border bg-muted/40 px-3 py-2.5 text-sm font-medium">
          <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          You only need to provide either your WU-P email or Student ID number. You may also provide both.
        </legend>
        <div className="grid gap-5 sm:grid-cols-2">
          <FormField id="school_email" label="WU-P email" error={e.school_email}>
            <Input
              id="school_email"
              name="school_email"
              type="email"
              autoComplete="off"
              defaultValue={defaults.school_email}
              aria-invalid={e.school_email || identifierError ? true : undefined}
              aria-describedby={describedBy("school_email")}
            />
          </FormField>
          <FormField id="student_id" label="Student ID number" error={e.student_id}>
            <Input
              id="student_id"
              name="student_id"
              autoComplete="off"
              defaultValue={defaults.student_id}
              aria-invalid={e.student_id || identifierError ? true : undefined}
              aria-describedby={describedBy("student_id")}
            />
          </FormField>
        </div>
        {identifierError && (
          <p id="identifiers-error" role="alert" className="text-sm text-destructive">
            {identifierError}
          </p>
        )}
      </fieldset>
      <p id="identifiers-help" className="text-xs leading-relaxed text-muted-foreground">
        Your enrollment will be reviewed by an administrator. Submitting these details does not give access by itself. We never ask for your
        school email password or student portal password.
        {reverify && " Submitting changes pauses enrolled-student access until an administrator verifies you again."}
      </p>
      {state?.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <PendingSubmitButton pendingLabel="Submitting…">{reverify ? "Submit for re-verification" : "Request student verification"}</PendingSubmitButton>
        {onCancel && (
          <button type="button" onClick={onCancel} className="h-9 cursor-pointer rounded-lg border px-4 text-sm font-medium transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/40">
            Cancel
          </button>
        )}
      </div>
    </form>
  )
}
