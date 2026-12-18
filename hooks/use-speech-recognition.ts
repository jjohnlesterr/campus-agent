"use client"

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react"

import { type VoiceLanguage, recognitionLanguages } from "@/lib/speech/speech-text"

// Voice input with the browser's own speech recognition (Web Speech API). The browser asks
// for the microphone only when start() runs, i.e. when the visitor presses the microphone.
// No audio reaches this app: the browser returns text only, and nothing is stored or logged.

/** The parts of the (still unstandardized, often prefixed) SpeechRecognition API used here. */
type RecognitionAlternative = { transcript: string }
type RecognitionResult = { readonly length: number; readonly isFinal: boolean; [index: number]: RecognitionAlternative }
type RecognitionEvent = { readonly results: { readonly length: number; [index: number]: RecognitionResult } }
type RecognitionErrorEvent = { readonly error: string }
export type Recognition = {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  onstart: (() => void) | null
  onresult: ((event: RecognitionEvent) => void) | null
  onerror: ((event: RecognitionErrorEvent) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}
type RecognitionConstructor = new () => Recognition

export function getRecognitionConstructor(): RecognitionConstructor | null {
  if (typeof window === "undefined") return null
  const w = window as unknown as { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

const isSupported = () => getRecognitionConstructor() !== null
const noSubscription = () => () => {}

export type VoiceStatus = "idle" | "starting" | "listening"

/** What the visitor is told when voice input stops with a problem. Typing always still works. */
export const VOICE_ERRORS = {
  "not-allowed": "Microphone access is blocked. Allow it in your browser settings, or type your question.",
  "audio-capture": "No microphone was found. Connect one, or type your question.",
  "no-speech": "No speech was heard. Try again, or type your question.",
  network: "Voice input needs an internet connection. Try again, or type your question.",
  language: "Voice input isn't available in this language on this browser. Try the other language, or type your question.",
  other: "Voice input stopped unexpectedly. Try again, or type your question.",
} as const

export type VoiceErrorKind = keyof typeof VOICE_ERRORS

export function voiceErrorKind(code: string): VoiceErrorKind | null {
  switch (code) {
    case "aborted":
      return null // stopped on purpose
    case "not-allowed":
    case "service-not-allowed":
      return "not-allowed"
    case "audio-capture":
      return "audio-capture"
    case "no-speech":
      return "no-speech"
    case "network":
      return "network"
    case "language-not-supported":
      return "language"
    default:
      return "other"
  }
}

type Handlers = {
  /** Recognition is about to start (stop read-aloud, remember the typed text). */
  onStart?: () => void
  /** The transcript so far, interim words included; replaces the previous one. */
  onTranscript: (transcript: string) => void
  /** Cancelled by the visitor: put the typed text back. */
  onCancel?: () => void
}

/**
 * Speech recognition for one text box. One session at a time: start() does nothing while one
 * is active. stop() ends listening and keeps the words; cancel() discards them. The session is
 * aborted when the component unmounts. Unsupported languages fall back to the next one listed
 * (e.g. fil-PH, then tl-PH).
 */
export function useSpeechRecognition(lang: VoiceLanguage, handlers: Handlers) {
  const supported = useSyncExternalStore(noSubscription, isSupported, () => false)
  const [status, setStatus] = useState<VoiceStatus>("idle")
  const [error, setError] = useState<VoiceErrorKind | null>(null)
  const active = useRef<Recognition | null>(null)
  const latest = useRef(handlers)
  useLayoutEffect(() => {
    latest.current = handlers
  })

  const begin = useCallback((first: string[]) => {
    const run = (languages: string[]) => {
      const Constructor = getRecognitionConstructor()
      if (!Constructor || !languages.length) {
        setStatus("idle")
        setError(Constructor ? "language" : "other")
        return
      }
      const recognition = new Constructor()
      recognition.lang = languages[0]
      recognition.continuous = false // one question, ending at a pause
      recognition.interimResults = true
      recognition.maxAlternatives = 1
      let failure: VoiceErrorKind | null = null
      let retryLanguage = false

      recognition.onstart = () => {
        if (active.current === recognition) setStatus("listening")
      }
      recognition.onresult = (event) => {
        if (active.current !== recognition) return
        let transcript = ""
        for (let i = 0; i < event.results.length; i++) transcript += event.results[i][0]?.transcript ?? ""
        latest.current.onTranscript(transcript)
      }
      recognition.onerror = (event) => {
        if (active.current !== recognition) return
        const kind = voiceErrorKind(event.error)
        if (kind === "language" && languages.length > 1) retryLanguage = true
        else failure = kind
      }
      recognition.onend = () => {
        if (active.current !== recognition) return
        active.current = null
        if (retryLanguage) {
          run(languages.slice(1))
          return
        }
        setStatus("idle")
        setError(failure)
      }

      active.current = recognition
      setStatus("starting")
      try {
        recognition.start()
      } catch {
        active.current = null
        setStatus("idle")
        setError("other")
      }
    }
    run(first)
  }, [])

  const start = useCallback(() => {
    if (active.current || !getRecognitionConstructor()) return // never two sessions at once
    setError(null)
    latest.current.onStart?.()
    begin(recognitionLanguages(lang))
  }, [begin, lang])

  /** Stop listening and keep what was heard (the last words may still arrive). */
  const stop = useCallback(() => {
    active.current?.stop()
  }, [])

  /** Stop listening and discard the transcript; `restore` puts the typed text back. */
  const cancel = useCallback((restore = true) => {
    const recognition = active.current
    if (!recognition) return
    active.current = null // ignore anything it still sends
    recognition.abort()
    setStatus("idle")
    setError(null)
    if (restore) latest.current.onCancel?.()
  }, [])

  const clearError = useCallback(() => setError(null), [])

  useEffect(
    () => () => {
      const recognition = active.current
      active.current = null
      recognition?.abort()
    },
    [],
  )

  return { supported, status, listening: status !== "idle", error, start, stop, cancel, clearError }
}
