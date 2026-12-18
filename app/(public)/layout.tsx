import { cookies } from "next/headers"

import { PublicAppShell } from "@/components/public/public-app-shell"
import { PublicChatProvider } from "@/components/public/public-chat-provider"
import { SIDEBAR_COOKIE } from "@/lib/sidebar"

// The public application: the assistant at "/" and the campus information pages share one
// sidebar and one set of temporary conversations, so moving between them keeps the chat.
// No account, no profile and no administrator link: staff open /admin directly.
export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies()
  return (
    <PublicChatProvider>
      <PublicAppShell initialCollapsed={cookieStore.get(SIDEBAR_COOKIE)?.value === "collapsed"}>{children}</PublicAppShell>
    </PublicChatProvider>
  )
}
