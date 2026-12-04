"use client"

import { CircleCheck } from "lucide-react"
import { useActionState, useTransition } from "react"

import { updateProfile } from "@/app/app/(shell)/profile/actions"
import { Field, fieldAria } from "@/components/shared/form-field"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

export type ProfileValues = {
  full_name: string
}

/**
 * Personal Information: the user's name (the registered email is shown, read-only, by the
 * profile picture). Department and program are part of Student Verification, not this form,
 * so saving here never changes enrollment details or verification.
 */
export function ProfileForm({ values }: { values: ProfileValues }) {
  const [state, formAction, pending] = useActionState(updateProfile, undefined)
  const [, startTransition] = useTransition()
  const e = state?.fieldErrors ?? {}

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        startTransition(() => formAction(data))
      }}
      className="flex flex-col gap-5"
    >
      <Field id="full_name" label="Full name" error={e.full_name}>
        <Input id="full_name" name="full_name" defaultValue={values.full_name} autoComplete="name" required {...fieldAria("full_name", e.full_name)} />
      </Field>

      {state?.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? "Saving…" : "Save changes"}
        </Button>
        {state?.saved && !pending && (
          <p role="status" className="flex items-center gap-2 text-sm text-[var(--success)]">
            <CircleCheck className="size-4" aria-hidden="true" />
            Changes saved.
          </p>
        )}
      </div>
    </form>
  )
}
