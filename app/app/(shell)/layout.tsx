import { cookies } from "next/headers"

import { StudentShell } from "@/components/student/student-shell"
import { requireProfile } from "@/lib/auth"
import { getBranding } from "@/lib/branding"
import { getRecentConversations } from "@/lib/chat"
import { SIDEBAR_COOKIE } from "@/lib/sidebar"

// The signed-in user area. The account footer shows only the name and email: WupAgent
// is for every university user and visitor, so no program, year level or student ID.
export default async function StudentShellLayout({ children }: { children: React.ReactNode }) {
  const profile = await requireProfile()
  const [{ assistantName }, recentConversations, cookieStore] = await Promise.all([getBranding(), getRecentConversations(), cookies()])

  return (
    <StudentShell
      assistantName={assistantName}
      recentConversations={recentConversations}
      initialCollapsed={cookieStore.get(SIDEBAR_COOKIE)?.value === "collapsed"}
      user={{ name: profile.full_name?.trim() || profile.email || "Account", detail: profile.email || "Account" }}
    >
      {children}
    </StudentShell>
  )
}
