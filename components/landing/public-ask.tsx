"use client"

import { Award, CircleAlert, ClipboardList, GraduationCap, LoaderCircle } from "lucide-react"
import Link from "next/link"
import { useEffect, useRef, useState } from "react"

import { askPublic } from "@/app/actions"
import { AnswerView } from "@/components/assistant/answer-view"
import { QuestionComposer, type Suggestion } from "@/components/assistant/question-composer"
import type { StructuredAnswer } from "@/lib/ai/answer-types"

type Turn = { id: number; question: string; answer: StructuredAnswer | null; error: string | null }

// Questions incoming freshmen and visitors ask first. Defined here, not on the server
// page, because the icons are components and can't be passed to a client component.
const SUGGESTIONS: Suggestion[] = [
  { text: "How do I enroll at WU-P?", icon: ClipboardList },
  { text: "What programs are offered?", icon: GraduationCap },
  { text: "What scholarships are available?", icon: Award },
]

const ERROR = "WupAgent couldn't answer right now. Please try again."

function remainingLabel(n: number) {
  return `${n} ${n === 1 ? "question" : "questions"} remaining`
}

// Landing-page ask box for incoming freshmen and visitors. Signed-out guests get a few
// free answers (counted on the server, only on success), then a friendly sign-up gate.
// This in-page chat is temporary: nothing is saved until the visitor has an account.
export function PublicAsk({ suggestions = SUGGESTIONS, initialRemaining }: { suggestions?: Suggestion[]; initialRemaining: number | null }) {
  const [turns, setTurns] = useState<Turn[]>([])
  const [busy, setBusy] = useState(false)
  const [remaining, setRemaining] = useState(initialRemaining)
  const limitReached = remaining === 0
  const rootRef = useRef<HTMLDivElement>(null)

  // "Ask WupAgent" links elsewhere (e.g. the About page) lead to /#ask: focus the input.
  useEffect(() => {
    if (location.hash === "#ask") rootRef.current?.querySelector("textarea")?.focus()
  }, [])

  async function ask(question: string) {
    if (busy || limitReached) return false
    const id = Date.now()
    const update = (patch: Partial<Turn>) => setTurns((all) => all.map((t) => (t.id === id ? { ...t, ...patch } : t)))
    // Earlier answered questions on this page, oldest first, for follow-ups ("E sa Nursing?").
    const history = turns.filter((t) => t.answer).slice(0, 3).map((t) => t.question).reverse()
    setBusy(true)
    setTurns((all) => [{ id, question, answer: null, error: null }, ...all])
    try {
      const result = await askPublic(question, history)
      setRemaining(result.remaining)
      if (result.ok) {
        update({ answer: result.answer })
      } else if (result.limitReached) {
        // The gate explains it; drop the unanswered question.
        setTurns((all) => all.filter((t) => t.id !== id))
      } else {
        update({ error: result.error })
      }
    } catch {
      update({ error: ERROR })
    } finally {
      setBusy(false)
    }
    return true
  }

  return (
    <div ref={rootRef} id="ask" className="flex scroll-mt-28 flex-col gap-4">
      <div className="flex flex-col gap-2">
        <fieldset disabled={limitReached} className="min-w-0 [&_textarea:disabled]:cursor-not-allowed [&_textarea:disabled]:opacity-60">
          <QuestionComposer
            size="large"
            centerSuggestions="row"
            placeholder="Ask anything about WU-P..."
            suggestions={suggestions}
            onAsk={ask}
            busy={busy}
          />
        </fieldset>
        {limitReached ? (
          <SignupGate />
        ) : remaining !== null ? (
          <p className="px-1 text-xs text-muted-foreground" aria-live="polite">
            {remaining === 3 ? "You can ask up to 3 questions before creating an account." : remainingLabel(remaining)}
          </p>
        ) : null}
      </div>

      {turns.map((turn) => {
        const pending = !turn.answer && !turn.error
        return (
          <section
            key={turn.id}
            aria-label="Answer"
            aria-live="polite"
            aria-busy={pending}
            className="rounded-xl border bg-background p-5 text-left shadow-[0_1px_2px_oklch(0.3_0.03_155/0.05)]"
          >
            <p className="text-sm font-medium text-muted-foreground">
              <span className="sr-only">You asked: </span>
              {turn.question}
            </p>
            <div className="mt-3 border-t pt-4 leading-relaxed">
              {pending ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                  Checking reliable university sources…
                </p>
              ) : turn.error ? (
                <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
                  <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  {turn.error}
                </p>
              ) : turn.answer ? (
                <AnswerView answer={turn.answer} variant="public" />
              ) : null}
            </div>
          </section>
        )
      })}
    </div>
  )
}

function SignupGate() {
  return (
    <p role="status" className="px-1 text-sm leading-relaxed text-muted-foreground">
      You&apos;ve reached the 3-question limit.{" "}
      <Link href="/signup" className="font-medium text-primary underline underline-offset-4">
        Create an account
      </Link>{" "}
      or{" "}
      <Link href="/login" className="font-medium text-primary underline underline-offset-4">
        sign in
      </Link>{" "}
      to continue chatting.
    </p>
  )
}
