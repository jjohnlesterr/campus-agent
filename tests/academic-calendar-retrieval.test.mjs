import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import ts from 'typescript'

const require = createRequire(import.meta.url)
function load(file, mocks = {}) {
  const code = ts.transpileModule(fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const loaded = { exports: {} }
  new Function('module', 'exports', 'require', code)(loaded, loaded.exports, id => id in mocks ? mocks[id] : require(id))
  return loaded.exports
}
const years = [
  { label: '2026-2027', content: 'Academic Year 2027-2028\nFirst Semester\nAugust 12: Registration closes', active: true, archived: false, image_path: 'current.png' },
  { label: '2024-2025', content: 'Academic Year 2026-2027\nAugust 8: Registration closes', active: false, archived: true, image_path: 'historic.png' },
]
function setup() {
  const requests = []
  const db = {
    from(table) {
      assert.equal(table, 'academic_years')
      const filters = []
      const execute = () => years.filter(year => filters.every(([key, value]) => key === 'published' || year[key] === value))
      const query = {
        select: () => query,
        eq: (key, value) => { filters.push([key, value]); return query },
        order: () => query,
        maybeSingle: async () => ({ data: execute()[0] ?? null, error: null }),
        then: (resolve, reject) => Promise.resolve({ data: execute(), error: null }).then(resolve, reject),
      }
      return query
    },
    async rpc(name, args) {
      assert.equal(name, 'search_academic_calendar')
      requests.push(args)
      const year = args.requested_year ? years.find(year => year.label === args.requested_year) : years.find(year => year.active)
      return { data: year ? [{ chunk_id: 'chunk', label: year.label, content: year.content, section: 'First Semester', rank: 1 }] : [], error: null }
    },
  }
  const rag = load('lib/rag/academic-calendar.ts', {
    'server-only': {},
    '@/lib/academic-year': load('lib/academic-year.ts'),
    '@/lib/ai/query-expansion': { expandQuery: text => text },
    '@/lib/rag/embeddings': { embeddingsAvailable: () => false },
    '@/lib/supabase/server': { createClient: async () => db },
  })
  return { rag, db, requests }
}

test('saved text supplies year context and citations without a separate year form', async () => {
  const s = setup()
  const passages = await s.rag.academicCalendarPassages('When does registration close?')
  assert.equal(s.requests[0].requested_year, null)
  assert.equal(passages[0].documentTitle, 'Academic Calendar 2027-2028')
  assert.match(passages[0].sourceLabel, /2027-2028/)
  assert.match(passages[0].content, /August 12/)
})
test('explicit and previous year questions map text years to existing records without rewriting history', async () => {
  const s = setup()
  await s.rag.academicCalendarPassages('When does registration close in 2027-2028?')
  assert.equal(s.requests[0].requested_year, '2026-2027')
  const previous = await s.rag.academicCalendarPassages('When did registration close last academic year?')
  assert.equal(s.requests[1].requested_year, '2024-2025')
  assert.equal(previous[0].documentTitle, 'Academic Calendar 2026-2027')
  assert.deepEqual(await s.rag.academicCalendarPassages('When did registration close in 2020-2021?'), [])
  assert.equal(s.requests.length, 2)
})
test('explicit image requests can resolve the text year while schedule passages remain textual', async () => {
  const s = setup()
  const image = await s.rag.publishedCalendarForQuestion('Show the academic calendar for 2027-2028', s.db)
  assert.equal(image.image_path, 'current.png')
  const passages = await s.rag.academicCalendarPassages('When does registration close?')
  assert.equal(passages[0].image_path, undefined)
  assert.equal(passages[0].url, undefined)
})
