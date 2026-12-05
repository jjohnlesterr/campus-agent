// Search-only query expansion. The handbook is written in English and uses full
// terms ("Transcript of Records", "incomplete"), so Tagalog/Taglish and short
// student wording ("kuha TOR", "magkano", "lipat") is expanded with the English
// words the handbook actually uses. Only the full-text search sees the expanded
// text — Claude still receives the student's original question.
//
// This keyword retrieval is the primary search path: it needs no embeddings provider
// (OPENAI_API_KEY is optional). Tagalog verbs are also matched without their common
// affixes ("magpa-enroll", "nag-drop", "babayaran"), so one rule covers each inflection.

import { normalize } from "@/lib/campus/location-match"

type Rule = { match: (token: string) => boolean; add: string }

/**
 * At most one inserted, deleted, replaced or swapped letter ("aplication" → "application",
 * "tution" → "tuition"), for words of six letters or more sharing the first letter, so
 * small misspellings still reach the right sources while short words stay exact.
 */
function nearMiss(a: string, b: string) {
  if (a.length < 6 || b.length < 6 || a[0] !== b[0] || Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  if (a.length === b.length) {
    return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
  }
  const [long, short] = a.length > b.length ? [a, b] : [b, a]
  return long.slice(i + 1) === short.slice(i)
}

const word = (...words: string[]) => (t: string) => words.includes(t) || words.some((w) => nearMiss(t, w))
const stem = (...stems: string[]) => (t: string) => stems.some((s) => t.includes(s) || nearMiss(t, s))

const RULES: Rule[] = [
  // Documents
  { match: word("tor", "transcript"), add: "transcript records" },
  { match: word("coe"), add: "certificate enrollment" },
  { match: word("cor"), add: "certificate registration" },
  { match: word("diploma"), add: "diploma credentials" },
  { match: stem("certif", "sertipik"), add: "certification certificate" },
  { match: stem("kuha", "kumuha", "makakuha", "humingi", "hingi", "request", "magrequest"), add: "request document" },
  // Money
  // "How much" questions ask for an amount; only words about paying add "payment", so the
  // payment-methods sections do not outrank the fee a student asked about.
  { match: word("magkano", "presyo", "halaga", "fee", "fees", "much", "cost", "price"), add: "fee fees cost" },
  { match: word("bayad", "bayaran", "magbayad", "magbabayad", "pay", "payment", "installment"), add: "payment fee" },
  { match: stem("tuition", "matrikula"), add: "tuition fees" },
  // Grades
  { match: word("inc", "incomplete"), add: "incomplete completion grade" },
  { match: word("grado", "marka", "grades", "grade"), add: "grade grades grading" },
  { match: word("bagsak", "bumagsak", "failed", "fail"), add: "failed failing grade" },
  { match: word("ayusin", "ayos", "tapusin", "complete"), add: "completion complete" },
  // Enrollment and records
  { match: stem("enrol", "magenroll", "nagenroll"), add: "enrollment registration enroll" },
  { match: word("lipat", "lumipat", "magtransfer", "transfer", "transferee"), add: "transfer transferring" },
  { match: stem("shift", "magshift"), add: "shifting shift course program change" },
  { match: word("drop", "idrop", "magdrop", "dropping"), add: "dropping withdrawal" },
  { match: word("loa"), add: "leave absence" },
  { match: stem("withdraw"), add: "withdrawal" },
  // Requirements and honors
  { match: word("req", "reqs", "requirement", "requirements", "kailangan", "rekisito", "kinakailangan"), add: "requirements required" },
  { match: word("laude", "latin", "parangal", "honor", "honors"), add: "honors graduation latin" },
  { match: word("deans", "dean"), add: "dean list" },
  { match: word("application", "apply", "applicant", "aplikasyon", "mag-apply"), add: "application apply admission" },
  { match: word("credit", "credits", "crediting", "credited", "accreditation"), add: "credited crediting evaluation" },
  { match: stem("gradwa", "graduat"), add: "graduation graduating" },
  { match: stem("clearan"), add: "clearance" },
  // Conduct
  { match: word("uniporme", "uniform", "damit", "suot", "isuot", "dress"), add: "dress code uniform attire" },
  { match: stem("violat", "paglabag", "parusa", "penalt"), add: "violations offenses sanctions" },
  { match: word("id"), add: "identification card id" },
  // Offices, location and getting there
  { match: word("opisina", "office"), add: "office" },
  { match: word("hours", "oras", "open", "opening", "closing"), add: "hours operating" },
  { match: word("matatagpuan", "lokasyon", "location", "located", "address"), add: "located location address" },
  { match: word("commute", "biyahe", "byahe", "sakay", "sumakay", "jeep", "jeepney", "tricycle", "bus", "transportation", "papunta"), add: "transportation travel" },
  // Schedules, classes and attendance
  { match: word("kailan", "kelan", "when", "deadline", "petsa", "schedule", "sched"), add: "schedule date deadline" },
  { match: word("klase", "class", "classes", "pasok"), add: "class classes" },
  { match: word("absent", "liban", "lumiban", "absences", "attendance"), add: "absences attendance tardiness" },
  { match: word("exam", "exams", "pagsusulit", "midterm", "midterms", "finals", "prelim", "prelims"), add: "examination exam" },
  { match: word("entrance", "admission", "admissions", "freshmen", "freshman", "incoming"), add: "admission entrance" },
  { match: word("subject", "subjects", "asignatura", "units", "unit"), add: "subject course units" },
  { match: word("kurso", "course", "program"), add: "course program" },
  // Scholarships and support
  { match: stem("scholar", "iskolar"), add: "scholarship scholar grant" },
  { match: word("discount", "diskwento"), add: "discount scholarship" },
  // Lost items and replacements
  { match: word("nawala", "nawalan", "lost"), add: "lost loss replacement" },
  { match: word("palit", "palitan", "replace", "replacement"), add: "replacement" },
  // Student services
  { match: word("org", "orgs", "organisasyon", "organization", "club"), add: "student organization" },
  { match: word("guro", "prof", "propesor", "teacher", "instructor", "faculty"), add: "faculty instructor" },
  { match: stem("parking", "paradahan"), add: "parking vehicle" },
]

// Common Tagalog verb affixes, outermost first. A token also matches a rule in its bare
// form ("magpaenroll" → "enroll", "babayaran" → "bayar"), but only if at least four
// letters remain, so short words are not mangled.
const PREFIXES = ["magpa", "nagpa", "ipina", "makaka", "nakaka", "maka", "naka", "mag", "nag", "pag", "ipa", "ma", "na", "i"]
const SUFFIXES = ["han", "hin", "an", "in"]
const FIRST_SYLLABLE = /^[^aeiou]?[aeiou]/

function forms(token: string) {
  const out = new Set([token])
  for (const prefix of PREFIXES) {
    if (token.startsWith(prefix) && token.length - prefix.length >= 4) { out.add(token.slice(prefix.length)); break }
  }
  for (const form of [...out]) {
    // Repeated first syllable: "babayaran" → "bayaran", "kukuha" → "kuha".
    const syllable = form.match(FIRST_SYLLABLE)?.[0]
    if (syllable && form.length - syllable.length >= 4 && form.startsWith(syllable + syllable)) out.add(form.slice(syllable.length))
  }
  for (const form of [...out]) {
    for (const suffix of SUFFIXES) {
      if (form.endsWith(suffix) && form.length - suffix.length >= 4) { out.add(form.slice(0, -suffix.length)); break }
    }
  }
  return [...out]
}

// Asking for a procedure ("How do I enroll?", "Paano mag-enroll?", "proseso ng enrollment").
// Short sections that only mention the topic otherwise outrank the complete numbered
// procedure, so procedural wording in any language adds the words procedures use.
const PROCEDURAL =
  /\bhow (?:do|can|should|to|will)\b|\b(?:paano|pano|papaano|paanong|proseso|process|procedure|procedures|steps?|hakbang|paraan|step by step)\b/

// The university's own name is in almost every source, so it ranks nothing; any spelling
// of it ("Wesleyan University–Philippines", "WU P", "Weslyan") is left out of the search.
const UNIVERSITY_WORDS = new Set(["wup", "wu", "p", "wesleyan", "weslyan", "wesleyen", "wesleyian", "university", "philippines"])
const QUESTION_WORDS = new Set(["what", "whats", "where", "which", "when", "who", "about", "tell", "the", "ano", "anong", "sino", "saan", "nasaan", "ang", "mga", "yung", "ba", "po"])

/** The question plus English handbook terms for any Tagalog/Taglish or shorthand words in it. */
export function expandQuery(question: string) {
  const text = normalize(question)
  const tokens = text.split(" ").filter(Boolean).flatMap(forms)
  const extra = new Set<string>()
  for (const rule of RULES) if (tokens.some(rule.match)) for (const w of rule.add.split(" ")) extra.add(w)
  if (PROCEDURAL.test(text)) for (const w of ["process", "procedure", "steps"]) extra.add(w)
  const named = /\b(?:wup|wu p|wesleyan|weslyan|wesleyen|wesleyian)\b/.test(text)
  const kept = named ? question.split(/\s+/).filter((w) => !normalize(w).split(" ").every((part) => UNIVERSITY_WORDS.has(part))).join(" ") : question
  // Nothing left but the name ("What is Wesleyan University?"): keep it.
  const base = named && normalize(kept).split(" ").some((w) => w.length > 2 && !QUESTION_WORDS.has(w)) ? kept : question
  return extra.size ? `${base} ${[...extra].join(" ")}` : base
}
