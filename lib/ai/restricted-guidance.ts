// Fallback for users without access who ask about enrolled-student topics (grades,
// INC, dress code, student organizations…). Pure module: no database or AI.
//
// Decided only from the question's topic and the user's own access — never from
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

export type RestrictedTopicGuidance = { summary: string }

/**
 * The fixed reply when an enrolled-student topic has no answer the user may see. WUP Agent
 * needs no account, so it never suggests signing up, signing in, verifying or a profile page:
 * it points to the university office instead (the same office as the general fallback).
 */
export function restrictedTopicGuidance(language: ReplyLanguage): RestrictedTopicGuidance {
  return language === "fil"
    ? {
        summary:
          "Hindi available sa WUP Agent ang impormasyong ito. Para sa mga academic policy at proseso para sa mga enrolled student, makipag-ugnayan sa Office of the Registrar o sa opisina ng unibersidad na may hawak nito.",
      }
    : {
        summary:
          "This information isn't available through WUP Agent. For academic policies and procedures for enrolled students, please contact the Office of the Registrar or the university office responsible for it.",
      }
}
