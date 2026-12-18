"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { type StructuredAnswer, answerToMarkdown } from "@/lib/ai/answer-types"
import { answerQuestion } from "@/lib/ai/campus-agent"
import type { AskResult } from "@/lib/ai/chat-types"
import { HISTORY_LIMIT } from "@/lib/ai/follow-up"
import { detectLanguage } from "@/lib/ai/language"
import { isStudentTopic, restrictedTopicGuidance } from "@/lib/ai/restricted-guidance"
import { requireProfile } from "@/lib/auth"
import { toChatMessage } from "@/lib/chat"
import { createClient } from "@/lib/supabase/server"
import { getMyVerification } from "@/lib/verification"
import { isMissingSchema } from "@/lib/verification-format"

const askSchema = z.object({
  conversationId: z.uuid().nullable(),
  question: z.string().trim().min(2, "Type a question first.").max(1000, "Keep your question under 1,000 characters."),
})

/** Conversation title from the first question, e.g. "How do I fix an INC?" */
function titleFrom(question: string) {
  const oneLine = question.replace(/\s+/g, " ").trim()
  if (oneLine.length <= 60) return oneLine
  return `${oneLine.slice(0, 57).replace(/\s+\S*$/, "")}…`
}

/**
 * Saves the student's question, answers it from the handbook, and saves the
 * answer. Creates the conversation on the first question.
 */
export async function askCampusAgent(conversationId: string | null, question: string): Promise<AskResult> {
  const profile = await requireProfile()
  const parsed = askSchema.safeParse({ conversationId, question })
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid question." }
  const q = parsed.data.question

  const supabase = await createClient()
  let id = parsed.data.conversationId
  if (id) {
    // RLS: only the owner's conversation is visible. A conversation that isn't — e.g. a chat
    // left open in another tab after signing in as a different account, or a deleted one —
    // is never touched: the question starts a new conversation for the signed-in user instead.
    const { data } = await supabase.from("conversations").select("id").eq("id", id).maybeSingle()
    if (!data) id = null
  }
  const isNew = !id
  // Context for follow-ups: this conversation's most recent earlier QUESTIONS only (RLS: the
  // owner's own). Earlier answers are never reused — the answer below searches fresh under the
  // student's current access, so revoked access cannot leak through history.
  let history: string[] = []
  if (id) {
    const { data: earlier } = await supabase
      .from("messages")
      .select("content")
      .eq("conversation_id", id)
      .eq("role", "user")
      .order("created_at", { ascending: false })
      .limit(HISTORY_LIMIT)
    history = (earlier ?? []).map((m) => m.content).reverse()
  }
  if (!id) {
    const { data, error } = await supabase
      .from("conversations")
      .insert({ user_id: profile.id, title: titleFrom(q) })
      .select("id")
      .single()
    if (error || !data) return { ok: false, error: "Your conversation could not be started. Please try again." }
    id = data.id
  }

  const { data: userRow, error: userError } = await supabase
    .from("messages")
    .insert({ conversation_id: id, role: "user", content: q })
    .select("id, role, content, response_metadata, created_at")
    .single()
  if (userError || !userRow) return { ok: false, error: "Your question could not be saved. Please try again." }

  const result = await answerQuestion(q, { history })
  const answer: StructuredAnswer = {
    status: result.status,
    summary: result.summary,
    steps: result.steps,
    requirements: result.requirements,
    details: result.details,
    gaps: result.gaps,
    sources: result.sources,
    ...(result.location && { location: result.location }),
    ...(result.link && { link: result.link }),
  }
  // Enrolled-student topics are hidden from unverified accounts by RLS. With no answer from
  // what they can see, they get a fixed fallback pointing to the university office — the same
  // reply whether or not restricted information exists, and no sign-up/verification prompt.
  // Verification is read fresh on every question.
  if (result.status === "not_found" && !result.handledLocally && !result.location && profile.role !== "admin" && isStudentTopic(result.query ?? q)) {
    if ((await getMyVerification(supabase, profile.id)).state !== "verified") {
      answer.summary = restrictedTopicGuidance(detectLanguage(q)).summary
      delete answer.link
    }
  }
  const content = answer.summary === result.summary ? result.text : answerToMarkdown(answer)

  const { data: assistantRow, error: assistantError } = await supabase
    .from("messages")
    .insert({ conversation_id: id, role: "assistant", content, response_metadata: answer })
    .select("id, role, content, response_metadata, created_at")
    .single()
  if (assistantError || !assistantRow) return { ok: false, error: "The answer could not be saved. Please try again." }

  revalidatePath("/app", "layout") // refresh Recent conversations
  return {
    ok: true,
    conversationId: id,
    isNew,
    user: toChatMessage(userRow),
    assistant: toChatMessage(assistantRow),
  }
}

