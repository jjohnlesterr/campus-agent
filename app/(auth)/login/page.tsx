import { redirect } from "next/navigation"

import { LoginForm } from "@/components/auth/login-form"
import { getCurrentProfile, nextPathFor } from "@/lib/auth"
import { getBranding } from "@/lib/branding"

// Served at /admin/login (rewritten here by lib/supabase/proxy.ts; /login itself redirects
// there). Administrators only: a signed-in admin goes straight on, any other account is
// turned away by the login action and by requireAdmin (?error=forbidden).
export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const [profile, { assistantName }] = await Promise.all([getCurrentProfile(), getBranding()])
  if (profile?.role === "admin") redirect(nextPathFor(profile))

  const { error } = await searchParams

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Administrator sign in</h1>
      <p className="mt-1.5 mb-7 text-sm text-muted-foreground">
        For university staff who manage {assistantName}. Visitors don&apos;t need an account: ask your question on the home page.
      </p>
      {(error === "confirm" || error === "forbidden") && (
        <p role="alert" className="mb-4 rounded-md border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error === "confirm"
            ? "That link is invalid or has expired. Try logging in again."
            : "This account doesn't have administrator access. Sign in with an administrator account."}
        </p>
      )}
      <LoginForm />
    </>
  )
}
