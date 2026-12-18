// Anonymous conversation history for the public assistant: one conversation per browser,
// kept in the visitor's own localStorage, so it survives a refresh and reopening the
// browser. Nothing is sent to or stored on the server, and no account, credential or
// administrator data is written: only the title, the questions and the answers (with their
// sources). Pure module (the storage is passed in) so it can be tested.

import type { StructuredAnswer } from "@/lib/ai/answer-types"
import { HISTORY_LIMIT } from "@/lib/ai/follow-up"

export const STORAGE_KEY = "wup-agent:public-conversation:v1"
/** One saved conversation per browser: starting a new one replaces it. */
export const MAX_CONVERSATIONS = 1
export const MAX_TURNS = 30

export type PublicTurn = { id: string; question: string; answer: StructuredAnswer | null; error: string | null }
export type PublicConversation = { id: string; title: string; updatedAt: number; turns: PublicTurn[] }

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)
const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string")

function isAnswer(v: unknown): v is StructuredAnswer {
  return (
    isRecord(v) &&
    ["answered", "partial", "not_found", "error"].includes(v.status as string) &&
    typeof v.summary === "string" &&
    isStringArray(v.steps) &&
    isStringArray(v.requirements) &&
    typeof v.details === "string" &&
    typeof v.gaps === "string" &&
    Array.isArray(v.sources)
  )
}

function parseTurn(v: unknown): PublicTurn | null {
  if (!isRecord(v) || typeof v.id !== "string" || typeof v.question !== "string") return null
  const answer = isAnswer(v.answer) ? v.answer : null
  const error = typeof v.error === "string" ? v.error : null
  // A turn that never finished (the page was closed mid-answer) is dropped.
  if (!answer && !error) return null
  return { id: v.id, question: v.question.slice(0, 500), answer, error }
}

function parseConversation(v: unknown): PublicConversation | null {
  if (!isRecord(v) || typeof v.id !== "string" || typeof v.title !== "string" || !Array.isArray(v.turns)) return null
  const turns = v.turns.map(parseTurn).filter((t): t is PublicTurn => t !== null).slice(-MAX_TURNS)
  if (!turns.length) return null
  return { id: v.id, title: v.title.slice(0, 80), updatedAt: typeof v.updatedAt === "number" ? v.updatedAt : 0, turns }
}

/** Saved conversations, newest first. Missing, corrupted or foreign data gives an empty list. */
export function loadConversations(storage: StorageLike | null | undefined): PublicConversation[] {
  try {
    const raw = storage?.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .map(parseConversation)
      .filter((c): c is PublicConversation => c !== null)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_CONVERSATIONS)
  } catch {
    return []
  }
}

/** Saves finished turns only, newest conversations first, within the limits. Never throws (storage may be full or blocked). */
export function saveConversations(storage: StorageLike | null | undefined, conversations: PublicConversation[]) {
  try {
    const kept = conversations
      .map((c) => ({ ...c, turns: c.turns.filter((t) => t.answer || t.error).slice(-MAX_TURNS) }))
      .filter((c) => c.turns.length)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_CONVERSATIONS)
    if (kept.length) storage?.setItem(STORAGE_KEY, JSON.stringify(kept))
    else storage?.removeItem(STORAGE_KEY)
  } catch {
    // Private browsing or a full quota: the conversation still works, it just isn't kept.
  }
}

/** Short title from the first question, e.g. "How do I enroll at WU-P?" */
export function conversationTitle(question: string) {
  const oneLine = question.replace(/\s+/g, " ").trim()
  if (oneLine.length <= 60) return oneLine
  return `${oneLine.slice(0, 57).replace(/\s+\S*$/, "")}…`
}

/**
 * Context for a follow-up: the conversation's most recent answered QUESTIONS, oldest first.
 * Never answers, so an earlier reply is never treated as a source.
 */
export function followUpHistory(turns: PublicTurn[]) {
  return turns.filter((t) => t.answer).slice(-HISTORY_LIMIT).map((t) => t.question)
}

/** A visitor's new title for a conversation: one line, at most 80 characters. Null when blank. */
export function cleanTitle(title: string) {
  const oneLine = title.replace(/\s+/g, " ").trim().slice(0, 80).trim()
  return oneLine || null
}

/** Shown wherever the saved conversation is offered, so visitors know where it lives. */
export const SAVED_LOCALLY_NOTE = "Your conversation is saved locally on this browser. No account is required."
