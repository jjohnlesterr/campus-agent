import { LandingFooter } from "@/components/landing/landing-footer"
import { LandingNav } from "@/components/landing/landing-nav"
import { getCurrentProfile, homePathFor } from "@/lib/auth"

/** Public page frame (no sign-in required): the WupAgent header and footer on the cream canvas. */
export async function PublicShell({ children }: { children: React.ReactNode }) {
  const profile = await getCurrentProfile()
  return (
    <div className="landing-page flex flex-1 flex-col bg-[var(--canvas)]">
      <LandingNav account={profile ? { homeHref: homePathFor(profile.role) } : null} />
      <main className="flex-1">{children}</main>
      <LandingFooter />
    </div>
  )
}
