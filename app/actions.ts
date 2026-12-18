"use server"

import { headers } from "next/headers"
import { z } from "zod"

import type { StructuredAnswer } from "@/lib/ai/answer-types"
import { answerQuestion } from "@/lib/ai/campus-agent"
import { HISTORY_LIMIT } from "@/lib/ai/follow-up"
import { createRateLimiter } from "@/lib/rate-limit"

// The public assistant on the home page: anyone can ask, with no account and no question
// limit. Answers come only from Published, public information — the pipeline reads with an
// anonymous database client, so RLS hides restricted and unpublished content even when the
// visitor happens to be signed in. Nothing is stored on the server: the visitor's temporary
// conversation lives only in their own browser tab.

export type PublicAskResult = { ok: true; answer: StructuredAnswer } | { ok: false; error: string }

const questionSchema = z.string().trim().min(2, "Type a question first.").max(500, "Keep your question under 500 characters.")
// The visitor's own earlier questions in this conversation, for follow-ups ("E sa Nursing?").
// Only questions — never answers — and every request searches public sources afresh, so
// history cannot carry restricted content. Anything malformed is ignored.
const historySchema = z.array(z.string().trim().max(500)).max(HISTORY_LIMIT).catch([])

const UNAVAILABLE = "WUP Agent couldn't answer right now. Please try again."
const limiter = createRateLimiter()

async function visitorKey() {
  const h = await headers()
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown"
}

export async function askPublic(question: string, history: string[] = []): Promise<PublicAskResult> {
  const parsed = questionSchema.safeParse(question)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Type a question first." }

  if (limiter.hit(await visitorKey())) {
    return { ok: false, error: "You're asking quickly. Please wait a moment and try again." }
  }

  try {
    const result = await answerQuestion(parsed.data, { audience: "public", history: historySchema.parse(history) })
    const answer: StructuredAnswer = {
      status: result.status,
      summary: result.summary,
      steps: result.steps,
      requirements: result.requirements,
      details: result.details,
      gaps: result.gaps,
      sources: result.sources,
      // Map and follow-up links point at signed-in pages; the answer view maps them to the
      // public pages (Campus Map, Departments, Academic Calendar) or leaves them out.
      ...(result.location ? { location: result.location } : {}),
      ...(result.link ? { link: result.link } : {}),
    }
    return { ok: true, answer }
  } catch {
    return { ok: false, error: UNAVAILABLE }
  }
}
