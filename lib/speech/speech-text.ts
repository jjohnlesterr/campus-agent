// Text helpers for the browser's voice features (Web Speech API). Pure functions, so they are
// shared by the hooks and covered by tests: turning a displayed answer into natural spoken
// text, choosing a language and a voice, and merging a transcript into typed text.
// Nothing here records or stores audio.

import { type StructuredAnswer, stripStepNumber } from "@/lib/ai/answer-types"

/** Recognition languages offered to visitors, each with fallbacks the browser may know instead. */
export const VOICE_LANGUAGES = [
  { code: "en-PH", short: "EN", label: "English", fallbacks: ["en-US"] },
  { code: "fil-PH", short: "FIL", label: "Filipino", fallbacks: ["tl-PH"] },
] as const

export type VoiceLanguage = (typeof VOICE_LANGUAGES)[number]["code"]

/** The language and its fallbacks, in the order to try them. */
export function recognitionLanguages(code: VoiceLanguage): string[] {
  const language = VOICE_LANGUAGES.find((l) => l.code === code) ?? VOICE_LANGUAGES[0]
  return [language.code, ...language.fallbacks]
}

/** Typed text plus a spoken transcript: what was typed is kept, the transcript follows it. */
export function mergeTranscript(typed: string, transcript: string, maxLength = 1000) {
  const spoken = transcript.replace(/\s+/g, " ").trim()
  if (!spoken) return typed
  const kept = typed.replace(/\s+$/, "")
  return (kept ? `${kept} ${spoken}` : spoken).slice(0, maxLength)
}

// Common Filipino function words. Two or more, making up a fair share of the words, mark a
// Filipino (or Taglish) answer.
const FILIPINO_WORDS = new Set(
  "ang ng mga sa ay na nang si ni kay ko mo po opo ito iyan iyon dito doon ka siya sila kami tayo namin natin ninyo nila hindi oo wala may mayroon kung kapag para upang dahil pero at o lang lamang din rin ba naman pa na-enroll paano saan kailan bakit ano sino ilan magkano kailangan dapat pwede puwede maaari ikaw kayo inyong iyong aking ating kanilang unang ikalawang hakbang tungkol".split(
    " ",
  ),
)

/** "fil-PH" for a mostly Filipino or Taglish text, otherwise "en-PH". */
export function detectSpeechLanguage(text: string): VoiceLanguage {
  const words = text.toLowerCase().match(/[a-zñ'-]+/g) ?? []
  if (!words.length) return "en-PH"
  const filipino = words.filter((w) => FILIPINO_WORDS.has(w)).length
  return filipino >= 2 && filipino / words.length >= 0.12 ? "fil-PH" : "en-PH"
}

type VoiceLike = Pick<SpeechSynthesisVoice, "lang" | "name" | "localService" | "default">

const normalizeLang = (lang: string) => lang.replace(/_/g, "-").toLowerCase()

/**
 * The best installed voice for a language: an exact match, then the same language in another
 * region, then (for Filipino, which few systems ship) an English voice, Philippine English
 * first. Null lets the browser use its default voice.
 */
export function pickVoice<V extends VoiceLike>(voices: readonly V[], lang: VoiceLanguage): V | null {
  const tiers: ((l: string) => boolean)[] =
    lang === "fil-PH"
      ? [(l) => l === "fil-ph", (l) => l === "tl-ph", (l) => l.startsWith("fil") || l.startsWith("tl"), (l) => l === "en-ph", (l) => l === "en-us", (l) => l.startsWith("en")]
      : [(l) => l === "en-ph", (l) => l === "en-us", (l) => l === "en-gb", (l) => l.startsWith("en")]
  for (const matches of tiers) {
    const found = voices.filter((v) => matches(normalizeLang(v.lang)))
    if (found.length) return found.find((v) => v.localService) ?? found[0]
  }
  return null
}

// Citation markers that mean nothing when heard: [1], [^2], [S3], [source 4], 【5†source】, (ref 6).
const CITATION = /\s*(?:\[\^?\s*(?:(?:source|src|ref|cite|s)\s*)?\d+(?:\s*[,–-]\s*\d+)*\s*\]|【[^】]*】|\(\s*(?:source|ref)\s*\d+\s*\))/gi
const URL = /\b(?:https?:\/\/|www\.)[^\s)>\]]+/gi
const TABLE_SEPARATOR = /^\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?$/

const cells = (row: string) =>
  row
    .replace(/^\s*\|/, "")
    .replace(/\|\s*$/, "")
    .split("|")
    .map((c) => c.trim())

const sentence = (text: string) => (!text ? "" : /[.!?:;]$/.test(text) ? text : `${text}.`)

