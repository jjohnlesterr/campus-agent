import { ArrowUpRight, BookOpenText, Compass, FileText, Globe, Megaphone, ScrollText, ShieldCheck, Users } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { AboutGallery, type GallerySlide } from "@/components/about/about-gallery"
import { DeveloperIdCard } from "@/components/about/developer-id-card"
import { SocialLinks } from "@/components/about/social-links"
import { PUBLIC_NAME } from "@/components/landing/brand"
import { LandingFooter } from "@/components/landing/landing-footer"
import { LandingNav } from "@/components/landing/landing-nav"
import { getCurrentProfile, homePathFor } from "@/lib/auth"

export const metadata: Metadata = {
  title: `About — ${PUBLIC_NAME}`,
  description: "Why WupAgent exists, where its information comes from, and who built it.",
}

const GALLERY: GallerySlide[] = [
  {
    src: "/assets/wup-johnwesley.jpg",
    alt: "The John Wesley horseback statue on the Wesleyan University–Philippines campus",
    position: "50% 38%",
  },
  {
    src: "/assets/wup-building.png",
    alt: "A Wesleyan University–Philippines building behind a wide lawn, under the university banner",
    // Anchored to the top so the university banner stays in frame; the lawn absorbs the crop.
    position: "50% 0%",
  },
  {
    src: "/assets/wup-all.png",
    alt: "Wesleyan University–Philippines vision, mission and core values, with photos of university life",
    // A text-heavy graphic: shown whole rather than cropped.
    fit: "contain",
  },
]

const PRINCIPLES = [
  { icon: Compass, title: "Accessible", body: "Making university information easier to find and understand." },
  { icon: ShieldCheck, title: "Source-Based", body: "Providing answers grounded in available institutional information." },
  { icon: ScrollText, title: "Guided", body: "Helping users navigate university procedures and campus services." },
]

const SOURCES = [
  { icon: Globe, title: "Official University Website", body: "Public information about the university, its programs and its services." },
  { icon: BookOpenText, title: "University Documents and Student Handbook", body: "Academic rules, policies and the procedures students follow." },
  { icon: Megaphone, title: "Official Notices and Guidelines", body: "Memorandums, announcements and guidelines posted by the university." },
  { icon: Users, title: "University Personnel Consultations", body: "Clarifications gathered from university offices and staff." },
]

// Where the published information was gathered. Display only: this list is not part of the
// searchable knowledge base, and chat answers cite the specific information entry they used.
const INFORMATION_SOURCES: { name: string; href?: string }[] = [
  { name: "Wesleyan University–Philippines Student Handbook" },
  { name: "Wesleyan University–Philippines Official Website", href: "https://www.wesleyan.edu.ph/" },
  { name: "Wesleyan University–Philippines Official Facebook Page", href: "https://www.facebook.com/WesleyanOfficial" },
  { name: "WUP Automate Student Information System", href: "https://wup.schoolautomate.com/" },
  { name: "University Official Notices, Posted Guidelines, and Price Lists" },
  { name: "Interviews and consultations with authorized Wesleyan University–Philippines personnel" },
  { name: "Office of the University Registrar, Client Memorandum No. 1, s. 2026, dated July 7, 2026" },
  { name: "Consultations with university student assistants" },
]

// Edit the developer's details here; the ID card and the text beside it both read them.
const DEVELOPER = {
  name: "John Lester Tan",
  cardRole: "Developer",
  title: "BS Information Technology Student",
  program: "BS Information Technology",
  project: PUBLIC_NAME,
  year: "2026",
  // Image path in /public; remove it to show the placeholder instead.
  portraitSrc: "/assets/2x2.jpg" as string | undefined,
  projectTitle: "WupAgent: An AI-Powered Information and Process System Using Reliable Academic Information",
  bio: "The project explores how artificial intelligence can make university information easier to reach and trust. WupAgent answers questions using information gathered from official university sources, guides users through institutional processes step by step, and points them to the right office whenever official confirmation is needed.",
  socials: [
    { platform: "facebook", label: "Facebook", href: "https://www.facebook.com/johnlestertan" },
    { platform: "github", label: "GitHub", href: "https://github.com/jjohnlesterr" },
    { platform: "instagram", label: "Instagram", href: "https://www.instagram.com/jjohnlesterr" },
  ] as const,
}

const eyebrow = "text-xs font-semibold tracking-[0.16em] text-[var(--brand-green)] uppercase"
const sectionHeading = "text-3xl font-bold tracking-[-0.035em] sm:text-4xl lg:text-[2.75rem] lg:leading-[1.08]"

