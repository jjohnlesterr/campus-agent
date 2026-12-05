// Multi-turn context for retrieval. A follow-up such as "Paano naman sa Nursing?" after
// "Magkano tuition sa CECT?" is rewritten into a complete search query ("magkano tuition
// nursing") before routing, query expansion and knowledge search. Pure module: no
// database or AI.
//
// Only the student's own previous QUESTIONS are used — never earlier answers — so a
// prior AI answer is never treated as evidence, and nothing retrieved under an access
// level the user no longer has can re-enter the request. Every request still searches
// fresh, under the current session's access.

import { normalize } from "@/lib/campus/location-match"

/** How many earlier questions are considered (the most recent ones). */
export const HISTORY_LIMIT = 3
const MAX_HISTORY_CHARS = 300

// ---------- University name ----------

// Not inside an address or domain ("wup.edu.ph", "info@wup…").
const UNIVERSITY_NAME =
  /(?<![@.\w])(?:(?:wesleyan|weslyan|wesleyen|wesleyian)(?:\s+university)?(?:\s*[-–—,]?\s*(?:of\s+the\s+)?philippines)?|wu\s*[-.]?\s*p|wup)\b(?!\.\w|@)/gi

/** Every spelling of the university's name ("WUP", "WU P", "Wesleyan University–Philippines", "Weslyan") becomes "WU-P". */
export function canonicalUniversity(text: string) {
  return text.replace(UNIVERSITY_NAME, "WU-P")
}

// ---------- Follow-up detection ----------

/** "What about…", "E sa…", "Paano naman…": the message continues the previous question. */
const MARKER =
  /^(?:(?:e|eh|ehh|at|and|so|ok|okay|sige|tapos|pati|also)\s+)?(?:(?:how|what)\s+about|(?:paano|pano|papaano|ano|anong|magkano|kumusta|kamusta)\s+naman|(?:para\s+)?naman|para\s+sa|sa|for)\b|^(?:e|eh|ehh|at|and|tapos|pati)\b/
const NAMAN = /\bnaman\b/
// Words that point back at the previous question's subject. "there" is left out ("Is there…?").
const PRONOUN = /\b(?:it|its|that|those|them|they|yun|yon|iyon|iyan|yan|niya|nito|niyan|dun|doon|diyan|dyan|ito)\b/
/** The student starts a new topic on purpose. */
const NEW_TOPIC =
  /\b(?:new|different|another|other)\s+(?:topic|question|tanong)\b|\b(?:iba|ibang)\s+(?:na\s+)?(?:topic|tanong|usapan)\b|\bchange\s+(?:the\s+)?topic\b|\biba\s+namang\s+tanong\b/

// What is asked ABOUT a subject: amount, requirements, procedure, place, hours, dates…
// Carried over when a follow-up names only a new subject ("E sa Nursing?").
const ASPECTS = [
  /\b(?:magkano|how much|tuition(?: fees?)?|matrikula|fees?|cost|price|presyo|halaga|bayad|bayaran|payments?)\b/g,
  /\b(?:requirements?|reqs?|rekisito|kailangan|kinakailangan|qualifications?|eligibility)\b/g,
  /\b(?:how (?:do|can|to|should)(?: i| we)?|paano|pano|papaano|procedures?|process|proseso|steps?|hakbang)\b/g,
  /\b(?:(?:student )?(?:organizations?|orgs?|clubs?)|organisasyon)\b/g,
  /\b(?:where(?: is| are| can i find)?|nasaan|nasan|asan|saan(?: ang)?|location|located)\b/g,
  /\b(?:office hours|what time|anong oras|hours|open|closing)\b/g,
  /\b(?:kailan|kelan|when|deadlines?|schedules?|petsa)\b/g,
]

// Entity groups: a follow-up naming one of a group replaces the previous one of that group
// ("TOR" → "diploma", "freshmen" → "transferees", "CECT" → "Nursing").
const GROUPS: RegExp[] = [
  /\b(?:cas|cams|cba|ccje|cect|chtm|coed|con|nursing|engineering|education|business|accountancy|criminology|criminal|hospitality|tourism|arts|sciences|allied|medical|computer|technology|bsit|bscs|bsn)\b/g,
  /\b(?:freshmen|freshman|freshies|incoming|transferees?|returning|returnees?|foreign|shiftees?|graduating|old|new|continuing)\b/g,
  /\b(?:tor|transcript|diploma|coe|cor|certificates?|certification|good moral|form 137|form 138|id|honorable dismissal)\b/g,
]
const BROADEN = /\b(?:all|lahat|every|bawat|whole|buong|overall|general)\b/