/** One line of Markdown as plain speech: no markers, links read by their text, no URLs. */
function plainLine(line: string) {
  return line
    .replace(/\[([^\]]+)\]\((?:[^)]*)\)/g, "$1") // [text](url) → text
    .replace(URL, "")
    .replace(CITATION, "")
    .replace(/^\s{0,3}#{1,6}\s+/, "") // headings
    .replace(/^\s*>\s?/, "") // quotes
    .replace(/^\s*(?:[-*•+]|\d{1,2}[.)])\s+/, "") // list markers
    .replace(/(\*\*|__)(.+?)\1/g, "$2") // bold
    .replace(/(^|[\s(])[*_]([^*_\s][^*_]*?)[*_](?=[\s).,;:!?]|$)/g, "$1$2") // italics
    .replace(/`+/g, "")
    .replace(/\s*\(\s*(?:see|visit|at|link|here)?\s*\)/gi, "") // "(see )" once its URL is gone
    .replace(/\s+([).,;:!?])/g, "$1")
    .replace(/\s+/g, " ")
    .trim()
}

/**
 * Markdown (as answers use it) to speech: headings, list items and table rows become short
 * sentences in reading order. Table rows are read with their column names ("Fee: Tuition,
 * Amount: 500 pesos"). URLs, citation markers and Markdown syntax are left out.
 */
export function markdownToSpeech(markdown: string) {
  const lines = markdown.replace(/```[\s\S]*?```/g, " ").split("\n")
  const out: string[] = []
  let header: string[] | null = null
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim()
    if (!raw) {
      header = null
      continue
    }
    if (raw.includes("|") && (raw.startsWith("|") || TABLE_SEPARATOR.test(lines[i + 1]?.trim() ?? ""))) {
      if (TABLE_SEPARATOR.test(raw)) continue
      const row = cells(raw).map(plainLine)
      if (!header && TABLE_SEPARATOR.test(lines[i + 1]?.trim() ?? "")) {
        header = row
        continue
      }
      const spoken = row.map((c, j) => (c && header?.[j] ? `${header[j]}: ${c}` : c)).filter(Boolean)
      out.push(sentence(spoken.join(", ")))
      continue
    }
    header = null
    out.push(sentence(plainLine(raw)))
  }
  return out.filter(Boolean).join(" ")
}

/**
 * What "Read aloud" says for an answer, in the order it is shown: the summary, the numbered
 * steps, requirements, other details, what the sources do not cover, and the source names.
 * The displayed answer is not changed.
 */
export function answerToSpeech(answer: StructuredAnswer) {
  const parts = [markdownToSpeech(answer.summary)]
  if (answer.status !== "not_found") {
    if (answer.steps.length) {
      parts.push("Steps.")
      answer.steps.forEach((step, i) => parts.push(`Step ${i + 1}. ${markdownToSpeech(stripStepNumber(step))}`))
    }
    if (answer.requirements.length) {
      parts.push("Requirements.")
      answer.requirements.forEach((r) => parts.push(markdownToSpeech(r)))
    }
    if (answer.details) {
      if (answer.steps.length || answer.requirements.length) parts.push("Good to know.")
      parts.push(markdownToSpeech(answer.details))
    }
    if (answer.status === "partial" && answer.gaps) parts.push(markdownToSpeech(answer.gaps))
    const sources = answer.sources.map((s) => plainLine(s.label)).filter(Boolean)
    if (sources.length) parts.push(sentence(`${sources.length > 1 ? "Sources" : "Source"}: ${sources.join("; ")}`))
  }
  return parts.filter(Boolean).join(" ").replace(/\s+/g, " ").trim()
}

/**
 * Short pieces for the speech queue. Some browsers stop a single long utterance after about
 * 15 seconds, so text is split at sentence ends (then commas, then spaces) into pieces of at
 * most `max` characters.
 */
export function chunkForSpeech(text: string, max = 220) {
  const chunks: string[] = []
  let current = ""
  const push = (piece: string) => {
    if (!piece) return
    if (current && current.length + 1 + piece.length > max) {
      chunks.push(current)
      current = piece
    } else current = current ? `${current} ${piece}` : piece
  }
  for (const sentenceText of text.trim().split(/(?<=[.!?;])\s+/)) {
    if (sentenceText.length <= max) {
      push(sentenceText)
      continue
    }
    let rest = sentenceText
    while (rest.length > max) {
      const cut = Math.max(rest.lastIndexOf(", ", max), rest.lastIndexOf(" ", max))
      const at = cut > max / 3 ? cut + 1 : max
      push(rest.slice(0, at).trim())
      rest = rest.slice(at).trim()
    }
    push(rest)
  }
  if (current) chunks.push(current)
  return chunks
}
