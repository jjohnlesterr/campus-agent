"use client"

import { Award, ClipboardList, ListChecks, type LucideIcon, Wallet } from "lucide-react"
import { useEffect, useRef } from "react"

import { AnswerView } from "@/components/assistant/answer-view"
import { AssistantTurn, ErrorNote, Thinking, UserBubble } from "@/components/assistant/chat-turns"
import { QuestionComposer } from "@/components/assistant/question-composer"
import { AnswerActions } from "@/components/assistant/voice-controls"
import { PUBLIC_NAME } from "@/components/landing/brand"
import { PUBLIC_CHAT_ERROR, usePublicChat } from "@/components/public/public-chat-provider"
import { LogoMark } from "@/components/shared/logo"
import { SAVED_LOCALLY_NOTE, conversationTitle } from "@/lib/public-chat-store"
import { stopReadAloud } from "@/lib/speech/read-aloud"
import { answerToSpeech } from "@/lib/speech/speech-text"

// The four things visitors, applicants and parents ask about first. Each card sends a full question.
export const PUBLIC_SUGGESTIONS: { title: string; question: string; icon: LucideIcon }[] = [
  { title: "Admission requirements", question: "What are the admission requirements?", icon: ClipboardList },
  { title: "Enrollment process", question: "How do I enroll at WU-P?", icon: ListChecks },
  { title: "Tuition fees", question: "How much is the tuition fee at WU-P?", icon: Wallet },
  { title: "Available scholarships", question: "What scholarships are available?", icon: Award },
]

const PLACEHOLDER = "Ask anything about WU-P..."

/**
 * The public assistant at "/": the same layout as the signed-in chat, without an account.
 * Anyone can ask (the server rate-limits abuse); follow-ups send the conversation's earlier
 * questions as context. State lives in PublicChatProvider, shared with the sidebar.
 */
export function PublicChatView() {
  const { active, pending, error, ask } = usePublicChat()
  const endRef = useRef<HTMLDivElement>(null)
  const busy = pending !== null
  const turns = active?.turns ?? []

  useEffect(() => {
    if (!turns.length && !pending) return
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    endRef.current?.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "end" })
  }, [turns.length, pending, active?.id])

  // Changing or leaving the conversation (another page, a new conversation) stops read-aloud.
  useEffect(() => () => stopReadAloud(), [active?.id])

  if (!active && !pending) {
    return (
      <div className="flex flex-1 flex-col">
        <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-4 py-10 sm:px-6 sm:py-16">
          <LogoMark size={52} />
          <h1 className="mt-5 text-center text-[1.75rem] leading-tight font-semibold tracking-[-0.025em] sm:text-[2rem]">
            How can I help you?
          </h1>
          <p className="mt-2 text-center text-base text-muted-foreground">Your university questions, answered.</p>

          <div className="mt-8 w-full">
            <QuestionComposer size="large" autoFocus voice placeholder={PLACEHOLDER} onAsk={ask} busy={busy} />
            {error && <ErrorNote message={error} />}
          </div>

          <ul aria-label="Suggested questions" className="mt-4 grid w-full grid-cols-1 gap-2.5 min-[480px]:grid-cols-2">
            {PUBLIC_SUGGESTIONS.map(({ title, question, icon: Icon }) => (
              <li key={title} className="flex">
                <button
                  type="button"
                  onClick={() => void ask(question)}
                  disabled={busy}
                  className="group flex w-full items-center gap-3 rounded-xl border bg-background px-3.5 py-3 text-left transition-[border-color,background-color] duration-150 outline-none focus-visible:ring-3 focus-visible:ring-ring/40 enabled:cursor-pointer enabled:hover:border-[var(--brand-green)]/35 enabled:hover:bg-[var(--public-sidebar)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent text-[var(--brand-green)]">
                    <Icon className="size-[18px]" aria-hidden="true" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="text-sm font-medium text-foreground">{title}</span>
                    <span className="truncate text-[0.8125rem] text-muted-foreground">{question}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>

          <p className="mt-6 text-center text-xs text-muted-foreground">{SAVED_LOCALLY_NOTE}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-1 flex-col">
      <div className="mx-auto w-full max-w-3xl flex-1 px-4 pt-8 pb-10 sm:px-6 sm:pt-10">
        <h1 className="sr-only">{active?.title ?? conversationTitle(pending ?? "")}</h1>
        <ol className="flex flex-col gap-10" aria-label="Conversation">
          {turns.map((turn) => (
            <li key={turn.id} className="flex flex-col gap-6">
              <UserBubble text={turn.question} />
              <AssistantTurn assistantName={PUBLIC_NAME}>
                {turn.answer ? (
                  <>
                    <AnswerView answer={turn.answer} variant="public" />
                    {turn.answer.status !== "error" && <AnswerActions id={turn.id} getText={answerToSpeech.bind(null, turn.answer)} />}
                  </>
                ) : (
                  <ErrorNote message={turn.error ?? PUBLIC_CHAT_ERROR} className="" />
                )}
              </AssistantTurn>
            </li>
          ))}
          {pending && (
            <li className="flex flex-col gap-6">
              <UserBubble text={pending} />
              <Thinking assistantName={PUBLIC_NAME} />
            </li>
          )}
        </ol>
        {error && <ErrorNote message={error} />}
      </div>

      {/* In the page flow after the messages, so it never covers them; sticky keeps it in reach. */}
      <div className="sticky bottom-0 bg-background pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto max-w-3xl px-4 sm:px-6">
          <QuestionComposer voice placeholder={PLACEHOLDER} onAsk={ask} busy={busy} />
          <p className="mt-2 text-center text-xs text-muted-foreground">
            Answers come from published university information. Confirm important details with the responsible office.
          </p>
        </div>
      </div>
      {/* After the sticky composer, so scrolling here never leaves the newest answer behind it. */}
      <div ref={endRef} />
    </div>
  )
}