export default async function AboutPage() {
  const profile = await getCurrentProfile()

  return (
    <div className="landing-page flex flex-1 flex-col overflow-x-clip bg-[var(--canvas)]">
      <LandingNav account={profile ? { homeHref: homePathFor(profile.role) } : null} />

      <main className="flex-1">
        {/* Intro */}
        <section aria-labelledby="about-title" className="mx-auto max-w-7xl px-4 pt-14 pb-20 sm:px-6 sm:pt-20 lg:px-8 lg:pb-28">
          <div className="mx-auto max-w-3xl text-center">
            <p className={eyebrow}>About {PUBLIC_NAME}</p>
            <h1 id="about-title" className="mt-5 text-[2.6rem] leading-[1.03] font-bold tracking-[-0.045em] sm:text-6xl lg:text-7xl">
              <span className="block text-foreground">Connecting you</span>
              <span className="block text-[var(--brand-green)]">to Wesleyan.</span>
            </h1>
            <p className="mx-auto mt-6 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              Making university information more accessible, understandable, and easier to navigate through artificial
              intelligence.
            </p>
          </div>
          <AboutGallery slides={GALLERY} className="mt-12 sm:mt-16" />
        </section>

        {/* Our purpose */}
        <section aria-labelledby="purpose-title" className="border-t">
          <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
            <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-20">
              <div>
                <p className={eyebrow}>Our purpose</p>
                <h2 id="purpose-title" className={`mt-4 ${sectionHeading}`}>
                  University information,
                  <br className="hidden sm:block" /> made simpler.
                </h2>
              </div>
              <div className="flex flex-col gap-5 text-lg leading-relaxed text-muted-foreground lg:pt-9">
                <p>
                  {PUBLIC_NAME} is an AI-powered university information and process navigation system designed to help
                  visitors, prospective students, and enrolled students access information about Wesleyan
                  University–Philippines.
                </p>
                <p>
                  By bringing institutional information into a conversational platform, {PUBLIC_NAME} helps users understand
                  university procedures, explore academic programs, and identify the appropriate offices to approach.
                </p>
              </div>
            </div>

            <ul className="mt-16 grid gap-10 md:grid-cols-3 md:gap-10 lg:mt-20">
              {PRINCIPLES.map(({ icon: Icon, title, body }) => (
                <li key={title} className="border-t border-foreground/15 pt-6">
                  <Icon className="size-5 text-[var(--brand-green)]" aria-hidden="true" />
                  <h3 className="mt-6 text-xl font-semibold tracking-[-0.025em]">{title}</h3>
                  <p className="mt-2 max-w-xs leading-relaxed text-muted-foreground">{body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Our knowledge */}
        <section aria-labelledby="knowledge-title" className="border-t">
          <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
            <div className="max-w-2xl">
              <p className={eyebrow}>Our knowledge</p>
              <h2 id="knowledge-title" className={`mt-4 ${sectionHeading}`}>
                Built around institutional information.
              </h2>
              <p className="mt-5 text-lg leading-relaxed text-muted-foreground">
                {PUBLIC_NAME} uses institutional information gathered from university documents, official communication
                channels, posted guidelines, and consultations to provide relevant campus guidance.
              </p>
            </div>

            {/* Hairline grid: 1px gaps over a line-colored backdrop draw even dividers at every breakpoint. */}
            <ol className="mt-14 grid gap-px overflow-hidden rounded-2xl border border-foreground/10 bg-foreground/10 sm:grid-cols-2 lg:grid-cols-4">
              {SOURCES.map(({ icon: Icon, title, body }, i) => (
                <li key={title} className="bg-[var(--canvas)] px-6 pt-7 pb-8 sm:px-7 lg:pt-8 lg:pb-10">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-sm text-muted-foreground tabular-nums">{String(i + 1).padStart(2, "0")}</span>
                    <Icon className="size-5 text-[var(--brand-green)]" aria-hidden="true" />
                  </div>
                  <h3 className="mt-10 text-lg leading-snug font-semibold tracking-[-0.02em]">{title}</h3>
                  <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{body}</p>
                </li>
              ))}
            </ol>

            <div className="mt-8 grid gap-4 text-sm leading-relaxed text-muted-foreground md:grid-cols-2 md:gap-10">
              <p className="flex gap-3">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-[var(--brand-green)]" aria-hidden="true" />
                Restricted institutional information is intended only for authorized users.
              </p>
              <p className="flex gap-3">
                <FileText className="mt-0.5 size-4 shrink-0 text-[var(--brand-green)]" aria-hidden="true" />
                Sources are added and reviewed by university administrators, so answers reflect the information available
                when it was last updated.
              </p>
            </div>

            <div className="mt-14 border-t border-foreground/15 pt-8">
              <h3 id="information-sources-title" className="text-lg font-semibold tracking-[-0.02em]">Sources of information</h3>
              <ul aria-labelledby="information-sources-title" className="mt-4 grid gap-x-10 text-sm leading-normal md:grid-cols-2">
                {INFORMATION_SOURCES.map(({ name, href }) => (
                  <li key={name} className="flex gap-3 border-b border-foreground/10 py-2.5">
                    <span className="mt-[0.4rem] size-1.5 shrink-0 rounded-full bg-[var(--brand-green)]" aria-hidden="true" />
                    {href ? (
                      <a href={href} target="_blank" rel="noopener noreferrer" className="group inline-flex min-w-0 items-start gap-1 rounded-sm font-medium text-foreground underline-offset-4 outline-none hover:text-[var(--brand-green)] hover:underline focus-visible:ring-3 focus-visible:ring-ring/40">
                        <span>
                          {name}
                          <span className="sr-only"> (opens in a new tab)</span>
                        </span>
                        <ArrowUpRight className="mt-0.5 size-3.5 shrink-0 text-muted-foreground group-hover:text-[var(--brand-green)]" aria-hidden="true" />
                      </a>
                    ) : (
                      <span className="text-foreground">{name}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* Limitations */}
        <section aria-labelledby="limits-title" className="border-t">
          <div className="mx-auto grid max-w-7xl gap-6 px-4 py-20 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-20 lg:px-8 lg:py-24">
            <h2 id="limits-title" className={sectionHeading}>
              Designed to guide, not replace.
            </h2>
            <p className="text-lg leading-relaxed text-muted-foreground lg:pt-2">
              {PUBLIC_NAME} provides informational assistance and guidance. It does not replace university personnel,
              official decisions, or administrative transactions. Users should consult the appropriate university office
              when information requires further clarification or official confirmation.
            </p>
          </div>
        </section>

        {/* Meet the developer: the lanyard hangs from this section's top edge. */}
        <section aria-labelledby="developer-title" className="border-t">
          <div className="mx-auto grid max-w-7xl items-start gap-10 px-4 pb-20 sm:px-6 lg:grid-cols-2 lg:gap-16 lg:px-8 lg:pb-28">
            <DeveloperIdCard
              name={DEVELOPER.name}
              role={DEVELOPER.cardRole}
              program={DEVELOPER.program}
              project={DEVELOPER.project}
              year={DEVELOPER.year}
              portraitSrc={DEVELOPER.portraitSrc}
            />
            <div className="max-w-xl lg:pt-40">
              <p className={eyebrow}>Behind {PUBLIC_NAME}</p>
              <h2 id="developer-title" className={`mt-4 ${sectionHeading}`}>
                Meet the developer.
              </h2>
              <p className="mt-10 text-4xl leading-[1.05] font-bold tracking-[-0.04em] sm:text-5xl">{DEVELOPER.name}</p>
              <p className="mt-3 font-medium text-[var(--brand-green)]">{DEVELOPER.title}</p>
              <p className="mt-8 border-l-2 border-[var(--brand-green)] pl-4 text-lg leading-snug font-semibold tracking-[-0.015em] text-foreground">
                {DEVELOPER.projectTitle}
              </p>
              <p className="mt-5 text-lg leading-relaxed text-muted-foreground">{DEVELOPER.bio}</p>
              <SocialLinks links={DEVELOPER.socials} className="mt-8" />
            </div>
          </div>
        </section>

        {/* Closing call to action */}
        <section aria-labelledby="cta-title" className="border-t">
          <div className="mx-auto flex max-w-3xl flex-col items-center px-4 py-24 text-center sm:px-6 lg:py-32">
            <h2 id="cta-title" className="text-4xl leading-[1.05] font-bold tracking-[-0.04em] sm:text-5xl">
              Your next question starts here.
            </h2>
            <p className="mt-4 text-lg text-muted-foreground">Explore Wesleyan with {PUBLIC_NAME}.</p>
            <Link
              href="/#ask"
              className="mt-9 inline-flex h-12 items-center justify-center rounded-full bg-primary px-7 text-sm font-medium text-primary-foreground transition-[background-color,transform] duration-150 ease-out outline-none hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring/40 active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100"
            >
              Ask {PUBLIC_NAME}
            </Link>
          </div>
        </section>
      </main>

      <LandingFooter />
    </div>
  )
}
