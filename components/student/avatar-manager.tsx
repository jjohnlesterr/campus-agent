"use client"

import { Camera, CircleCheck, LoaderCircle, Trash2 } from "lucide-react"
import { useEffect, useId, useRef, useState, useTransition } from "react"

import { removeAvatar, uploadAvatar } from "@/app/app/(shell)/profile/actions"
import { UserAvatar } from "@/components/student/user-avatar"
import { Button } from "@/components/ui/button"
import { AVATAR_ACCEPT, AVATAR_MAX_BYTES, AVATAR_SIZE_ERROR, AVATAR_TYPE_ERROR, AVATAR_TYPES } from "@/lib/avatar-rules"
import { detectMimeType } from "@/lib/sources"

type Feedback = { tone: "success" | "error"; text: string } | null

/**
 * Profile photo: the current picture (or initials), Change photo with a square preview of
 * how it will be framed, and Remove photo. The browser checks size and type for quick
 * feedback; the server checks again and does the actual resizing and cropping.
 */
export function AvatarManager({ name, email, avatarUrl }: { name: string; email: string | null; avatarUrl: string | null }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const statusId = useId()
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<Feedback>(null)
  const [action, setAction] = useState<"upload" | "remove" | null>(null)
  const [pending, startTransition] = useTransition()

  useEffect(() => {
    if (!preview) return
    return () => URL.revokeObjectURL(preview)
  }, [preview])

  function reset() {
    setFile(null)
    setPreview(null)
    if (inputRef.current) inputRef.current.value = ""
  }

  async function choose(event: React.ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0]
    setFeedback(null)
    if (!chosen) return
    const type = detectMimeType(new Uint8Array(await chosen.slice(0, 16).arrayBuffer()))
    if (!type || !(AVATAR_TYPES as readonly string[]).includes(type)) {
      reset()
      setFeedback({ tone: "error", text: AVATAR_TYPE_ERROR })
      return
    }
    if (chosen.size > AVATAR_MAX_BYTES) {
      reset()
      setFeedback({ tone: "error", text: AVATAR_SIZE_ERROR })
      return
    }
    setFile(chosen)
    setPreview(URL.createObjectURL(chosen))
  }

  function run(which: "upload" | "remove") {
    setFeedback(null)
    setAction(which)
    startTransition(async () => {
      let result
      if (which === "upload" && file) {
        const data = new FormData()
        data.set("avatar", file)
        result = await uploadAvatar(data).catch(() => null)
      } else {
        result = await removeAvatar().catch(() => null)
      }
      setAction(null)
      if (!result) {
        setFeedback({ tone: "error", text: "Something went wrong. Please try again." })
        return
      }
      if (!result.ok) {
        setFeedback({ tone: "error", text: result.error })
        return
      }
      reset()
      setFeedback({ tone: "success", text: result.message })
    })
  }

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
      <div className="relative shrink-0">
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element -- local preview of the chosen file
          <img src={preview} alt="Preview of your new profile photo" className="size-20 rounded-full object-cover ring-2 ring-primary/30" />
        ) : (
          <UserAvatar name={name} src={avatarUrl} size="xl" />
        )}
        {pending && (
          <span className="absolute inset-0 flex items-center justify-center rounded-full bg-background/70">
            <LoaderCircle className="size-5 animate-spin text-primary motion-reduce:animate-none" aria-hidden="true" />
          </span>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{name}</p>
        <p className="truncate text-sm text-muted-foreground">{email}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">Registered account email, used to sign in. Student verification does not change it.</p>

        <input ref={inputRef} type="file" accept={AVATAR_ACCEPT} onChange={choose} className="sr-only" tabIndex={-1} aria-hidden="true" />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {file ? (
            <>
              <Button type="button" size="sm" onClick={() => run("upload")} disabled={pending}>
                {action === "upload" ? "Uploading…" : "Save photo"}
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={reset} disabled={pending}>
                Cancel
              </Button>
            </>
          ) : (
            <>
              <Button type="button" size="sm" variant="outline" onClick={() => inputRef.current?.click()} disabled={pending} aria-describedby={`${statusId}-hint`}>
                <Camera aria-hidden="true" />
                {avatarUrl ? "Change photo" : "Upload photo"}
              </Button>
              {avatarUrl && (
                <Button type="button" size="sm" variant="ghost" onClick={() => run("remove")} disabled={pending} className="text-destructive hover:bg-destructive/10 hover:text-destructive">
                  <Trash2 aria-hidden="true" />
                  {action === "remove" ? "Removing…" : "Remove photo"}
                </Button>
              )}
            </>
          )}
        </div>
        <p id={`${statusId}-hint`} className="mt-2 text-xs text-muted-foreground">
          {file ? "Your photo will be cropped to a centered square, as shown." : "JPEG, PNG or WebP, up to 2 MB. Shown as a square, up to 512 × 512 pixels."}
        </p>
        <div id={statusId} aria-live="polite">
          {feedback && (
            <p role={feedback.tone === "error" ? "alert" : "status"} className={feedback.tone === "error" ? "mt-2 text-sm text-destructive" : "mt-2 flex items-center gap-1.5 text-sm text-[var(--success)]"}>
              {feedback.tone === "success" && <CircleCheck className="size-4" aria-hidden="true" />}
              {feedback.text}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
