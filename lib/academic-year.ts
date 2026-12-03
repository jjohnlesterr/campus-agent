export type AcademicYear = {
  id: string
  label: string
  active: boolean
  archived: boolean
  published: boolean
  content: string
  revision: number
  indexed_chunks: number
  embedded_chunks: number
  image_path: string | null
  image_updated_at: string | null
  updated_at: string
}

/** The administrator's text supplies the calendar year; the stored label is a fallback. */
export function academicYearInText(content: string, fallback: string) {
  const match = content.match(/(?:\b(?:academic\s+year|school\s+year|a\.?y\.?|s\.?y\.?)\s*[:–-]?\s*|^\s*#{0,6}\s*)(20\d{2})\s*[-–/]\s*(20\d{2})\b/im)
  return match && Number(match[2]) === Number(match[1]) + 1 ? `${match[1]}-${match[2]}` : fallback
}

export function calendarQuestion(question: string) {
  return /\bcalendar\b|academic\s*year|christmas.*break|classes.*(resume|start|end)|class.*schedule|pasukan|bakasyon|pasko/i.test(question)
    || /(?:when|kailan|kelan|date|deadline|schedule|calendar|last day|start|end)/i.test(question)
      && /semester|enroll?ment|registration|scholarship|midterm|exam|semestr|class/i.test(question)
}

export function requestedAcademicYear(question: string) {
  const range = question.match(/\b(20\d{2})\s*[-–/]\s*(20\d{2})\b/)
  if (range) return `${range[1]}-${range[2]}`
  if (/\b(?:previous|last|past)\s+(?:academic\s+|school\s+)?year\b/i.test(question)) return "previous"
  // A month/date year can belong to the second half of the active academic year.
  // Treat a single year as a year selection only when explicitly labelled as such.
  return question.match(/\b(?:academic\s+year|school\s+year|a\.?y\.?)\s*[:–-]?\s*(20\d{2})\b/i)?.[1] ?? null
}

/** Keep date/event lines intact, carrying semester and month context across chunks. */
export function chunkAcademicCalendar(text: string, label: string) {
  if (!text.trim()) return []
  const isDateLine = (line: string) => {
    const dates = line.replace(/\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b\.?/gi, "").replace(/\b(?:to|through|and)\b/gi, "")
    return /\d/.test(dates) && /^[\d\s,./–—:-]+$/.test(dates)
  }
  const chunks: { content: string; section: string }[] = []
  let semester = "", month = "", heading = "", lines: string[] = []
  const flush = () => {
    if (!lines.length) return
    const section = [semester, month, heading].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(" / ")
    chunks.push({ section: section || "Academic calendar", content: [`Academic Year ${label}`, section, ...lines].filter(Boolean).join("\n") })
    lines = []
  }
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const line = raw.trim()
    if (!line) { if (isDateLine(lines.at(-1) ?? "")) continue; if (lines.join("\n").length > 1200) flush(); else lines.push(""); continue }
    const title = line.replace(/^#{1,6}\s*/, "")
    const isSemester = /^(?:(?:first|second|third|1st|2nd|3rd)\s+semester|semester\s+[123iv]+|summer|midyear)(?:\s+(?:20\d{2}(?:\s*[-–/]\s*20\d{2})?|term))?\s*$/i.test(title)
    const isMonth = /^(?:january|february|march|april|may|june|july|august|september|october|november|december)(?:\s+20\d{2})?\s*$/i.test(title)
    if (isSemester || isMonth || /^#{1,6}\s/.test(line)) {
      flush()
      if (isSemester) { semester = title; month = ""; heading = "" }
      else if (isMonth) { month = title; heading = "" }
      else heading = title
      continue
    }
    // Never split a date-only line from the event description on its following line.
    const previous = lines.at(-1) ?? ""
    const dateOnly = isDateLine(previous)
    if (lines.join("\n").length > 1600 && !dateOnly) flush()
    lines.push(line)
  }
  flush()
  return chunks.filter(c => c.content.trim())
}