/**
 * Permanently deletes one of the signed-in student's conversations. Its messages
 * go with it (ON DELETE CASCADE). Ownership is enforced by the user_id filter and
 * by RLS, so another user's conversation is never touched.
 */
export async function deleteConversation(conversationId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const profile = await requireProfile()
  if (!z.uuid().safeParse(conversationId).success) return { ok: false, error: "This conversation could not be deleted." }

  const supabase = await createClient()
  const { error } = await supabase
    .from("conversations")
    .delete()
    .eq("id", conversationId)
    .eq("user_id", profile.id)
  if (error) {
    console.error("deleteConversation failed", error.code, error.message)
    return { ok: false, error: "This conversation could not be deleted. Please try again." }
  }

  revalidatePath("/app", "layout") // refresh Recent conversations
  return { ok: true }
}

const titleSchema = z.string().trim().min(1, "Enter a title.").max(80, "Keep the title under 80 characters.")

/**
 * Renames one of the signed-in user's conversations. Ownership is enforced by the user_id
 * filter and by RLS. Renaming does not move it up Recent conversations (see the
 * conversations updated_at trigger).
 */
export async function renameConversation(
  conversationId: string,
  title: string,
): Promise<{ ok: true; title: string } | { ok: false; error: string }> {
  const profile = await requireProfile()
  if (!z.uuid().safeParse(conversationId).success) return { ok: false, error: "This conversation could not be renamed." }
  const parsed = titleSchema.safeParse(title.replace(/\s+/g, " "))
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Enter a title." }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from("conversations")
    .update({ title: parsed.data })
    .eq("id", conversationId)
    .eq("user_id", profile.id)
    .select("id")
    .maybeSingle()
  if (error || !data) {
    if (error) console.error("renameConversation failed", error.code, error.message)
    return { ok: false, error: "This conversation could not be renamed. Please try again." }
  }

  revalidatePath("/app", "layout") // refresh Recent conversations and the open chat's title
  return { ok: true, title: parsed.data }
}

/**
 * Pins or unpins one of the signed-in user's conversations (pinned ones are listed first).
 * Ownership is enforced by the user_id filter and by RLS.
 */
export async function setConversationPinned(
  conversationId: string,
  pinned: boolean,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const profile = await requireProfile()
  if (!z.uuid().safeParse(conversationId).success || typeof pinned !== "boolean") return { ok: false, error: "This conversation could not be updated." }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from("conversations")
    .update({ pinned_at: pinned ? new Date().toISOString() : null })
    .eq("id", conversationId)
    .eq("user_id", profile.id)
    .select("id")
    .maybeSingle()
  if (error || !data) {
    if (isMissingSchema(error)) {
      // conversations.pinned_at comes from migration 20261204120000_student_verification_and_access.
      console.error("setConversationPinned: conversations.pinned_at is missing; apply the pending database migrations", error?.code)
      return { ok: false, error: "Pinning isn't available yet." }
    }
    if (error) console.error("setConversationPinned failed", error.code, error.message)
    return { ok: false, error: "This conversation could not be updated. Please try again." }
  }

  revalidatePath("/app", "layout") // refresh Recent conversations
  return { ok: true }
}
