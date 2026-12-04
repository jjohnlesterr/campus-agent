import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import ts from 'typescript'

const require = createRequire(import.meta.url)
function load(file, mocks = {}) {
  const code = ts.transpileModule(fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const loadedModule = { exports: {} }
  new Function('module', 'exports', 'require', code)(loadedModule, loadedModule.exports, id => id in mocks ? mocks[id] : require(id))
  return loadedModule.exports
}
const id = '00000000-0000-4000-8000-000000000001'
const old = `academic-year/${id}/00000000-0000-4000-8000-000000000002.png`
const next = `academic-year/${id}/00000000-0000-4000-8000-000000000003.png`
function setup({ valid = true, failSave = false, admin = true, embeddings = false, embeddingFailure = false } = {}) {
  let path = old
  const removed = [], writes = [], saves = []
  let calendar = { id, label: '2026-2027', active: true, archived: false, published: false, content: '', revision: 0, indexed_chunks: 0, embedded_chunks: 0, updated_at: '2026-11-30T00:00:00Z' }
  const file = new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])])
  const db = {
    from: () => ({
      select: () => { const query = { eq: () => query, single: async () => ({ data: { ...calendar, image_path: path } }) }; return query },
      update: value => ({ eq: async () => { writes.push(value); if (failSave) return { error: { message: 'failed' } }; path = value.image_path; return { error: null } } }),
    }),
    rpc: async (name, args) => {
      assert.equal(name, 'save_academic_calendar')
      saves.push(args)
      if (failSave) return { error: { message: 'Calendar changed. Refresh before saving.' } }
      calendar = { ...calendar, content: args.original_text, published: args.publish, revision: calendar.revision + 1 }
      return { error: null }
    },
    storage: { from: () => ({ download: async () => ({ data: file }), remove: async files => { removed.push(...files); return { error: null } } }) },
  }
  const actions = load('app/admin/academic-year/actions.ts', {
    'next/cache': { revalidatePath() {} },
    '@/lib/auth': { requireAdmin: async () => { if (!admin) throw Error('unauthorized'); return { id } } },
    '@/lib/academic-year': load('lib/academic-year.ts'),
    '@/lib/rag/embeddings': {
      embeddingsAvailable: () => embeddings,
      embedTexts: async texts => { if (embeddingFailure) throw Error('provider unavailable'); return texts.map(() => [1]) },
      toVectorLiteral: vector => JSON.stringify(vector),
    },
    '@/lib/supabase/server': { createClient: async () => db },
    '@/lib/sources': { IMAGE_TYPES: ['image/png', 'image/jpeg', 'image/webp'], detectMimeType: () => valid ? 'image/png' : null },
  })
  return { actions, removed, writes, saves, path: () => path, file }
}
test('calendar image replacement saves verified file before deleting previous image', async () => {
  const s = setup()
  assert.equal((await s.actions.setCalendarImage(id, { filePath: next, fileSize: s.file.size })).ok, true)
  assert.equal(s.path(), next)
  assert.deepEqual(s.removed, [old])
  assert.equal((await s.actions.removeCalendarImage(id)).ok, true)
  assert.equal(s.path(), null)
  assert.deepEqual(s.removed, [old, next])
})
test('invalid image bytes and save errors keep existing calendar image', async () => {
  for (const option of [{ valid: false }, { failSave: true }]) {
    const s = setup(option)
    assert.equal((await s.actions.setCalendarImage(id, { filePath: next, fileSize: s.file.size })).ok, false)
    assert.equal(s.path(), old)
    assert.deepEqual(s.removed, [next])
  }
})
test('image cleanup cannot remove the referenced image or another module file', async () => {
  const s = setup()
  await s.actions.discardCalendarUpload(id, old)
  await s.actions.discardCalendarUpload(id, 'campus-map/00000000-0000-4000-8000-000000000002.png')
  assert.deepEqual(s.removed, [])
  await s.actions.discardCalendarUpload(id, next)
  assert.deepEqual(s.removed, [next])
})
test('calendar writes require administrator authorization', async () => {
  const s = setup({ admin: false })
  await assert.rejects(s.actions.setCalendarImage(id, { filePath: next, fileSize: 8 }), /unauthorized/)
  await assert.rejects(s.actions.removeCalendarImage(id), /unauthorized/)
  await assert.rejects(s.actions.saveCalendar({ id, revision: 0, content: 'Calendar' }), /unauthorized/)
  assert.deepEqual(s.writes, [])
})

test('one Save Changes call preserves full text and automatically publishes and indexes it', async () => {
  const s = setup({ embeddings: true })
  const content = 'Academic Year 2027-2028\n\n# First Semester\n## August 2027\n- August 12: Registration closes\n\n1. Keep this list.'
  const result = await s.actions.saveCalendar({ id, revision: 0, content })
  assert.equal(result.ok, true)
  assert.equal(result.calendar.content, content)
  assert.equal(result.calendar.revision, 1)
  assert.equal(result.calendar.published, true)
  assert.ok(result.calendar.indexed_chunks > 0)
  assert.equal(result.calendar.embedded_chunks, result.calendar.indexed_chunks)
  assert.equal(s.saves[0].original_text, content)
  assert.equal(s.saves[0].publish, true)
  assert.match(s.saves[0].chunks[0].content, /Academic Year 2027-2028/)
  assert.doesNotMatch(s.saves[0].chunks[0].content, /Academic Year 2026-2027/)
})

test('clearing the editor saves empty content and removes old searchable chunks', async () => {
  const s = setup()
  const result = await s.actions.saveCalendar({ id, revision: 0, content: '' })
  assert.equal(result.ok, true)
  assert.equal(result.calendar.published, false)
  assert.equal(result.calendar.indexed_chunks, 0)
  assert.equal(s.saves[0].publish, false)
  assert.deepEqual(s.saves[0].chunks, [])
})

test('an embeddings failure still saves the calendar text for keyword search; revision conflicts surface an error', async () => {
  const embedding = setup({ embeddings: true, embeddingFailure: true })
  const saved = await embedding.actions.saveCalendar({ id, revision: 0, content: 'August 12: Registration closes' })
  assert.equal(saved.ok, true)
  assert.equal(saved.calendar.embedded_chunks, 0)
  assert.ok(saved.calendar.indexed_chunks > 0)
  assert.equal(embedding.saves.length, 1)
  assert.ok(embedding.saves[0].chunks.every(c => c.embedding === null))
  const conflict = setup({ failSave: true })
  const result = await conflict.actions.saveCalendar({ id, revision: 0, content: 'August 12: Registration closes' })
  assert.equal(result.ok, false)
  assert.match(result.error, /Calendar changed/)
})
