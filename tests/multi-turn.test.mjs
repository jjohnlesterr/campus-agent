// Regression tests for the final bug-fixing pass: multi-turn follow-ups, entrance-exam
// routing, university-name normalization, official college names, procedure retrieval,
// duplicate step numbers, and verification guidance with no restricted leakage.
// No network, database or paid API: retrieval, Claude and Supabase are replaced.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const nodeRequire = createRequire(import.meta.url)
const root = fileURLToPath(new URL('../', import.meta.url))
const React = nodeRequire('react')
const { renderToStaticMarkup } = nodeRequire('react-dom/server')

function load(relative, mocks = {}) {
  const filename = path.join(root, relative)
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  const loaded = { exports: {} }
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`, { filename })((id) => (id in mocks ? mocks[id] : nodeRequire(id)), loaded, loaded.exports)
  return loaded.exports
}

const locationMatch = load('lib/campus/location-match.ts')
const withLocation = { '@/lib/campus/location-match': locationMatch }
const followUp = load('lib/ai/follow-up.ts', withLocation)
const { expandQuery } = load('lib/ai/query-expansion.ts', withLocation)
const { detectLegendQuestion } = load('lib/campus/legend-match.ts', withLocation)
const { detectProgramsQuestion } = load('lib/campus/programs-match.ts', withLocation)
const answerTypes = load('lib/ai/answer-types.ts')
const guidance = load('lib/ai/restricted-guidance.ts', withLocation)
const language = load('lib/ai/language.ts')

const LEGEND = [
  { code: 'G', label: 'Gates', description: null },
  { code: 'CR', label: 'Comfort Room', description: null },
  { code: 'S', label: 'Security', description: null },
  { code: 'P', label: 'Parking Area', description: null },
]
const CODES = ['CAMS', 'CAS', 'CBA', 'CCJE', 'CECT', 'CHTM', 'COED', 'CON']
const resolve = (current, ...history) => followUp.resolveFollowUp(current, history).query

// ---------- Routing ----------

test('entrance exam questions are admission topics, never the campus gates', () => {
  for (const q of ['May entrance exam ba sa WUP?', 'May entrance exam ba sa Wesleyan?', 'May entrance examination ba para sa freshmen?', 'Is an entrance exam required?', 'Is there an entrance exam?', 'Meron bang entrance test?']) {
    assert.equal(detectLegendQuestion(q, LEGEND), null, q)
  }
  // Real gate/entrance questions still use the map legend.
  assert.equal(detectLegendQuestion('Is there an entrance gate?', LEGEND)?.entry.code, 'G')
  assert.equal(detectLegendQuestion('Where is the campus entrance?', LEGEND)?.entry.code, 'G')
  assert.equal(detectLegendQuestion('May gate ba sa likod?', LEGEND)?.entry.code, 'G')
  // Other shared words: a security deposit or a parking fee is not a map symbol.
  assert.equal(detectLegendQuestion('Is there a security deposit?', LEGEND), null)
  assert.equal(detectLegendQuestion('Is there a parking fee?', LEGEND), null)
  assert.equal(detectLegendQuestion('Is there parking?', LEGEND)?.entry.code, 'P')
  assert.equal(detectLegendQuestion('May CR ba?', LEGEND)?.entry.code, 'CR')
  // Retrieval gets the admission words.
  for (const w of ['entrance', 'admission', 'examination']) assert.ok(expandQuery('May entrance exam ba?').includes(w), w)
})

test('topics asked across programs are not program-list questions', () => {
  assert.equal(detectProgramsQuestion('student organizations lahat ng programs', CODES), null)
  assert.equal(detectProgramsQuestion('Anong scholarships ang meron sa lahat ng colleges?', CODES), null)
  assert.equal(detectProgramsQuestion('entrance exam for all programs', CODES), null)
  // Program list questions are unchanged.
  assert.deepEqual(detectProgramsQuestion('What programs does CECT offer?', CODES), { department: 'CECT' })
  assert.deepEqual(detectProgramsQuestion('Anong mga programs meron?', CODES), { department: null })
  assert.deepEqual(detectProgramsQuestion('anong programs ang meron sa cas', CODES), { department: 'CAS' })
})

test('every spelling of the university name is normalized and never matched inside an address', () => {
  for (const name of ['WUP', 'WU-P', 'WU P', 'wu-p', 'Wesleyan', 'Wesleyan University', 'Wesleyan University–Philippines', 'Wesleyan University-Philippines', 'Wesleyan University Philippines', 'Weslyan']) {
    assert.equal(followUp.canonicalUniversity(`How do I enroll at ${name}?`), 'How do I enroll at WU-P?', name)
  }
  assert.equal(followUp.canonicalUniversity('Email registrar@wup.edu.ph'), 'Email registrar@wup.edu.ph')
  assert.equal(followUp.canonicalUniversity('Visit wup.edu.ph today'), 'Visit wup.edu.ph today')
  // The name ranks nothing (it is in almost every source), so search leaves it out …
  const expanded = expandQuery('Ano ang proseso ng enrollment sa Wesleyan University–Philippines?')
  assert.doesNotMatch(expanded, /wesleyan|philippines|university/i)
  assert.match(expanded, /enrollment/)
  // … unless it is all the question asks about.
  assert.equal(expandQuery('What is Wesleyan University?'), 'What is Wesleyan University?')
  // College abbreviations are still recognized.
  assert.deepEqual(detectProgramsQuestion('What programs does CECT offer at WU-P?', CODES), { department: 'CECT' })
})

test('English, Filipino and Taglish procedure questions retrieve the same procedure terms', () => {
  const procedure = ['process', 'procedure', 'steps', 'enrollment', 'registration']
  for (const q of ['How do I enroll?', 'Paano mag-enroll?', 'Paano ako makakapag-enroll sa WUP?', 'Ano ang proseso ng enrollment?', 'Pano po mag enroll?', 'What are the steps to enroll?']) {
    const e = expandQuery(q)
    for (const w of procedure) assert.ok(e.includes(w), `${q} → ${e} should include ${w}`)
  }
  // "How much" is an amount question, not a procedure.
  assert.doesNotMatch(expandQuery('How much is tuition?'), /procedure/)
})

// ---------- Follow-ups ----------

test('follow-ups become complete retrieval questions from the previous question', () => {
  assert.equal(resolve('Paano naman sa Nursing?', 'Magkano tuition sa CECT?'), 'magkano tuition sa nursing')
  assert.equal(resolve('E sa lahat ng programs?', 'Anong student organizations ang meron sa CECT?'), 'student organizations lahat ng programs')
  assert.equal(resolve('How about diploma?', 'How much is the TOR fee?'), 'how much fee diploma')
  assert.equal(resolve('What about transferees?', 'What are the requirements for freshmen?'), 'requirements transferees')
  assert.match(resolve('How much is its completion fee?', 'How do I fix an INC?'), /completion fee.*inc/)
  assert.match(resolve('Magkano yung fee?', 'How do I fix an INC?'), /magkano.*fee.*inc/)
  assert.equal(resolve('How about the library?', 'Where is the Registrar?'), 'where is the library')
  assert.equal(resolve('E yung Library?', 'Nasaan ang Registrar?'), 'nasaan yung library')
  assert.equal(resolve('Nursing?', 'Magkano tuition sa CECT?'), 'magkano tuition nursing')
  assert.equal(resolve('E sa CAS?', 'Anong programs ang meron sa CECT?'), 'anong programs ang meron sa cas')
  // Chains keep the topic.
  assert.equal(resolve('E sa CBA?', 'Magkano tuition sa CECT?', 'Paano naman sa Nursing?'), 'magkano tuition cba')
  // The prior entity is replaced, not kept: no CECT in a Nursing tuition search.
  assert.doesNotMatch(resolve('Paano naman sa Nursing?', 'Magkano tuition sa CECT?'), /cect/)
  // The resolved query still routes: a place follow-up is a location question.
  assert.ok(locationMatch.detectLocationQuestion(resolve('How about the library?', 'Where is the Registrar?')))
  // The previous question given to Claude is the earlier question (resolved), never an answer.
  assert.equal(followUp.resolveFollowUp('Paano naman sa Nursing?', ['Magkano tuition sa CECT?']).previous, 'Magkano tuition sa CECT?')
})

test('complete questions and explicit topic changes are not merged with the previous one', () => {
  assert.equal(resolve('Paano mag-enroll?', 'Magkano tuition sa CECT?'), 'Paano mag-enroll?')
  assert.equal(resolve('Where is the clinic?', 'Magkano tuition sa CECT?'), 'Where is the clinic?')
  assert.equal(resolve('What are the requirements for transferees?', 'How much is the TOR fee?'), 'What are the requirements for transferees?')
  assert.equal(resolve('New topic: sa CECT ba may scholarship?', 'Magkano tuition sa CECT?'), 'New topic: sa CECT ba may scholarship?')
  assert.equal(resolve('Iba namang tanong, paano mag-shift?', 'Magkano tuition sa CECT?'), 'Iba namang tanong, paano mag-shift?')
  assert.equal(resolve('Is there an entrance exam?', 'How do I enroll?'), 'Is there an entrance exam?')
  assert.equal(resolve('registrar', 'Magkano tuition sa CECT?'), 'registrar')
  assert.equal(resolve('What time is the Registrar open at noon?', 'How do I enroll?'), 'What time is the Registrar open at noon?')
  // No history: unchanged.
  assert.deepEqual(followUp.resolveFollowUp('Paano naman sa Nursing?', []), { query: 'Paano naman sa Nursing?', previous: null })
  // Only the most recent questions are considered, each trimmed.
  assert.equal(followUp.HISTORY_LIMIT, 3)
})

// ---------- Answer formatting ----------

test('duplicate step numbers are removed; decimals, amounts and dates are kept', () => {
  const { stripStepNumber, answerToMarkdown } = answerTypes
  assert.equal(stripStepNumber('1. Visit the Registrar.'), 'Visit the Registrar.')
  assert.equal(stripStepNumber('2) Pay at the Cashier.'), 'Pay at the Cashier.')
  assert.equal(stripStepNumber('**3.** Submit the form.'), 'Submit the form.')
  assert.equal(stripStepNumber('Step 4: Claim your COR.'), 'Claim your COR.')
  assert.equal(stripStepNumber('Hakbang 5 - Magbayad.'), 'Magbayad.')
  assert.equal(stripStepNumber('1.5 units are credited.'), '1.5 units are credited.')
  assert.equal(stripStepNumber('3 copies of the form.'), '3 copies of the form.')
  assert.equal(stripStepNumber('₱4,000 initial payment (₱3,000 + ₱1,000).'), '₱4,000 initial payment (₱3,000 + ₱1,000).')
  assert.equal(stripStepNumber('10:30 AM is the cut-off.'), '10:30 AM is the cut-off.')
  assert.equal(stripStepNumber('2026-04 memo applies.'), '2026-04 memo applies.')
  const md = answerToMarkdown({ status: 'answered', summary: 'Steps:', steps: ['1. Visit the Registrar.', '2. Pay.'], requirements: [], details: '', gaps: '', sources: [] })
  assert.match(md, /^1\. Visit the Registrar\.$/m)
  assert.doesNotMatch(md, /1\. 1\./)
})

test('stored and new answers render each step number once, in both chat surfaces', () => {
  const { AnswerView } = load('components/assistant/answer-view.tsx', {
    '@/lib/ai/answer-links': load('lib/ai/answer-links.ts'),
    '@/lib/ai/answer-types': answerTypes,
    'next/link': { default: ({ children, href }) => React.createElement('a', { href }, children) },
    '@/components/assistant/simple-markdown': { SimpleMarkdown: ({ text }) => React.createElement('span', null, text) },
    '@/components/ui/button': { buttonVariants: () => '' },
    '@/lib/announcements': { safeSourceUrl: () => null },
  })
  const answer = { status: 'answered', summary: 'Enroll in order:', steps: ['1. Visit the Admission Office.', '2. Pay ₱3,000 + ₱1,000 = ₱4,000.'], requirements: [], details: '- Nested\n  - list', gaps: '', sources: [{ label: 'Enrollment Process', documentTitle: 'Enrollment Process', pageNumber: null, sectionTitle: null }] }
  for (const variant of ['student', 'public']) {
    const html = renderToStaticMarkup(React.createElement(AnswerView, { answer, variant }))
    assert.match(html, /Visit the Admission Office\./)
    assert.doesNotMatch(html, /1\. Visit/)
    assert.match(html, /₱3,000 \+ ₱1,000 = ₱4,000/)
    assert.match(html, /Enrollment Process/)
  }
})

// ---------- Pipeline (Claude and retrieval replaced) ----------

const TUITION = { sectionId: 't', documentTitle: 'Tuition Fees and Other Expenses', pageNumber: null, sectionTitle: 'Estimated tuition per college', content: 'CECT: ₱25,000. CON (Nursing): ₱30,000.', rank: 1, sourceLabel: 'Tuition Fees and Other Expenses' }
const ORGS = { sectionId: 'o', documentTitle: 'Student Organizations and Activities', pageNumber: null, sectionTitle: 'Student organizations', content: 'University-wide and college organizations…', rank: 1, sourceLabel: 'Student Organizations and Activities' }

function pipeline({ passages = [TUITION], reply, programs = null } = {}) {
  const searches = []
  const claudeCalls = []
  const programCalls = []
  const agent = load('lib/ai/campus-agent.ts', {
    'server-only': {},
    '@/lib/academic-year': load('lib/academic-year.ts'),
    '@/lib/rag/academic-calendar': { academicCalendarPassages: async () => [] },
    '@/lib/ai/answer-types': answerTypes,
    '@/lib/ai/anthropic': { CLAUDE_MODEL: 'test-model', getAnthropic: () => ({ messages: { parse: async (request) => { claudeCalls.push(request); return { parsed_output: reply, stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } } } } }) },
    '@/lib/ai/follow-up': followUp,
    '@/lib/ai/guardrail': load('lib/ai/guardrail.ts', withLocation),
    '@/lib/ai/language': language,
    '@/lib/ai/preferences': { getAiPreferences: async () => ({ responseLanguage: 'auto', showSourceReferences: true }) },
    '@/lib/ai/public-scope': load('lib/ai/public-scope.ts'),
    '@/lib/ai/query-expansion': load('lib/ai/query-expansion.ts', withLocation),
    '@/lib/campus/location-match': locationMatch,
    '@/lib/campus/locations': { locationNotFound: async () => null, lookupBuildingContents: async () => null, lookupLegend: async () => null, lookupLocation: async () => null },
    '@/lib/campus/programs': {
      getDepartmentCodes: async () => CODES,
      getOfficialNames: async () => [{ code: 'CECT', name: 'College of Engineering and Computer Technology' }, { code: 'CON', name: 'College of Nursing' }, { code: 'CBA', name: 'College of Business and Accountancy' }],
      answerProgramsQuestion: async (q) => { programCalls.push(q); return programs },
    },
    '@/lib/campus/programs-match': load('lib/campus/programs-match.ts', withLocation),
    '@/lib/supabase/public': { createPublicClient: () => ({}) },
    '@/lib/supabase/server': { createClient: async () => ({}) },
    '@/lib/supabase/types': {},
    '@/lib/rag/search': { designatedUpdatePassages: async () => [], searchKnowledge: async (q) => { searches.push(q); return passages } },
  })
  return { agent, searches, claudeCalls, programCalls }
}
const reply = (fields) => ({ coverage: 'full', summary: 'ok', steps: [], requirements: [], details: '', gaps: '', source_ids: [1], ...fields })

test('a follow-up searches with the resolved question; Claude gets the earlier question but never an earlier answer', async () => {
  const { agent, searches, claudeCalls } = pipeline({ reply: reply({ summary: 'Nursing tuition is ₱30,000.' }) })
  const answer = await agent.answerQuestion('Paano naman sa Nursing?', { audience: 'public', history: ['Magkano tuition sa CECT?'] })
  assert.equal(answer.status, 'answered')
  assert.match(searches[0], /tuition/)
  assert.match(searches[0], /nursing/)
  assert.doesNotMatch(searches[0], /cect/i)
  const content = claudeCalls[0].messages[0].content
  // The student's message is shown as written; the earlier question is context only.
  assert.match(content, /<question>\nPaano naman sa Nursing\?\n<\/question>/)
  assert.match(content, /<previous_question>\nMagkano tuition sa CECT\?\n<\/previous_question>/)
  assert.match(claudeCalls[0].system, /It is not a source/)
  assert.equal(answer.query, 'magkano tuition sa nursing')
})

test('"E sa lahat ng programs?" after an organizations question searches organizations, not the program list', async () => {
  const { agent, searches, programCalls } = pipeline({ passages: [ORGS], reply: reply({ summary: 'Organizations…' }), programs: { status: 'answered', summary: 'programs', steps: [], requirements: [], details: '', gaps: '', sources: [] } })
  const answer = await agent.answerQuestion('E sa lahat ng programs?', { audience: 'public', history: ['Anong student organizations ang meron sa CECT?'] })
  assert.equal(programCalls.length, 0)
  assert.match(searches[0], /organization/)
  assert.equal(answer.summary, 'Organizations…')
})

test('an explicit topic change starts fresh and sends no previous question', async () => {
  const { agent, searches, claudeCalls } = pipeline({ reply: reply({}) })
  await agent.answerQuestion('How do I enroll?', { audience: 'public', history: ['Magkano tuition sa CECT?'] })
  assert.doesNotMatch(searches[0], /tuition|cect/i)
  assert.match(searches[0], /procedure/)
  assert.doesNotMatch(claudeCalls[0].messages[0].content, /previous_question/)
})

test('official college names come from structured records; abbreviations are never guessed', async () => {
  const { agent, claudeCalls } = pipeline({ reply: reply({}) })
  await agent.answerQuestion('Magkano tuition sa CECT?', { audience: 'public' })
  const content = claudeCalls[0].messages[0].content
  assert.match(content, /<official_names>\n[^<]*CECT: College of Engineering and Computer Technology/)
  assert.doesNotMatch(content, /Computer Studies/)
  // Only names the request mentions are sent (the passage mentions CON as well).
  assert.match(content, /CON: College of Nursing/)
  assert.doesNotMatch(content, /CBA:/)
  assert.match(claudeCalls[0].system, /Never guess what an abbreviation stands for/)
})

test('answers know today in Asia/Manila and may total only same-payment amounts', async () => {
  const { manilaToday } = pipeline({ reply: reply({}) }).agent
  // 2026-12-04 17:30 UTC is already December 5 in Manila (UTC+8).
  assert.equal(manilaToday(new Date('2026-12-04T17:30:00Z')), 'Saturday, December 5, 2026')
  const { agent, claudeCalls } = pipeline({ reply: reply({}) })
  await agent.answerQuestion('How much is the initial payment?', { audience: 'public' })
  assert.match(claudeCalls[0].messages[0].content, /<today>\w+day, \w+ \d+, \d{4}<\/today>/)
  assert.match(claudeCalls[0].system, /₱3,000 \+ ₱1,000 = ₱4,000/)
  assert.match(claudeCalls[0].system, /Never combine amounts from different fee categories/)
  assert.match(claudeCalls[0].system, /mark dates that have already passed as past/)
})

test('steps Claude numbers itself are stored once-numbered', async () => {
  const { agent } = pipeline({ reply: reply({ steps: ['1. Visit the Admission Office.', 'Step 2: Pay the down payment.'] }) })
  const answer = await agent.answerQuestion('How do I enroll?', { audience: 'public' })
  assert.deepEqual(answer.steps, ['Visit the Admission Office.', 'Pay the down payment.'])
  assert.match(answer.text, /^1\. Visit the Admission Office\.$/m)
})

// ---------- Access ----------

const ACCOUNT_PROMPT = /sign ?up|sign in|log ?in|create an account|gumawa ng account|verif|profile|\/signup|\/app\/profile/i

test('enrolled-student topics get an office fallback that reveals nothing about records', () => {
  for (const q of ['How do I fix an INC?', 'Ano ang dress code?', 'Anong student organizations ang meron?', 'student organizations lahat ng programs', "What are the Dean's List requirements?", 'How do I get an exam permit?']) {
    assert.ok(guidance.isStudentTopic(q), q)
  }
  for (const q of ['How do I enroll?', 'Magkano tuition sa CECT?', 'May entrance exam ba?', 'Where is the Registrar?', 'What scholarships are available?']) {
    assert.ok(!guidance.isStudentTopic(q), q)
  }
  const en = guidance.restrictedTopicGuidance('en')
  const fil = guidance.restrictedTopicGuidance('fil')
  assert.equal(en.summary, "This information isn't available through WUP Agent. For academic policies and procedures for enrolled students, please contact the Office of the Registrar or the university office responsible for it.")
  assert.match(fil.summary, /makipag-ugnayan sa Office of the Registrar/)
  // No account, sign-up, verification or profile prompt, and no link at all.
  for (const g of [en, fil]) {
    assert.doesNotMatch(g.summary, ACCOUNT_PROMPT)
    assert.deepEqual(Object.keys(g), ['summary'])
  }
  assert.equal(guidance.verificationGuidance, undefined)
  // A fixed reply: no title, count or existence of any record.
  assert.doesNotMatch(JSON.stringify([en, fil]), /Handbook|Incomplete Grades|section|found/i)
})

/** The signed-in chat action with a fake Supabase session (RLS is the database's job; here we record what is read). */
function chatAction({ verification = 'none', role = 'student', earlier = [], result }) {
  const reads = []
  const inserts = []
  const answerCalls = []
  const verificationReads = []
  const query = (table) => {
    const state = { table, filters: [] }
    const builder = {
      select: () => builder,
      eq: (column, value) => { state.filters.push([column, value]); return builder },
      order: () => builder,
      limit: () => { reads.push(state); return Promise.resolve({ data: table === 'messages' ? earlier.map((content) => ({ content })) : [] }) },
      maybeSingle: async () => ({ data: { id: '11111111-1111-4111-8111-111111111111' } }),
      insert: (row) => { inserts.push({ table, row }); return { select: () => ({ single: async () => ({ data: { id: 'm', role: row.role, content: row.content, response_metadata: row.response_metadata ?? null, created_at: 'now' } }) }) } },
    }
    return builder
  }
  const supabase = { from: query }
  const actions = load('app/app/(shell)/chat/actions.ts', {
    'next/cache': { revalidatePath() {} },
    '@/lib/ai/answer-types': answerTypes,
    '@/lib/ai/campus-agent': { answerQuestion: async (q, options) => { answerCalls.push({ q, options }); return result } },
    '@/lib/ai/follow-up': followUp,
    '@/lib/ai/language': language,
    '@/lib/ai/restricted-guidance': guidance,
    '@/lib/auth': { requireProfile: async () => ({ id: 'user-1', role }) },
    '@/lib/chat': load('lib/chat.ts', { 'server-only': {}, '@/lib/supabase/server': {}, '@/lib/verification-format': {} }),
    '@/lib/supabase/server': { createClient: async () => supabase },
    '@/lib/verification': { getMyVerification: async () => { verificationReads.push(1); return { state: verification } } },
    '@/lib/verification-format': { isMissingSchema: () => false },
  })
  return { ask: (q) => actions.askCampusAgent('11111111-1111-4111-8111-111111111111', q), reads, inserts, answerCalls, verificationReads }
}
const notFound = (query) => ({ status: 'not_found', summary: "I couldn't find a reliable university source for this yet.", steps: [], requirements: [], details: '', gaps: '', sources: [], text: "I couldn't find a reliable university source for this yet.", retrieved: [], query })

test('history is only the student\'s own earlier questions in this conversation', async () => {
  const { ask, reads, answerCalls } = chatAction({ verification: 'verified', earlier: ['Paano naman sa Nursing?', 'Magkano tuition sa CECT?'], result: { ...notFound('x'), status: 'answered', summary: 'ok', text: 'ok' } })
  await ask('E sa CBA?')
  const history = reads.find((r) => r.table === 'messages')
  assert.deepEqual(history.filters, [['conversation_id', '11111111-1111-4111-8111-111111111111'], ['role', 'user']])
  // Oldest first, passed to the pipeline (which searches fresh under the session's access).
  assert.deepEqual(answerCalls[0].options.history, ['Magkano tuition sa CECT?', 'Paano naman sa Nursing?'])
})

test('unverified and revoked students get the office fallback; access is re-read on every question', async () => {
  for (const state of ['none', 'pending', 'rejected', 'revoked']) {
    const { ask, inserts, verificationReads } = chatAction({ verification: state, result: notFound('how do i fix an inc') })
    const out = await ask('How do I fix an INC?')
    assert.equal(out.ok, true)
    assert.equal(verificationReads.length, 1, state)
    const saved = inserts.find((i) => i.row.role === 'assistant').row
    assert.match(saved.response_metadata.summary, /contact the Office of the Registrar/, state)
    assert.equal(saved.response_metadata.link, undefined)
    assert.match(saved.content, /contact the Office of the Registrar/)
    assert.doesNotMatch(JSON.stringify(saved), ACCOUNT_PROMPT)
  }
  // Verified: a genuine not-found stays a not-found.
  const verified = chatAction({ verification: 'verified', result: notFound('how do i fix an inc') })
  await verified.ask('How do I fix an INC?')
  assert.match(verified.inserts.find((i) => i.row.role === 'assistant').row.response_metadata.summary, /couldn't find/)
  // Non-student topics keep the genuine not-found message without any verification read.
  const general = chatAction({ verification: 'none', result: notFound('where is the moon') })
  await general.ask('Where is the moon?')
  assert.equal(general.verificationReads.length, 0)
  assert.match(general.inserts.find((i) => i.row.role === 'assistant').row.response_metadata.summary, /couldn't find/)
})

test('access revoked mid-conversation: the next follow-up is searched under current access and gets the fallback', async () => {
  // Earlier turn: verified, answered. Now revoked: RLS hides restricted sources, so the pipeline finds nothing.
  const { ask, answerCalls, inserts } = chatAction({ verification: 'revoked', earlier: ['How do I fix an INC?'], result: notFound('magkano yung fee fix inc') })
  await ask('Magkano yung fee?')
  // Only the earlier question is passed on — the earlier (restricted) answer never is.
  assert.deepEqual(answerCalls[0].options.history, ['How do I fix an INC?'])
  const saved = inserts.find((i) => i.row.role === 'assistant').row
  assert.match(saved.response_metadata.summary, /Hindi available sa WUP Agent/, 'Filipino follow-up, Filipino fallback')
  assert.doesNotMatch(JSON.stringify(saved), ACCOUNT_PROMPT)
  assert.doesNotMatch(JSON.stringify(saved), /completion fee|₱/)
})

test('the public assistant sends only earlier questions, validated, with no sign-up or verification prompt', async () => {
  const calls = []
  const { askPublic } = load('app/actions.ts', {
    'next/headers': { headers: async () => new Map([['x-forwarded-for', '10.9.9.9']]) },
    '@/lib/ai/campus-agent': { answerQuestion: async (q, options) => { calls.push(options); return { ...notFound('anong student organizations ang meron'), handledLocally: false } } },
    '@/lib/ai/follow-up': followUp,
    '@/lib/rate-limit': load('lib/rate-limit.ts'),
  })
  const result = await askPublic('Anong student organizations ang meron?', ['a', 'b', 'c', 'd'])
  assert.deepEqual(calls[0].history, [], 'more than 3 entries is malformed and ignored')
  assert.equal(calls[0].audience, 'public')
  assert.equal(result.answer.link, undefined, 'no Sign up link')
  assert.doesNotMatch(result.answer.summary, /verified|sign up|mag-sign up/i)
  await askPublic('E sa CBA?', ['Magkano tuition sa CECT?'])
  assert.deepEqual(calls[1].history, ['Magkano tuition sa CECT?'])
  await askPublic('E sa CBA?', 'not an array')
  assert.deepEqual(calls[2].history, [])
})
