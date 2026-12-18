"use client"

import { ArrowUp, LoaderCircle, type LucideIcon } from "lucide-react"
import { useEffect, useId, useRef, useState } from "react"

import { LISTENING_MESSAGE, VoiceInputControls } from "@/components/assistant/voice-controls"
import { VOICE_ERRORS, useSpeechRecognition } from "@/hooks/use-speech-recognition"
import { stopReadAloud } from "@/lib/speech/read-aloud"
import { type VoiceLanguage, mergeTranscript } from "@/lib/speech/speech-text"
import { cn } from "cn"

/** An example question chip: plain text, or text with a small leading icon. */
export type Suggestion = string | { text: string; icon: LucideIcon }

// Question input shared by the public landing page and the student chat.
// With `onAsk`, questions are sent to Campus Agent. Without it (public landing
// page, not connected yet), submitting shows `notConnectedMessage` instead of
// pretending to answer.
export function QuestionComposer({
  placeholder,
  suggestions = [],
  notConnectedMessage,
  onAsk,
  busy = false,
  size = "default",
  autoFocus = false,
  centerSuggestions = false,
  voice = false,
}: {
  placeholder: string
  suggestions?: Suggestion[]
  notConnectedMessage?: string
  /** Sends the question; resolve `false` to keep the text (e.g. on error). */
  onAsk?: (question: string) => Promise<boolean>
  busy?: boolean
  size?: "default" | "large"
  autoFocus?: boolean
  /**
   * Center the example-question chips under the input: true / "narrow"
   * keeps them in a 36rem column; "full" (New conversation) uses the composer width, so six
   * chips wrap into about two balanced rows. "row" (public landing page) also uses the composer
   * width, so its three chips share one row on desktop and wrap on phones.
   */
  centerSuggestions?: boolean | "narrow" | "full" | "row"
  /**
   * Offer voice input (browser speech recognition) beside the send button, where the browser
   * supports it. The transcript goes into the text box to review; it is never sent by itself.
   */
  voice?: boolean
}) {
  const id = useId()
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const [value, setValue] = useState("")
  const [status, setStatus] = useState<string | null>(null)
  const [voiceLang, setVoiceLang] = useState<VoiceLanguage>("en-PH")
  // The typed text when listening started: kept, with the transcript after it.
  const typedBeforeVoice = useRef("")
  const speech = useSpeechRecognition(voiceLang, {
    onStart: () => {
      stopReadAloud() // never talk over the microphone
      typedBeforeVoice.current = value
      setStatus(null)
    },
    onTranscript: (transcript) => setValue(mergeTranscript(typedBeforeVoice.current, transcript)),
    onCancel: () => setValue(typedBeforeVoice.current),
  })
  const voiceOn = voice && speech.supported
  const voiceMessage = !voiceOn ? null : speech.listening ? LISTENING_MESSAGE : speech.error ? VOICE_ERRORS[speech.error] : null
  const statusText = voiceMessage ?? status

  // Fit the box to dictated text, and when listening ends hand the text back for editing.
  const wasListening = useRef(false)
  useEffect(() => {
    const el = textareaRef.current
    if (!voiceOn || !el) return
    resize(el)
    if (wasListening.current && !speech.listening && window.matchMedia("(pointer: fine)").matches) {
      el.focus()
      el.setSelectionRange(el.value.length, el.value.length)
    }
    wasListening.current = speech.listening
  }, [value, voiceOn, speech.listening])

  function resize(el: HTMLTextAreaElement) {
    el.style.height = "auto"
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`
  }

  async function send(text: string) {
    const question = text.trim()
    if (!question || busy) {
      textareaRef.current?.focus()
      return
    }
    if (!onAsk) {
      setStatus(notConnectedMessage ?? null)
      return
    }
    speech.cancel(false) // sending ends listening; late words must not refill the box
    setValue("")
    const ok = await onAsk(question)
    if (!ok) setValue(question)
  }

  function applySuggestion(text: string) {
    if (onAsk) {
      void send(text)
      return
    }
    setValue(text)
    setStatus(null)
    const el = textareaRef.current
    if (el) {
      el.value = text
      resize(el)
      el.focus()
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void send(value)
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && speech.listening) {
            e.preventDefault()
            speech.cancel()
          }
        }}
        className={cn(
          "group flex items-end gap-2 rounded-2xl border border-input bg-background p-2 shadow-[0_1px_3px_oklch(0.22_0.03_155/0.06)] transition-[border-color,box-shadow] focus-within:border-[var(--brand-green)]/60 focus-within:ring-3 focus-within:ring-ring/15",
          size === "large" && "p-2.5 pl-3"
        )}
      >
        <label htmlFor={id} className="sr-only">
          Your question
        </label>
        <textarea
          ref={textareaRef}
          id={id}
          name="question"
          rows={1}
          value={value}
          autoFocus={autoFocus}
          maxLength={1000}
          placeholder={placeholder}
          aria-describedby={statusText ? `${id}-status` : undefined}
          readOnly={speech.listening}
          onChange={(e) => {
            setValue(e.target.value)
            setStatus(null)
            speech.clearError()
            resize(e.target)
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault()
              void send(value)
            }
          }}
          className={cn(
            "max-h-[200px] min-h-10 flex-1 resize-none bg-transparent px-2 py-2 text-base leading-6 outline-none field-sizing-content placeholder:text-muted-foreground",
            size === "large" && "min-h-12 py-3"
          )}
        />
        {voiceOn && (
          <VoiceInputControls
            lang={voiceLang}
            onLangChange={setVoiceLang}
            listening={speech.listening}
            disabled={busy}
            onStart={speech.start}
            onStop={speech.stop}
            onCancel={() => speech.cancel()}
            size={size}
          />
        )}
        <button
          type="submit"
          aria-label={busy ? "Waiting for answer" : "Ask"}
          className={cn(
            "inline-flex shrink-0 items-center justify-center rounded-xl bg-[var(--brand-green)] text-white transition-[background-color,opacity,transform] duration-150 ease-out outline-none focus-visible:ring-3 focus-visible:ring-ring/50 enabled:cursor-pointer enabled:hover:bg-primary enabled:active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none motion-reduce:enabled:active:scale-100",
            size === "large" ? "size-10" : "size-9"
          )}
          disabled={busy || !value.trim()}
        >
          {busy ? (
            <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <ArrowUp className="size-4" aria-hidden="true" />
          )}
        </button>
      </form>

      <p
        id={`${id}-status`}
        role="status"
        className={cn("flex items-start gap-2 text-sm text-muted-foreground", !statusText && "sr-only")}
      >
        {voiceOn && speech.listening && <span aria-hidden="true" className="voice-pulse mt-1.5 size-2 shrink-0 rounded-full bg-[var(--brand-green)]" />}
        {statusText}
      </p>

      {suggestions.length > 0 && (
        <ul
          className={cn(
            "flex flex-wrap gap-x-2 gap-y-2",
            centerSuggestions && "mx-auto justify-center",
            (centerSuggestions === true || centerSuggestions === "narrow") && "max-w-xl",
            centerSuggestions === "row" && "w-full",
            // "full": on desktop, up to 780px — wider than the input — centered on it, so the six
            // chips fit two rows of three. Never wider than the area beside the 16rem sidebar.
            centerSuggestions === "full" && "lg:relative lg:left-1/2 lg:w-[min(780px,calc(100vw-16rem-2rem))] lg:max-w-none lg:-translate-x-1/2"
          )}
          aria-label="Example questions"
        >
          {suggestions.map((s) => {
            const { text, icon: Icon } = typeof s === "string" ? { text: s, icon: null } : s
            return (
              <li key={text}>
                <button
                  type="button"
                  onClick={() => applySuggestion(text)}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-full border bg-background px-3 py-1.5 text-sm text-secondary-foreground transition-[color,background-color,border-color,transform] duration-150 ease-out outline-none focus-visible:ring-3 focus-visible:ring-ring/40 enabled:cursor-pointer enabled:hover:border-primary/35 enabled:hover:bg-primary/5 enabled:hover:text-primary enabled:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none motion-reduce:enabled:active:scale-100"
                >
                  {Icon && <Icon className="size-3.5 shrink-0" aria-hidden="true" />}
                  {text}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
