// Numbered question-and-answer sources (lib/knowledge/qa.ts): one knowledge section per
// question with its complete answer, read deterministically from the extracted text.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const root = fileURLToPath(new URL('../', import.meta.url))
const nodeRequire = createRequire(import.meta.url)
function load(relative, mocks = {}) {
  const filename = path.join(root, relative)
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const loaded = { exports: {} }
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`, { filename })((id) => id in mocks ? mocks[id] : nodeRequire(id), loaded, loaded.exports)
  return loaded.exports
}
const tables = load('lib/knowledge/tables.ts')
const topics = load('lib/knowledge/topics.ts', { '@/lib/knowledge/tables': tables })
const qa = load('lib/knowledge/qa.ts', { '@/lib/knowledge/tables': tables, '@/lib/knowledge/topics': topics })
const { chunkPages } = load('lib/rag/chunk.ts')

/** Text-source lines, as analysis passes them (blank lines kept). */
const textLines = (text) => text.split('\n').map((line) => ({ page: null, text: line }))
/** A positioned PDF text item; `width` sets where the line ends (right margin ≈ 540). */
const item = (str, x, y, width = 200) => ({ str, x, y, width, hasEOL: true })
/** A table cell that is not the last on its line. */
const cell = (str, x, y, width) => ({ str, x, y, width, hasEOL: false })
const pdfLines = (pages) => topics.sourceLines([], true, pages)

test('12 numbered questions give 12 sections, in order, with complete question titles and no heading in the answer', () => {
  const text = Array.from({ length: 12 }, (_, i) => `${i + 1}. What is rule number ${i + 1} of the university?\nRule ${i + 1} applies to every student.`).join('\n\n')
  const structure = qa.parseQaDocument(textLines(`General University Information\n\n${text}`))
  assert.equal(structure.entries.length, 12)
  assert.deepEqual(structure.issues, [])
  assert.deepEqual(structure.entries.map((e) => e.number), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
  assert.equal(structure.entries[11].question, 'What is rule number 12 of the university?')
  assert.equal(structure.entries[4].content, 'Rule 5 applies to every student.')
  const sections = qa.topicsFromQa(structure, [])
  assert.equal(sections.length, 12)
  assert.equal(sections[0].title, 'What is rule number 1 of the university?')
  assert(sections.every((s) => !s.content.includes('?')), 'the question is the title, not repeated in the text')
  assert.equal(new Set(sections.map((s) => s.key)).size, 12)
})

test('a PDF Q&A keeps multiline questions, procedures, lists, page-spanning answers and fee tables faithful', () => {
  const page1 = [
    item('Admissions Information', 72, 720, 150),
    item('1. How do I apply for admission as a', 72, 690, 468),
    item('freshman?', 72, 677, 60),
    item('Submit the online application form and upload the required documents before the', 72, 655, 468),
    item('deadline set by the Admissions Office.', 72, 642, 220),
    item('Follow these steps:', 72, 625, 110),
    item('1. Create an applicant account.', 72, 608, 180),
    item('2. Pay the ₱500.00 application fee.', 72, 591, 200),
    item('3. Take the entrance examination.', 72, 574, 190),
    item('2. What documents are required?', 72, 540, 200),
    item('• Form 138 (Report Card)', 72, 520, 150),
    item('• PSA Birth Certificate', 72, 503, 140),
    item('Applicants who studied abroad must also submit the documents listed by the Office of the', 72, 486, 468),
  ]
  const page2 = [
    item('Registrar for foreign credentials.', 72, 720, 200),
    item('3. How much is the tuition fee?', 72, 690, 200),
    item('The fees for the first semester are:', 72, 670, 200),
    cell('Fee', 78, 650, 30), item('Amount', 300, 650, 60),
    cell('Tuition (per', 78, 634, 70), item('₱1,250.00 per unit', 300, 634, 110),
    item('unit)', 78, 622, 30),
    cell('Miscellaneous fees', 78, 605, 110), item('₱3,400.00', 300, 605, 60),
    item('Payments are made at the Cashier.', 72, 580, 200),
    item('4. Where is the Admissions Office?', 72, 550, 210),
    item('Room 101, Main Building.', 72, 535, 140),
  ]
  const structure = qa.parseQaDocument(pdfLines([page1, page2]))
  assert.deepEqual(structure.issues, [])
  assert.deepEqual(structure.entries.map((e) => [e.number, e.question, e.pages]), [
    [1, 'How do I apply for admission as a freshman?', [1]],
    [2, 'What documents are required?', [1, 2]],
    [3, 'How much is the tuition fee?', [2]],
    [4, 'Where is the Admissions Office?', [2]],
  ])
  const [apply, documents, fees, office] = structure.entries
  assert.equal(apply.content, [
    'Submit the online application form and upload the required documents before the deadline set by the Admissions Office.',
    'Follow these steps:',
    '1. Create an applicant account.',
    '2. Pay the ₱500.00 application fee.',
    '3. Take the entrance examination.',
  ].join('\n'), 'procedure steps stay inside the answer, numbered as in the source')
  assert.equal(documents.content, [
    '• Form 138 (Report Card)',
    '• PSA Birth Certificate',
    'Applicants who studied abroad must also submit the documents listed by the Office of the Registrar for foreign credentials.',
  ].join('\n'), 'a sentence continuing on the next page is rejoined')
  assert.equal(fees.content, [
    'The fees for the first semester are:',
    '| Fee | Amount |',
    '| --- | --- |',
    '| Tuition (per unit) | ₱1,250.00 per unit |',
    '| Miscellaneous fees | ₱3,400.00 |',
    'Payments are made at the Cashier.',
  ].join('\n'), 'each fee stays with its own amount')
  assert.equal(fees.tableReview, false)
  assert.equal(office.content, 'Room 101, Main Building.')
})

test('a table whose columns cannot be read exactly stays as source text and is flagged', () => {
  const page = [
    item('1. What are the office hours?', 72, 700, 200),
    cell('Day', 78, 680, 30), item('Hours', 300, 680, 40),
    cell('Monday', 78, 664, 50), cell('8:00 AM', 250, 664, 50), item('5:00 PM', 400, 664, 50),
    item('2. Where is the Registrar?', 72, 630, 200),
    item('Main Building.', 72, 615, 100),
  ]
  const [hours] = qa.parseQaDocument(pdfLines([page])).entries
  assert.equal(hours.content, 'Day Hours\nMonday 8:00 AM 5:00 PM')
  assert.equal(hours.tableReview, true)
  assert.equal(topics.topicReference(qa.topicsFromQa({ entries: [hours], issues: [] }, [])[0]).tableReview, true)
})

test('missing, repeated and identical questions are reported and flag the affected sections', () => {
  const gap = qa.parseQaDocument(textLines('1. Where is the campus?\nMabini Extension.\n2. Is it private?\nYes.\n4. How do I enroll?\nOnline.'))
  assert.equal(gap.entries.length, 3)
  assert.match(gap.issues.join(' '), /Question 3 was not found/)
  const flagged = qa.topicsFromQa(gap, [])
  assert.deepEqual(flagged.map((t) => t.structureReview === true), [false, true, false], 'the answer before the gap may hold question 3')
  assert.equal(topics.topicReference(flagged[1]).structureReview, true)

  const repeated = qa.parseQaDocument(textLines('1. Where is the campus?\nMabini.\n2. Is it private?\nYes.\n2. Is there a dress code?\nYes.'))
  assert.match(repeated.issues.join(' '), /Question number 2 appears more than once/)

  const same = qa.parseQaDocument(textLines('1. Where is the Registrar?\nMain Building.\n2. Where is the Registrar?\nRoom 101.'))
  assert.match(same.issues.join(' '), /Questions 1 and 2 have the same wording/)
  assert.equal(new Set(qa.topicsFromQa(same, []).map((t) => t.key)).size, 2, 'both stay separate sections')

  const late = qa.parseQaDocument(textLines('3. Where is the campus?\nMabini.\n4. Is it private?\nYes.'))
  assert.match(late.issues.join(' '), /questions 1–2 were not found/)

  const empty = qa.parseQaDocument(textLines('1. Where is the campus?\n2. Is it private?\nYes.'))
  assert.match(empty.issues.join(' '), /Question 1 has no answer text/)
})

test('only numbered questions start sections; other sources keep the existing analysis', () => {
  assert.equal(qa.parseQaDocument(textLines('Enrollment Procedure\n1. Fill out the form.\n2. Pay the fees.\n3. Submit to the Registrar.')), null, 'a numbered procedure is not a Q&A source')
  assert.equal(qa.parseQaDocument(textLines('1. Where is the campus?\nMabini Extension.')), null, 'one question is not a Q&A source')
  const handbook = `${'Students shall observe the rules of the university at all times. '.repeat(8)}\n1. Where is the campus?\nMabini.\n2. Is it private?\nYes.`
  assert.equal(qa.parseQaDocument(textLines(handbook)), null, 'substantial text before the first question: not a Q&A source')
})

test('manually entered Q&A text gets the same structure, with Markdown headings, wrapped questions and blank lines', () => {
  const text = [
    '## 1. What are the requirements for',
    'transferees?',
    'Transferees submit the following:',
    '',
    '- Transcript of Records',
    '- Honorable Dismissal',
    '',
    '',
    '## 2. Where do I submit them?',
    'At the Office of the Registrar.',
  ].join('\n')
  const structure = qa.parseQaDocument(textLines(text))
  assert.deepEqual(structure.entries.map((e) => e.question), ['What are the requirements for transferees?', 'Where do I submit them?'])
  assert.equal(structure.entries[0].content, 'Transferees submit the following:\n\n- Transcript of Records\n- Honorable Dismissal')
  assert.deepEqual(structure.entries[0].pages, [], 'text sources have no pages')
})

test('running page headers, footers and page numbers are not part of any answer', () => {
  const page = (n, body) => [item('WU-P Student Guide 2026', 72, 760, 160), ...body, item(`Page ${n} of 3`, 280, 40, 60)]
  const lines = pdfLines([
    page(1, [item('1. Where is the campus?', 72, 700), item('Mabini Extension, Cabanatuan City.', 72, 680)]),
    page(2, [item('2. Is WU-P private?', 72, 700), item('Yes, it is private.', 72, 680)]),
    page(3, [item('3. Does WU-P have other campuses?', 72, 700), item('Yes, in Aurora.', 72, 680)]),
  ])
  const structure = qa.parseQaDocument(lines)
  assert.deepEqual(structure.entries.map((e) => e.content), ['Mabini Extension, Cabanatuan City.', 'Yes, it is private.', 'Yes, in Aurora.'])
  assert.deepEqual(structure.issues, [])
})

test('retrieval chunks start at each complete question; timeline years are not headings', () => {
  const pages = [
    '1. Where is the campus?\nMabini Extension.\n5. What are the official contact numbers, website, and social media\npages of WU-P?\nTelephone (044) 960-7110.',
    '9. What is the history of the university?\nYear Milestone\n1946 Philippine Wesleyan College was established.\n1947 PWC received government recognition, with an initial\nenrollment of 368 students.',
  ]
  const chunks = chunkPages(pages)
  assert.deepEqual([...new Set(chunks.map((c) => c.sectionTitle))], [
    '1. Where is the campus?',
    '5. What are the official contact numbers, website, and social media pages of WU-P?',
    '9. What is the history of the university?',
  ])
  const sections = qa.topicsFromQa(qa.parseQaDocument(textLines(pages.join('\n'))), chunks.map((c, i) => ({ id: `c${i}`, chunk_index: i, page_number: c.pageNumber, section_title: c.sectionTitle, content: c.content })))
  assert.deepEqual(sections.map((s) => s.sections.map((c) => c.id)), [['c0'], ['c1'], ['c2']], 'each section cites its own chunk')
})

test('section text renders bulleted and numbered lines as lists, keeping the source numbers', () => {
  assert.deepEqual(tables.textBlocks('Follow these steps:\n1. Apply.\n3. Pay.\n• Bring an ID\n• Bring a pen\nDone.'), [
    { kind: 'text', text: 'Follow these steps:' },
    { kind: 'list', ordered: true, items: [{ number: 1, text: 'Apply.' }, { number: 3, text: 'Pay.' }] },
    { kind: 'list', ordered: false, items: [{ number: null, text: 'Bring an ID' }, { number: null, text: 'Bring a pen' }] },
    { kind: 'text', text: 'Done.' },
  ])
})

// The actual uploaded General University Information PDF, when a local copy is provided
// (it is not committed): KNOWLEDGE_QA_PDF=path/to/general-university-information.pdf
if (process.env.KNOWLEDGE_QA_PDF) test('the uploaded General University Information PDF gives 12 complete sections', async () => {
  const { extractPdfLayout } = load('lib/rag/extract.ts', { unpdf: await import('unpdf') })
  const { items } = await extractPdfLayout(new Uint8Array(fs.readFileSync(process.env.KNOWLEDGE_QA_PDF)))
  const structure = qa.parseQaDocument(pdfLines(items))
  assert.equal(structure.entries.length, 12)
  assert.deepEqual(structure.issues, [])
  assert.equal(structure.entries[4].question, 'What are the official contact numbers, website, and social media pages of WU-P?')
  assert.equal(structure.entries[11].question, 'What is the official university hymn of Wesleyan University–Philippines?')
  assert.deepEqual(structure.entries[7].pages, [3, 4], 'the core values table continues on page 4')
})
