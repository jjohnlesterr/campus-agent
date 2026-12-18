import { CircleAlert, LoaderCircle } from "lucide-react"

import { LogoMark } from "@/components/shared/logo"

// Conversation pieces shared by the signed-in chat (ChatView) and the public home-page chat.

export function UserBubble({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <p className="max-w-[85%] rounded-2xl rounded-br-md bg-accent px-4 py-2.5 whitespace-pre-wrap text-accent-foreground">
        <span className="sr-only">You asked: </span>
        {text}
      </p>
    </div>
  )
}

/** The assistant's turn: its mark beside the answer. */
export function AssistantTurn({ assistantName, children }: { assistantName: string; children: React.ReactNode }) {
  return (
    <article className="flex gap-3" aria-label={`${assistantName} answer`}>
      <AssistantMark />
      <div className="min-w-0 flex-1 pt-0.5 leading-relaxed">{children}</div>
    </article>
  )
}

export function Thinking({ assistantName }: { assistantName: string }) {
  return (
    <div className="flex gap-3" role="status" aria-live="polite">
      <AssistantMark />
      <div className="pt-1.5">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 shrink-0 text-primary/70 motion-safe:animate-spin" aria-hidden="true" />
          {assistantName} is checking university sources…
        </p>
      </div>
    </div>
  )
}

export function AssistantMark() {
  return (
    <span className="mt-0.5 shrink-0" aria-hidden="true">
      <LogoMark size={24} />
    </span>
  )
}

export function ErrorNote({ message, className = "mt-4" }: { message: string; className?: string }) {
  return (
    <p role="alert" className={`${className} flex items-start gap-2 text-sm text-destructive`}>
      <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      {message}
    </p>
  )
}
