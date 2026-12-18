import { redirect } from "next/navigation"

// Public registration is closed: visitors use WUP Agent without an account (thesis panel
// revision, Dec 2026). The sign-up form (components/auth/signup-form.tsx) and its action stay
// in the codebase, and existing accounts are untouched; this route now leads to the assistant.
export default function SignupPage() {
  redirect("/")
}
