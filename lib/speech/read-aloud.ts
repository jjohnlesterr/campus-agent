// One read-aloud player for the whole page (window.speechSynthesis), so only one answer is
// spoken at a time. Components follow it through subscribeReadAloud / getSpeakingId (see
// hooks/use-read-aloud.ts). Safe to import on the server: nothing touches `window` until a
// function runs in the browser.

import { type VoiceLanguage, chunkForSpeech, detectSpeechLanguage, pickVoice } from "@/lib/speech/speech-text"

let speakingId: string | null = null
let session = 0 // bumped on every start and stop, so events from an old utterance are ignored
let pageHideBound = false
const listeners = new Set<() => void>()

function setSpeaking(id: string | null) {
  if (speakingId === id) return
  speakingId = id
  for (const listener of listeners) listener()
}

function synth() {
  try {
    return typeof window !== "undefined" && "speechSynthesis" in window && typeof window.SpeechSynthesisUtterance === "function"
      ? window.speechSynthesis
      : null
  } catch {
    return null
  }
}

export const isReadAloudSupported = () => synth() !== null

export function subscribeReadAloud(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** The id of the answer being read aloud, or null. */
export const getSpeakingId = () => speakingId

/** Stops whatever is being read. Safe to call at any time. */
export function stopReadAloud() {
  session += 1
  setSpeaking(null)
  try {
    synth()?.cancel()
  } catch {
    // Nothing to stop.
  }
}

/**
 * Reads `text` aloud for answer `id`, stopping any other answer first. The voice follows the
 * text's language unless `lang` is given. Returns false when the browser cannot speak.
 */
export function readAloud(id: string, text: string, lang: VoiceLanguage = detectSpeechLanguage(text)) {
  const speech = synth()
  const chunks = chunkForSpeech(text)
  if (!speech || !chunks.length) return false
  // Stop the previous answer without announcing a stop in between.
  session += 1
  try {
    speech.cancel()
  } catch {
    // Nothing to stop.
  }
  const mine = session
  if (!pageHideBound) {
    // Leaving or reloading the page: some browsers would otherwise keep talking.
    window.addEventListener("pagehide", stopReadAloud)
    pageHideBound = true
  }
  const voice = pickVoice(speech.getVoices(), lang)
  const finish = () => {
    if (session === mine) setSpeaking(null)
  }
  setSpeaking(id)
  try {
    if (speech.paused) speech.resume()
    chunks.forEach((chunk, i) => {
      const utterance = new SpeechSynthesisUtterance(chunk)
      utterance.lang = voice?.lang ?? lang
      if (voice) utterance.voice = voice
      if (i === chunks.length - 1) utterance.onend = finish
      utterance.onerror = (event) => {
        // "interrupted" / "canceled" come from stopping on purpose; anything else ends playback.
        if (event.error !== "interrupted" && event.error !== "canceled") stopReadAloudIf(mine)
      }
      speech.speak(utterance)
    })
    return true
  } catch {
    stopReadAloudIf(mine)
    return false
  }
}

function stopReadAloudIf(mine: number) {
  if (session === mine) stopReadAloud()
}
