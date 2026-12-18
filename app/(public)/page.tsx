import type { Metadata } from "next"

import { PUBLIC_NAME } from "@/components/landing/brand"
import { PublicChatView } from "@/components/public/public-chat-view"

export const metadata: Metadata = {
  title: `${PUBLIC_NAME} — Ask about Wesleyan University–Philippines`,
  description:
    "Ask WUP Agent about admission, enrollment, tuition, scholarships, programs and campus offices at Wesleyan University–Philippines. No account needed.",
}

// The home page is the assistant itself: no landing page, no sign-in.
export default function HomePage() {
  return <PublicChatView />
}
