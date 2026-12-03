import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const source = ts.transpileModule(fs.readFileSync(new URL('../lib/academic-calendar.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
function setup(seed = [], { failRead = false, admin = true } = {}) {
  const rows = structuredClone(seed), calls = []
  const db = {
    from(table) {
      assert.equal(table, 'academic_years', 'initialization never touches legacy sources')
      const filters = [], orders = []
      let operation = 'select', payload, options, limit = Infinity
      const execute = async () => {
        calls.push(operation)
        if (failRead) return { data: null, error: { message: 'unavailable' } }
        if (operation === 'upsert') {
          assert.equal(options.ignoreDuplicates, true)
          if (!rows.some(row => row.label === payload.label)) rows.push({ id: 'default', active: false, archived: false, content: '', image_path: null, ...payload })
          return { data: null, error: null }
        }
        let selected = rows.filter(row => filters.every(([key, value]) => row[key] === value))
        if (operation === 'update') { selected.forEach(row => Object.assign(row, payload)); return { error: null } }
        selected.sort((a, b) => { for (const [key, ascending] of orders) { if (a[key] !== b[key]) return (a[key] < b[key] ? -1 : 1) * (ascending ? 1 : -1) }; return 0 })
        return { data: structuredClone(selected.slice(0, limit)[0] ?? null), error: null }
      }
      const query = {
        select: () => query,
        eq: (key, value) => { filters.push([key, value]); return query },
        order: (key, { ascending }) => { orders.push([key, ascending]); return query },
        limit: value => { limit = value; return query },
        upsert: (value, config) => { operation = 'upsert'; payload = value; options = config; return query },
        update: value => { operation = 'update'; payload = value; return query },
        maybeSingle: execute, single: execute,
        then: (resolve, reject) => execute().then(resolve, reject),
      }
      return query
    },
    async rpc(name, { year_id }) {
      assert.equal(name, 'set_active_academic_year')
      calls.push(name)
      rows.forEach(row => { row.active = row.id === year_id })
      return { error: null }
    },
  }
  const loaded = { exports: {} }
  new Function('module', 'exports', 'require', source)(loaded, loaded.exports, name => ({
    'server-only': {},
    '@/lib/auth': { requireAdmin: async () => { if (!admin) throw Error('unauthorized') } },
    '@/lib/supabase/server': { createClient: async () => db },
  })[name] ?? require(name))
  return { get: () => loaded.exports.getDefaultAcademicCalendar(), rows, calls }
}

test('first visit initializes one default record and subsequent visits reuse it', async () => {
  const s = setup()
  const [first, concurrent] = await Promise.all([s.get(), s.get()])
  assert.equal(first.id, concurrent.id)
  assert.equal((await s.get()).id, first.id)
  assert.equal(s.rows.length, 1)
  assert.equal(s.rows[0].active, true)
})
test('existing active calendar and historical records are preserved without writes', async () => {
  const seed = [{ id: 'old', label: '2024-2025', active: false, archived: true, content: 'Historic content' }, { id: 'current', label: '2025-2026', active: true, archived: false, content: 'Saved calendar', image_path: 'existing.png' }]
  const s = setup(seed)
  assert.equal((await s.get()).id, 'current')
  assert.deepEqual(s.rows, seed)
  assert.deepEqual(s.calls, ['select'])
})
test('an existing calendar is automatically reused when none is active', async () => {
  const s = setup([{ id: 'previous', label: '2024-2025', active: false, archived: true, content: 'Keep historical text' }, { id: 'current', label: '2025-2026', active: false, archived: false, content: 'Keep current text', image_path: 'existing.png' }])
  assert.equal((await s.get()).id, 'current')
  assert.equal(s.rows.length, 2)
  assert.equal(s.rows[0].content, 'Keep historical text')
  assert.equal(s.rows[0].archived, true)
  assert.equal(s.rows[1].image_path, 'existing.png')
})
test('initialization failures do not pretend there is no existing calendar or create over it', async () => {
  const s = setup([], { failRead: true })
  await assert.rejects(s.get(), /could not be loaded/)
  assert.deepEqual(s.rows, [])
  assert.ok(!s.calls.includes('upsert'))
  await assert.rejects(setup([], { admin: false }).get(), /unauthorized/)
})

test('initialization preserves archived calendars even if their label matches the default year', async () => {
  const year = new Date().getFullYear()
  const historic = { id: 'history', label: `${year}-${year + 1}`, active: false, archived: true, content: 'Preserved historical calendar', image_path: 'historic.png' }
  const s = setup([historic])
  const current = await s.get()
  assert.notEqual(current.id, historic.id)
  assert.equal(current.active, true)
  assert.deepEqual(s.rows[0], historic)
})
