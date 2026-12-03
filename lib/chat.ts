import "server-only"

import type { LocationInfo, StructuredAnswer } from "@/lib/ai/answer-types"
import type { ChatMessage, RecentConversation } from "@/lib/ai/chat-types"
import type { Json } from "@/lib/supabase/database.types"
import { createClient } from "@/lib/supabase/server"
import { isMissingSchema } from "@/lib/verification-format"

function toLocation(value: unknown): LocationInfo | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  const v = value as Record<string, unknown>
  return {
    buildingNumbers: Array.isArray(v.buildingNumbers) ? v.buildingNumbers.filter((n): n is number => typeof n === "number") : [],
    mapAvailable: v.mapAvailable === true,
  }
}

function toLink(value: unknown): StructuredAnswer["link"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  const v = value as Record<string, unknown>
  // Only in-app links are rendered.
  return typeof v.label === "string" && typeof v.href === "string" && v.href.startsWith("/app/") ? { label: v.label, href: v.href } : undefined
}

function toAnswer(meta: Json | null): StructuredAnswer | null {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return null
  const m = meta as Record<string, unknown>
  if (typeof m.summary !== "string" || typeof m.status !== "string") return null
  return {
    status: m.status as StructuredAnswer["status"],
    summary: m.summary,
    steps: Array.isArray(m.steps) ? (m.steps as string[]) : [],
    requirements: Array.isArray(m.requirements) ? (m.requirements as string[]) : [],
    details: typeof m.details === "string" ? m.details : "",
    gaps: typeof m.gaps === "string" ? m.gaps : "",
    sources: Array.isArray(m.sources) ? (m.sources as StructuredAnswer["sources"]) : [],
    location: toLocation(m.location),
    link: toLink(m.link),
  }
}

export function toChatMessage(row: {
  id: string
  role: "user" | "assistant"
  content: string
  response_metadata: Json | null
  created_at: string
}): ChatMessage {
  return {
    id: row.id,
    role: row.role,
    content: row.content,
    answer: row.role === "assistant" ? toAnswer(row.response_metadata) : null,
    createdAt: row.created_at,
  }
}

/** A conversation and its messages, or null if it isn't the caller's (RLS). */
export async function getConversation(id: string) {
  const supabase = await createClient()
  const [{ data: conversation }, { data: messages }] = await Promise.all([
    supabase.from("conversations").select("id, title").eq("id", id).maybeSingle(),
    supabase
      .from("messages")
      .select("id, role, content, response_metadata, created_at")
      .eq("conversation_id", id)
      .order("created_at"),
  ])
  if (!conversation) return null
  return { conversation, messages: (messages ?? []).map(toChatMessage) }
}

/**
 * The signed-in user's conversations for the sidebar (RLS: only their own): pinned ones
 * first (most recently pinned on top), then the most recently active.
 */
export async function getRecentConversations(limit = 30): Promise<RecentConversation[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("conversations")
    .select("id, title, pinned_at")
    .order("pinned_at", { ascending: false, nullsFirst: false })
    .order("updated_at", { ascending: false })
    .limit(limit)
  if (!error) return (data ?? []).map((c) => ({ id: c.id, title: c.title, pinned: c.pinned_at !== null }))
  if (!isMissingSchema(error)) return []
  // Before the pinned_at migration is applied: the previous list, nothing pinned.
  const { data: legacy } = await supabase.from("conversations").select("id, title").order("updated_at", { ascending: false }).limit(limit)
  return (legacy ?? []).map((c) => ({ ...c, pinned: false }))
}
