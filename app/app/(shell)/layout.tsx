import { cookies } from "next/headers"

import { StudentShell } from "@/components/student/student-shell"
import { requireProfile } from "@/lib/auth"
import { signAvatar } from "@/lib/avatars"
import { getBranding } from "@/lib/branding"
import { getRecentConversations } from "@/lib/chat"
import { SIDEBAR_COOKIE } from "@/lib/sidebar"
import { createClient } from "@/lib/supabase/server"

// The signed-in user area. The account footer shows only the name and email: WUP Agent
// is for every university user and visitor, so no program, year level or student ID.
export default async function StudentShellLayout({ children }: { children: React.ReactNode }) {
  const profile = await requireProfile()
  const [{ assistantName }, recentConversations, cookieStore, avatarUrl] = await Promise.all([
    getBranding(),
    getRecentConversations(),
    cookies(),
    createClient().then((db) => signAvatar(db, profile.avatar_url)),
  ])

  return (
    <StudentShell
      assistantName={assistantName}
      recentConversations={recentConversations}
      initialCollapsed={cookieStore.get(SIDEBAR_COOKIE)?.value === "collapsed"}
      user={{ name: profile.full_name?.trim() || profile.email || "Account", detail: profile.email || "Account", avatarUrl }}
    >
      {children}
    </StudentShell>
  )
}
