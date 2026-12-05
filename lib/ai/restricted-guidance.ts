// Guidance for guests and unverified users who ask about enrolled-student topics (grades,
// INC, dress code, student organizations…). Pure module: no database or AI.
//
// Decided only from the question's topic and the user's own verification state — never from
// what restricted records exist. Restricted sources are never read for these users (RLS
// hides them from their own session), so the same reply is given whether or not such
// information exists, and no title, metadata or existence is revealed.

import type { ReplyLanguage } from "@/lib/ai/language"
import { normalize } from "@/lib/campus/location-match"

// Topics covered by information for verified enrolled students.
const STUDENT_TOPICS =
  /\b(?:attendance|absen\w*|absences?|tardi\w*|liban|late (?:for|sa) class|adding|add (?:a )?subjects?|drop\w*|changing subjects?|cross ?enrol\w*|exam\w* permits?|permits?|clearance|grades?|grading|marka|gwa|gpa|honou?rs?|dean list|deans list|latin|laude|inc|incomplete|completion|uniforms?|uniporme|dress code|attire|student id|id validation|identification|student accounts?|automate|portal|conduct|disciplin\w*|violations?|offen[cs]es?|sanctions?|suspen\w*|organi[sz]ations?|orgs?|clubs?|tuition balance|outstanding balance|promissory|withdraw\w*|refund\w*|clinic|medical|dental|library|facilit\w*|student services?)\b/

/** True when the question is about information meant for verified enrolled students. */
export function isStudentTopic(question: string) {
  return STUDENT_TOPICS.test(normalize(question))
}

export type VerificationGuidance = { summary: string; link: { label: string; href: string } }

/**
 * The reply for an unverified user. `signedIn`: false for guests (sign up first),
 * true for signed-in users who are not verified (request verification in Profile).
 */
export function verificationGuidance(language: ReplyLanguage, signedIn: boolean): VerificationGuidance {
  if (language === "fil") {
    return signedIn
      ? {
          summary: "Ang ilang academic policy at proseso para sa mga estudyante ay para lamang sa mga verified na enrolled student. Maaari kang humiling ng student verification sa iyong Profile.",
          link: { label: "Pumunta sa Profile", href: "/app/profile" },
        }
      : {
          summary: "Ang ilang academic policy at proseso para sa mga estudyante ay para lamang sa mga verified na enrolled student. Gumawa ng account, saka humiling ng student verification sa iyong Profile.",
          link: { label: "Mag-sign up", href: "/signup" },
        }
  }
  return signedIn
    ? {
        summary: "Some academic policies and student-specific procedures are available only to verified enrolled students. You may request student verification through your Profile.",
        link: { label: "Go to Profile", href: "/app/profile" },
      }
    : {
        summary: "Some academic policies and student-specific procedures are available only to verified enrolled students. Create an account, then request student verification through your Profile.",
        link: { label: "Sign up", href: "/signup" },
      }
}
