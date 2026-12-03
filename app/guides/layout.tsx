import { PublicShell } from "@/components/landing/public-shell"

// Public Guides: same header and footer as the landing page, no sign-in required.
export default function PublicGuidesLayout({ children }: { children: React.ReactNode }) {
  return <PublicShell>{children}</PublicShell>
}
