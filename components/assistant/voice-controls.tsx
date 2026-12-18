"use client"

import { Tooltip } from "@base-ui/react/tooltip"
import { Mic, Square, Volume2, X } from "lucide-react"

import { useReadAloud } from "@/hooks/use-read-aloud"
import { VOICE_LANGUAGES, type VoiceLanguage } from "@/lib/speech/speech-text"
import { cn } from "cn"

// Voice controls for the assistant: the composer's microphone (speech to text) and the
// "Read aloud" action under an answer (text to speech). Both use only the browser's Web
// Speech API and render nothing where it is unavailable, so typing and reading still work.

/** Neutral at rest; green on hover, keyboard focus and while active. */
const controlButton = cn(
  "relative inline-flex shrink-0 cursor-pointer items-center justify-center rounded-xl text-muted-foreground transition-[color,background-color] duration-150 ease-out outline-none",
  "hover:bg-accent hover:text-[var(--brand-green)] focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
)
const activeButton = "bg-accent text-[var(--brand-green)]"

/** Tooltip above a control, on hover and keyboard focus. The control keeps its own aria-label. */
export function ControlTip({ label, children }: { label: string; children: React.ReactElement }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger render={children} />
      <Tooltip.Portal>
        <Tooltip.Positioner side="top" sideOffset={6} className="z-50">
          <Tooltip.Popup className="max-w-64 rounded-md bg-foreground px-2 py-1 text-xs font-medium text-background shadow-sm">{label}</Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}

export const VOICE_PRIVACY_NOTE = "Speech may be processed by your browser's speech service. No audio is saved."
export const LISTENING_MESSAGE = `Listening… ${VOICE_PRIVACY_NOTE}`

/**
 * The composer's voice buttons: the recognition language (EN / FIL), then the microphone.
 * While listening the microphone becomes Stop (keep the words) with Cancel (discard) beside it.
 */
export function VoiceInputControls({
  lang,
  onLangChange,
  listening,
  disabled = false,
  onStart,
  onStop,
  onCancel,
  size = "default",
}: {
  lang: VoiceLanguage
  onLangChange: (lang: VoiceLanguage) => void
  listening: boolean
  disabled?: boolean
  onStart: () => void
  onStop: () => void
  onCancel: () => void
  size?: "default" | "large"
}) {
  const box = size === "large" ? "size-10" : "size-9"
  const current = VOICE_LANGUAGES.find((l) => l.code === lang) ?? VOICE_LANGUAGES[0]
  const next = VOICE_LANGUAGES.find((l) => l.code !== current.code) ?? current
  const langLabel = `Voice input language: ${current.label}. Switch to ${next.label}`

  return (
    <>
      <ControlTip label={langLabel}>
        <button
          type="button"
          onClick={() => onLangChange(next.code)}
          disabled={listening || disabled}
          aria-label={langLabel}
          className={cn(controlButton, size === "large" ? "h-10" : "h-9", "min-w-9 px-1.5 text-xs font-semibold tracking-wide")}
        >
          <span lang={current.code}>{current.short}</span>
        </button>
      </ControlTip>

      {listening ? (
        <>
          <ControlTip label="Cancel voice input (Esc)">
            <button type="button" onClick={onCancel} aria-label="Cancel voice input" className={cn(controlButton, box)}>
              <X className="size-4" aria-hidden="true" />
            </button>
          </ControlTip>
          <ControlTip label="Stop listening and keep the text">
            <button type="button" onClick={onStop} aria-label="Stop listening" className={cn(controlButton, box, activeButton, "voice-pulse")}>
              <Square className="size-3.5 fill-current" aria-hidden="true" />
            </button>
          </ControlTip>
        </>
      ) : (
        <ControlTip label={`Speak your question in ${current.label}. ${VOICE_PRIVACY_NOTE}`}>
          <button type="button" onClick={onStart} disabled={disabled} aria-label={`Speak your question (${current.label})`} className={cn(controlButton, box)}>
            <Mic className="size-4" aria-hidden="true" />
          </button>
        </ControlTip>
      )}
    </>
  )
}

/**
 * Response actions under a finished answer: Read aloud / Stop. Only one answer is read at a
 * time (starting one stops another), and nothing is read until the visitor asks.
 * `getText` builds the spoken text on demand from the answer as shown.
 */
export function AnswerActions({ id, getText }: { id: string; getText: () => string }) {
  const { supported, speaking, play, stop } = useReadAloud(id)
  if (!supported) return null
  const label = speaking ? "Stop reading aloud" : "Read aloud"
  return (
    <div className="mt-3 flex items-center gap-1">
      <ControlTip label={label}>
        <button
          type="button"
          onClick={() => (speaking ? stop() : play(getText()))}
          aria-label={label}
          className={cn(controlButton, "size-8 rounded-lg", speaking && activeButton)}
        >
          {speaking ? <Square className="size-3.5 fill-current" aria-hidden="true" /> : <Volume2 className="size-4" aria-hidden="true" />}
        </button>
      </ControlTip>
      {speaking && (
        <span role="status" className="text-xs text-muted-foreground">
          Reading aloud…
        </span>
      )}
    </div>
  )
}
