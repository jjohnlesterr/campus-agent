import {
  BookOpenCheck,
  CalendarDays,
  FileSearch,
  GraduationCap,
  ListChecks,
  MapPin,
  MessageSquareText,
  Sparkles,
  UserCheck,
} from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { PUBLIC_NAME } from "@/components/landing/brand"
import { HeroWaves } from "@/components/landing/hero-waves"
import { LandingFooter } from "@/components/landing/landing-footer"
import { LandingNav } from "@/components/landing/landing-nav"
import { PublicAsk } from "@/components/landing/public-ask"
import { getCurrentProfile, homePathFor } from "@/lib/auth"
import { readGuestQuota, remainingQuestions } from "@/lib/guest-quota"

export const metadata: Metadata = {
  title: `${PUBLIC_NAME} — Your AI-powered university companion`,
  description: "Ask WupAgent about admission, programs, enrollment and campus offices at Wesleyan University–Philippines.",
}

const STEPS = [
  { icon: MessageSquareText, title: "Ask a question", body: "Submit a university-related inquiry using natural language." },
  { icon: FileSearch, title: "Find relevant information", body: `${PUBLIC_NAME} retrieves relevant information from available institutional sources.` },
  { icon: ListChecks, title: "Get guidance", body: "Receive an AI-generated answer with source references when available." },
]

// Each feature exists today: the public ask box and student chat (AI assistance, cited
// sources), Departments, the campus map, the published academic calendar, and
// email-confirmed sign-up.
const FEATURES = [
  {
    icon: Sparkles,
    title: "AI-Powered Assistance",
    body: "Ask in plain language and get structured answers: steps, requirements and the office responsible.",
  },
  {
    icon: BookOpenCheck,
    title: "Source-Based Information",
    body: "Answers draw on handbooks, memos and guides published by university staff. When no source exists, it says so.",
  },
  {
    icon: GraduationCap,
    title: "Departments and Academic Programs",
    body: "Explore the university's colleges and the programs each one offers.",
  },
  {
    icon: MapPin,
    title: "Campus Navigation",
    body: "Find offices and buildings on the official campus map.",
  },
  {
    icon: CalendarDays,
    title: "Academic Calendar",
    body: "Check enrollment periods, exams and university dates from the published calendar.",
  },
  {
    icon: UserCheck,
    title: "Verified Student Access",
    body: "Sign up with a confirmed email to save your conversations and ask beyond the guest limit.",
  },
]

export default async function LandingPage() {
  const [profile, quota] = await Promise.all([getCurrentProfile(), readGuestQuota()])
  // Signed-in users have no limit; guests see how many free questions are left.
  const remaining = profile ? null : remainingQuestions(quota)

  return (
    <div className="landing-page relative flex flex-1 flex-col bg-[var(--canvas)]">
      {/* The header sits over the hero so the hero waves run behind both. */}
      <div className="absolute inset-x-0 top-0 z-30">
        <LandingNav account={profile ? { homeHref: homePathFor(profile.role) } : null} />
      </div>

      <main className="flex-1">
        {/* Hero: with the header over it, fills the first screen (100dvh) so How it works starts
            below the fold. It grows past that when answers or a small screen need the room. */}
        <section
          aria-labelledby="hero-title"
          className="relative isolate flex min-h-dvh flex-col justify-center overflow-hidden bg-[linear-gradient(to_bottom,var(--canvas)_55%,var(--accent-soft))] pt-18 sm:pt-20"
        >
          <HeroWaves />
          <div className="mx-auto flex w-full max-w-3xl flex-col items-center px-4 py-10 text-center sm:px-6 sm:py-12">
            <p className="inline-flex items-center gap-2 rounded-full border border-primary/15 bg-white/70 px-3.5 py-1.5 text-xs font-medium text-primary sm:text-sm">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-[var(--brand-green)]" />
              Your AI-powered university companion
            </p>
            <h1
              id="hero-title"
              className="mt-6 text-[2.75rem] leading-[1.02] font-bold tracking-[-0.045em] sm:text-6xl lg:text-7xl"
            >
              <span className="block text-foreground">Got questions?</span>
              <span className="block text-[var(--brand-green)]">Ask {PUBLIC_NAME}.</span>
            </h1>
            <p className="mt-6 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              Your AI-powered campus companion, making university information easier to find, understand, and explore.
            </p>

            <div className="mt-10 w-full text-left">
              <PublicAsk initialRemaining={remaining} />
            </div>

            {profile ? (
              <p className="mt-5 text-sm text-muted-foreground">
                You&apos;re signed in.{" "}
                <Link href="/app" className="font-medium text-primary underline-offset-4 hover:underline">
                  Open {PUBLIC_NAME}
                </Link>{" "}
                to save your conversations.
              </p>
            ) : null}
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" aria-labelledby="how-title" className="scroll-mt-6 border-t">
          <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
            <div className="max-w-2xl">
              <p className="text-sm font-medium text-[var(--brand-green)]">How it works</p>
              <h2 id="how-title" className="mt-3 text-3xl font-bold tracking-[-0.035em] sm:text-4xl">
                From question to guidance in three steps.
              </h2>
            </div>
            <ol className="mt-14 grid gap-12 md:grid-cols-3 md:gap-10">
              {STEPS.map(({ icon: Icon, title, body }, i) => (
                <li key={title} className="border-t border-foreground/15 pt-6">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-sm text-muted-foreground tabular-nums">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <Icon className="size-5 text-[var(--brand-green)]" aria-hidden="true" />
                  </div>
                  <h3 className="mt-8 text-xl font-semibold tracking-[-0.025em]">{title}</h3>
                  <p className="mt-2 max-w-xs leading-relaxed text-muted-foreground">{body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Features */}
        <section aria-labelledby="features-title">
          <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] lg:gap-16">
              <div className="max-w-md">
                <p className="text-sm font-medium text-[var(--brand-green)]">Features</p>
                <h2 id="features-title" className="mt-3 text-3xl font-bold tracking-[-0.035em] sm:text-4xl">
                  Everything you need to find your way around the university.
                </h2>
              </div>
              <ul className="grid gap-x-10 sm:grid-cols-2">
                {FEATURES.map(({ icon: Icon, title, body }) => (
                  <li key={title} className="flex gap-4 border-t py-7">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent text-primary">
                      <Icon className="size-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="font-semibold tracking-[-0.015em]">{title}</h3>
                      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{body}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      </main>

      <LandingFooter />
    </div>
  )
}
