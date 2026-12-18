// Public knowledge access on an isolated Postgres (PGlite, all migrations applied), and the
// manual, reversible publication script (supabase/manual/publish_reviewed_knowledge.sql).
// Anonymous visitors read only Published, public information; restricted and unpublished
// information stays hidden until an approved source is moved, and the rollback hides it again.
// Synthetic fixtures only; nothing connects to Supabase.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { after, before, test } from 'node:test'
import { asRole, migratedDb } from './support/migrated-db.mjs'

const PUBLISH = fs.readFileSync(new URL('../supabase/manual/publish_reviewed_knowledge.sql', import.meta.url), 'utf8')
const ROLLBACK = fs.readFileSync(new URL('../supabase/manual/publish_reviewed_knowledge.rollback.sql', import.meta.url), 'utf8')

// The live collection ids the scripts name.
const ENROLLED = 'a959030e-4ae3-46f6-85e0-13d8d70a4c2b'
const PUBLIC = '2ab43341-83df-46e2-b399-732faad6be6d'
const admin = '00000000-0000-4000-8000-0000000cb001'

let db
let ids = 0
let categoryId
const uuid = () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`
const as = (userId, sql, params = []) => asRole(db, 'authenticated', () => db.query(sql, params), { userId })
const anonRows = async (sql, params = []) => (await asRole(db, 'anon', () => db.query(sql, params))).rows

/** The script with only `titles` uncommented in its approved list. */
function approve(script, titles) {
  return titles.reduce((sql, title) => {
    const line = `  -- '${title}',`
    assert.ok(sql.includes(line), `the script lists ${title}`)
    return sql.replace(line, `  '${title}',`)
  }, script)
}

async function source(title, collectionId) {
  const id = uuid()
  await as(admin,
    "insert into public.documents (id, title, status, visibility, collection_id, mime_type, file_path, file_name, file_size) values ($1, $2, 'ready', 'authenticated', $3, 'text/plain', $4, 'source.txt', 10)",
    [id, title, collectionId, `test/${id}.txt`])
  return id
}

async function section(title, content, sourceId, status = 'published') {
  const id = uuid()
  await as(admin,
    "insert into public.guidelines (id, title, slug, content, source_document_id, status, visibility, category_id) values ($1, $2, $3, $4, $5, $6, 'authenticated', $7)",
    [id, title, `test-${id}`, content, sourceId, status, categoryId])
  return id
}

const anonSections = async () => (await anonRows('select title from public.guidelines order by title')).map((r) => r.title)
const anonSearch = async (q) => (await anonRows('select title from public.search_knowledge($1, 10)', [q])).map((r) => r.title)

let grading, conduct, admission
before(async () => {
  db = await migratedDb()
  await db.query("insert into auth.users (id, email) values ($1::uuid, 'admin@example.test')", [admin])
  await db.query("insert into public.profiles (id, email, full_name, role) values ($1::uuid, 'admin@example.test', 'Admin', 'admin') on conflict (id) do update set role = 'admin'", [admin])
  categoryId = (await db.query('select id from public.guideline_categories order by sort_order limit 1')).rows[0].id
  await as(admin, "insert into public.knowledge_collections (id, name, access_area) values ($1, 'General University Information', 'public')", [PUBLIC])
  await as(admin, "insert into public.knowledge_collections (id, name, access_area) values ($1, 'Enrolled Student Information', 'authenticated')", [ENROLLED])

  admission = await source('Admission and Application', PUBLIC)
  await section('How do I apply for admission?', 'Submit the admission form at the Admissions Office.', admission)
  await section('Draft admission note', 'Unreviewed admission draft text.', admission, 'draft')

  grading = await source('Grading System and Academic Honors', ENROLLED)
  await section("What are the requirements for the Dean's List?", 'A general weighted average of 1.75 with no grade below 2.0.', grading)
  await section('Unpublished honors draft', 'Draft honors wording still under review.', grading, 'draft')

  conduct = await source('Student Conduct and Disciplinary Policies', ENROLLED)
  await section('How are disciplinary offenses classified?', 'Offenses are classified as minor or major.', conduct)
})

after(async () => { await db?.close() })

test('an anonymous visitor reads published public information only', async () => {
  assert.deepEqual(await anonSections(), ['How do I apply for admission?'])
  assert.deepEqual(await anonSearch('admission form'), ['How do I apply for admission?'])
  assert.deepEqual(await anonSearch('weighted average'), [], 'restricted information is not retrievable')
  assert.deepEqual(await anonSearch('disciplinary offenses'), [])
  assert.deepEqual(await anonSearch('unreviewed'), [], 'drafts are never retrievable')
})

test('an anonymous visitor cannot write knowledge', async () => {
  await assert.rejects(anonRows("update public.documents set collection_id = $1 where id = $2 returning id", [PUBLIC, grading]).then((rows) => {
    if (!rows.length) throw new Error('no row visible to update')
  }))
  const still = (await db.query('select collection_id, visibility from public.documents where id = $1', [grading])).rows[0]
  assert.equal(still.collection_id, ENROLLED)
  assert.equal(still.visibility, 'authenticated')
})

test('the publication script with nothing approved changes nothing', async () => {
  await db.exec(PUBLISH)
  assert.deepEqual(await anonSections(), ['How do I apply for admission?'])
  const restricted = (await db.query("select count(*)::int as n from public.documents where visibility = 'authenticated'")).rows[0].n
  assert.equal(restricted, 2)
})

test('publishing an approved source makes only its published sections public; the rollback restores it', async () => {
  const before = (await db.query('select count(*)::int as n from public.guidelines')).rows[0].n
  await db.exec(approve(PUBLISH, ['Grading System and Academic Honors']))

  assert.deepEqual(await anonSections(), ["How do I apply for admission?", "What are the requirements for the Dean's List?"])
  assert.deepEqual(await anonSearch('weighted average'), ["What are the requirements for the Dean's List?"])
  assert.deepEqual(await anonSearch('wording'), [], 'a draft stays a draft after the move')
  assert.deepEqual(await anonSearch('disciplinary offenses'), [], 'sources that were not approved stay restricted')
  const moved = (await db.query('select collection_id, visibility from public.documents where id = $1', [grading])).rows[0]
  assert.deepEqual(moved, { collection_id: PUBLIC, visibility: 'public' })
  assert.equal((await db.query('select count(*)::int as n from public.guidelines')).rows[0].n, before, 'nothing is deleted or copied')

  await db.exec(approve(ROLLBACK, ['Grading System and Academic Honors']))
  assert.deepEqual(await anonSections(), ['How do I apply for admission?'])
  assert.deepEqual(await anonSearch('weighted average'), [])
  const restored = (await db.query('select collection_id, visibility from public.documents where id = $1', [grading])).rows[0]
  assert.deepEqual(restored, { collection_id: ENROLLED, visibility: 'authenticated' })
  const sectionAccess = (await db.query('select distinct visibility from public.guidelines where source_document_id = $1', [grading])).rows
  assert.deepEqual(sectionAccess, [{ visibility: 'authenticated' }], 'sections follow their source back')
})

test('the rollback never moves the public collection’s own sources', async () => {
  // Admission and Application is not in the rollback list at all.
  assert.ok(!ROLLBACK.includes('Admission and Application'))
  await db.exec(approve(ROLLBACK, ['Grading System and Academic Honors', 'Student Conduct and Disciplinary Policies']))
  const admissionRow = (await db.query('select collection_id, visibility from public.documents where id = $1', [admission])).rows[0]
  assert.deepEqual(admissionRow, { collection_id: PUBLIC, visibility: 'public' })
})