// Function words that carry no subject.
const STOPWORDS = new Set([
  "a", "an", "the", "is", "are", "was", "were", "be", "do", "does", "did", "i", "me", "my", "we", "you", "your", "of", "to",
  "in", "on", "at", "for", "and", "or", "with", "about", "what", "how", "which", "who", "can", "could", "would", "should",
  "will", "there", "this", "please", "pls", "also", "too", "so", "ok", "okay", "then", "e", "eh", "ehh", "at", "ang", "ng",
  "sa", "si", "mga", "ba", "po", "yung", "ung", "naman", "lang", "din", "rin", "ko", "mo", "ako", "ka", "ano", "anong",
  "may", "meron", "mayroon", "para", "tapos", "pati", "sige", "kumusta", "kamusta", "nga", "pa", "na", "ay", "kaya", "wu-p", "wup",
  "it", "its", "that", "those", "them", "they", "yun", "yon", "iyon", "iyan", "yan", "niya", "nito", "niyan", "dun", "doon", "diyan", "dyan", "ito",
])

function aspectsOf(text: string) {
  return ASPECTS.flatMap((pattern) => text.match(pattern) ?? [])
}

function withoutAspects(text: string) {
  return ASPECTS.reduce((t, pattern) => t.replace(pattern, " "), text)
}

function contentWords(text: string) {
  return text.split(" ").filter((w) => w && !STOPWORDS.has(w))
}

function stripMarker(text: string) {
  return text.replace(MARKER, " ").replace(/\s+/g, " ").trim()
}

/** True when `current` only makes sense together with `previous`. */
export function isFollowUp(current: string, previous: string) {
  const text = normalize(current)
  if (!text || !normalize(previous) || NEW_TOPIC.test(text)) return false
  const words = text.split(" ")
  if (words.length > 12) return false
  if (MARKER.test(text) || (NAMAN.test(text) && words.length <= 8) || PRONOUN.test(text)) return true
  const subject = contentWords(withoutAspects(text))
  // "Magkano?", "Requirements?": an aspect with no subject of its own.
  if (subject.length === 0 && aspectsOf(text).length > 0) return true
  // "Nursing?", "Transferees?": just another member of an entity group the previous question used.
  const prev = normalize(previous)
  return words.length <= 2 && aspectsOf(prev).length > 0 && GROUPS.some((g) => (text.match(g) ?? []).length > 0 && (prev.match(g) ?? []).length > 0)
}

/**
 * The complete retrieval query for `current` given the previous question (itself already
 * resolved). Returns `current` unchanged when it is not a follow-up.
 */
export function resolveAgainst(current: string, previous: string) {
  if (!isFollowUp(current, previous)) return current
  const text = stripMarker(normalize(current))
  const prev = normalize(previous)
  const ownSubject = contentWords(withoutAspects(text))
  const pointsBack = PRONOUN.test(normalize(current))

  // "Magkano yun?", "How much is its completion fee?": the new aspect, about the previous subject.
  if (ownSubject.length === 0 || pointsBack) {
    const previousSubject = contentWords(withoutAspects(prev)).join(" ")
    const asked = ownSubject.length === 0 && aspectsOf(text).length === 0 ? aspectsOf(prev).join(" ") : text
    return [asked, previousSubject].filter(Boolean).join(" ")
  }

  // "Paano naman sa Nursing?", "E sa lahat ng programs?": the previous aspect, about the new subject.
  const previousAspects = aspectsOf(prev)
  if (previousAspects.length) return `${previousAspects.join(" ")} ${text}`

  // No aspect to carry ("Anong programs ang meron sa CECT?" → "E sa CAS?"): the previous
  // question with the replaced entity (or, when broadening, every entity) removed.
  const broaden = BROADEN.test(text)
  const kept = GROUPS.reduce((t, group) => {
    const replaced = broaden || (text.match(group) ?? []).length > 0
    return replaced ? t.replace(group, " ") : t
  }, prev)
  return `${kept} ${text}`.replace(/\s+/g, " ").trim()
}

/**
 * `history`: the student's own earlier questions in this conversation, oldest first.
 * Each is resolved against the one before it, so a chain of follow-ups keeps its topic.
 */
export function resolveFollowUp(current: string, history: string[] = []) {
  const recent = history
    .map((q) => q.trim().slice(0, MAX_HISTORY_CHARS))
    .filter(Boolean)
    .slice(-HISTORY_LIMIT)
  let previous: string | null = null
  for (const question of recent) previous = previous ? resolveAgainst(question, previous) : question
  if (!previous) return { query: current, previous: null }
  const query = resolveAgainst(current, previous)
  // `previous`: the earlier question this one continues, itself resolved ("magkano tuition sa cect").
  return query === current ? { query, previous: null } : { query, previous }
}
