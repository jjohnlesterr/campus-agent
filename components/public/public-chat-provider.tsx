"use client"

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"

import { askPublic } from "@/app/actions"
import { PUBLIC_NAME } from "@/components/landing/brand"
import {
  type PublicConversation,
  STORAGE_KEY,
  cleanTitle,
  conversationTitle,
  followUpHistory,
  loadConversations,
  saveConversations,
} from "@/lib/public-chat-store"

// The public assistant's one anonymous conversation. The provider sits in the public layout,
// so the conversation (and an answer still on its way) survives moving between the chat,
// School Guides, Departments, the map, the calendar and About. It is saved to this browser's
// localStorage only, so refreshing, closing or reopening the browser restores it; nothing is
// stored on the server or tied to an account. Starting a new conversation replaces it.

export const PUBLIC_CHAT_ERROR = `${PUBLIC_NAME} couldn't answer right now. Please try again.`

type PublicChatState = {
  conversations: PublicConversation[]
  active: PublicConversation | null
  activeId: string | null
  /** The question waiting for an answer, if any. */
  pending: string | null
  error: string | null
  ask: (question: string) => Promise<boolean>
  /** Clears the saved conversation and opens an empty chat. Callers confirm first when one exists. */
  startNew: () => void
  open: (id: string) => void
  rename: (id: string, title: string) => boolean
  remove: (id: string) => void
}

const PublicChatContext = createContext<PublicChatState | null>(null)

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`

function browserStore() {
  try {
    return window.localStorage
  } catch {
    return null // storage blocked: the conversation still works, it just isn't kept
  }
}

export function PublicChatProvider({ children }: { children: React.ReactNode }) {
  const [conversations, setConversations] = useState<PublicConversation[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  // The conversation a pending question belongs to, even if the visitor opens another meanwhile.
  const pendingFor = useRef<string | null>(null)

  useEffect(() => {
    const restored = loadConversations(browserStore())
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage exists only in the browser, after hydration
    setConversations(restored)
    // Refreshing or reopening the browser reopens the saved conversation instead of an empty chat.
    setActiveId(restored[0]?.id ?? null)
    setLoaded(true)

    // Another tab of this browser changed the saved conversation: show the same one here.
    function sync(event: StorageEvent) {
      if (event.key !== STORAGE_KEY && event.key !== null) return
      if (pendingFor.current) return // this tab's answer is on its way and will be saved last
      const latest = loadConversations(browserStore())
      setConversations(latest)
      setActiveId(latest[0]?.id ?? null)
    }
    window.addEventListener("storage", sync)
    return () => window.removeEventListener("storage", sync)
  }, [])

  useEffect(() => {
    if (loaded) saveConversations(browserStore(), conversations)
  }, [conversations, loaded])

  const active = conversations.find((c) => c.id === activeId) ?? null
  const busy = pending !== null

  const ask = useCallback(
    async (question: string) => {
      if (busy) return false
      const conversation = active ?? { id: newId(), title: conversationTitle(question), updatedAt: 0, turns: [] }
      pendingFor.current = conversation.id
      setActiveId(conversation.id)
      setError(null)
      setPending(question)
      try {
        const result = await askPublic(question, followUpHistory(conversation.turns))
        if (!result.ok) {
          setError(result.error)
          return false // keep the question in the box to try again; nothing empty is saved
        }
        const turn = { id: newId(), question, answer: result.answer, error: null }
        setConversations((all) => {
          // Latest saved copy, so a rename made while waiting is kept. Only one conversation is kept.
          const current = all.find((c) => c.id === conversation.id) ?? conversation
          return [{ ...current, updatedAt: Date.now(), turns: [...current.turns, turn] }]
        })
        return true
      } catch {
        setError(PUBLIC_CHAT_ERROR)
        return false
      } finally {
        pendingFor.current = null
        setPending(null)
      }
    },
    [active, busy],
  )

  const startNew = useCallback(() => {
    if (busy) return
    setConversations([])
    setActiveId(null)
    setError(null)
  }, [busy])

  const open = useCallback(
    (id: string) => {
      if (busy) return
      setActiveId(id)
      setError(null)
    },
    [busy],
  )

  const rename = useCallback((id: string, title: string) => {
    const clean = cleanTitle(title)
    if (!clean) return false
    setConversations((all) => all.map((c) => (c.id === id ? { ...c, title: clean } : c)))
    return true
  }, [])

  const remove = useCallback(
    (id: string) => {
      if (pendingFor.current === id) return // its answer is still on the way
      setConversations((all) => all.filter((c) => c.id !== id))
      if (activeId === id) {
        setActiveId(null)
        setError(null)
      }
    },
    [activeId],
  )

  const value = useMemo<PublicChatState>(
    () => ({ conversations, active, activeId, pending, error, ask, startNew, open, rename, remove }),
    [conversations, active, activeId, pending, error, ask, startNew, open, rename, remove],
  )

  return <PublicChatContext.Provider value={value}>{children}</PublicChatContext.Provider>
}

export function usePublicChat() {
  const value = useContext(PublicChatContext)
  if (!value) throw new Error("usePublicChat must be used inside PublicChatProvider")
  return value
}
