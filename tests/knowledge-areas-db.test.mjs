// Knowledge areas (20261205090000_knowledge_areas.sql) on an isolated Postgres (PGlite, all
// migrations applied). Collections belong to Visitor Information (public) or Enrolled
// Student Information (authenticated); sources, sections and chunks inherit the area, and
// restricted content enters Visitor Information only through a confirmed admin action.
// Synthetic fixtures only; nothing connects to Supabase.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { after, before, test } from 'node:test'
import { asRole, migratedDb } from './support/migrated-db.mjs'

const MIGRATION = '20261205090000_knowledge_areas.sql'
const ROLLBACK = new URL(`../supabase/rollbacks/${MIGRATION.replace('.sql', '.down.sql')}`, import.meta.url)

const admin = '00000000-0000-4000-8000-0000000ca001'
const verified = '00000000-0000-4000-8000-0000000ca002'
const unverified = '00000000-0000-4000-8000-0000000ca003'
const pending = '00000000-0000-4000-8000-0000000ca004'
const rejected = '00000000-0000-4000-8000-0000000ca005'
const revoked = '00000000-0000-4000-8000-0000000ca006'

let db
let ids = 0
let categoryId
const uuid = () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`
const as = (userId, sql, params = []) => asRole(db, 'authenticated', () => db.query(sql, params), { userId })
const asAnon = (sql, params = []) => asRole(db, 'anon', () => db.query(sql, params))
const one = async (sql, params) => (await db.query(sql, params)).rows[0]

async function collection(name, area) {
  return (await as(admin, 'insert into public.knowledge_collections (name, access_area) values ($1, $2) returning id', [name, area])).rows[0].id
}

/** A legacy (unclassified) collection, as it existed before the migration. */
async function legacyCollection(name) {
  await db.exec('alter table public.knowledge_collections disable trigger enforce_area')
  try {
    return (await db.query('insert into public.knowledge_collections (name) values ($1) returning id', [name])).rows[0].id
  } finally {
    await db.exec('alter table public.knowledge_collections enable trigger enforce_area')
  }
}

/** An uploaded source, written by the admin like the upload action does (restricted by default). */
async function source(title, collectionId, visibility = 'authenticated') {
  const id = uuid()
  await as(admin,
    "insert into public.documents (id, title, status, visibility, collection_id, mime_type, file_path, file_name, file_size) values ($1, $2, 'ready', $3, $4, 'text/plain', $5, 'source.txt', 10)",
    [id, title, visibility, collectionId, `test/${id}.txt`])
  return id
}

async function section(title, content, { sourceId = null, collectionId = null, visibility = 'authenticated' } = {}) {
  const id = uuid()
  await as(admin,
    "insert into public.guidelines (id, title, slug, content, source_document_id, collection_id, status, visibility, category_id) values ($1, $2, $3, $4, $5, $6, 'published', $7, $8)",
    [id, title, `test-${id}`, content, sourceId, collectionId, visibility, categoryId])
  return id
}

const visibilityOf = async (table, id) => (await one(`select visibility from public.${table} where id = $1`, [id])).visibility
const searchIds = async (query, userId) => {
  const run = async () => (await db.query('select section_id from public.search_knowledge($1, 10)', [query])).rows.map((r) => r.section_id)
  return userId === undefined ? asRole(db, 'anon', run) : asRole(db, 'authenticated', run, { userId })
}

before(async () => {
  db = await migratedDb()
  const users = [[admin, 'admin'], [verified, 'user'], [unverified, 'user'], [pending, 'user'], [rejected, 'user'], [revoked, 'user']]
  for (const [id, role] of users) {
    await db.query("insert into auth.users (id, email) values ($1::uuid, $1::text || '@example.test')", [id])
    await db.query(
      "insert into public.profiles (id, email, full_name, role) values ($1::uuid, $1::text || '@example.test', 'Test', $2) on conflict (id) do update set role = excluded.role",
      [id, role])
  }
  for (const [id, status] of [[verified, 'verified'], [pending, 'pending'], [rejected, 'rejected'], [revoked, 'revoked']]) {
    await db.query(
      "insert into public.student_verifications (user_id, student_id, status, verified_at) values ($1::uuid, 'AREA-' || upper(substr($1::text, 33)), $2::public.verification_status, case when $2::text = 'verified' then now() end)",
      [id, status])
  }
  categoryId = (await one('select id from public.guideline_categories order by sort_order limit 1')).id
})

after(async () => { await db?.close() })

test('a new collection must belong to a knowledge area', async () => {
  await assert.rejects(as(admin, "insert into public.knowledge_collections (name) values ('No area')"), /Choose the knowledge area/)
  const visitorId = await collection('Area Admissions', 'public')
  assert.equal((await one('select access_area from public.knowledge_collections where id = $1', [visitorId])).access_area, 'public')
  await assert.rejects(as(admin, 'update public.knowledge_collections set access_area = null where id = $1', [visitorId]), /cannot be removed from its knowledge area/)
})

test('sources and their sections inherit the access of their collection’s area automatically', async () => {
  const visitorId = await collection('Area Visitor Guides', 'public')
  const enrolledId = await collection('Area Grading Policies', 'authenticated')
  // The upload action stores new sources as restricted; the area decides.
  const pub = await source('Visitor Source', visitorId, 'authenticated')
  const restricted = await source('Enrolled Source', enrolledId, 'public')
  assert.equal(await visibilityOf('documents', pub), 'public')
  assert.equal(await visibilityOf('documents', restricted), 'authenticated')
  // A section always has its source's access, whatever the writer passed.
  const s1 = await section('Area visitor section', 'Visitor omega text.', { sourceId: pub, visibility: 'authenticated' })
  const s2 = await section('Area enrolled section', 'Enrolled omega text.', { sourceId: restricted, visibility: 'public' })
  assert.equal(await visibilityOf('guidelines', s1), 'public')
  assert.equal(await visibilityOf('guidelines', s2), 'authenticated')
  // A manual entry in a classified collection has the area's access.
  const manual = await section('Area manual entry', 'Manual omega text.', { collectionId: enrolledId, visibility: 'public' })
  assert.equal(await visibilityOf('guidelines', manual), 'authenticated')
  // Changing a classified source's access directly is refused (it is set by the area).
  await assert.rejects(as(admin, "update public.documents set visibility = 'public' where id = $1", [restricted]), /set by its knowledge area/)
  await assert.rejects(as(admin, "update public.guidelines set visibility = 'public' where id = $1", [manual]), /set by its knowledge area/)
  assert.equal(await visibilityOf('guidelines', s2), 'authenticated')
})

test('restricted information is retrieved only by verified students and admins', async () => {
  const enrolledId = await collection('Area Academic Standing', 'authenticated')
  const visitorId = await collection('Area Enrollment Steps', 'public')
  const secret = await section('Zeta probation rules', 'Zeta probation applies below the required average.', { sourceId: await source('Zeta Policy', enrolledId) })
  const open = await section('Zeta enrollment steps', 'Zeta enrollment opens in June.', { sourceId: await source('Zeta Guide', visitorId) })

  assert.ok(!(await searchIds('zeta probation')).includes(secret))
  for (const user of [unverified, pending, rejected, revoked]) {
    assert.ok(!(await searchIds('zeta probation', user)).includes(secret), `user ${user} must not retrieve restricted content`)
  }
  assert.ok((await searchIds('zeta probation', verified)).includes(secret))
  assert.ok((await searchIds('zeta probation', admin)).includes(secret))
  assert.ok((await searchIds('zeta enrollment')).includes(open))
  assert.ok((await searchIds('zeta enrollment', unverified)).includes(open))
})

test('direct reads of restricted sources, sections and chunks are blocked for guests and unverified users', async () => {
  const enrolledId = await collection('Area Direct Access', 'authenticated')
  const doc = await source('Eta Restricted Source', enrolledId)
  const sec = await section('Eta restricted section', 'Eta text.', { sourceId: doc })
  await db.query("insert into public.document_chunks (document_id, chunk_index, content) values ($1, 0, 'Eta chunk text.')", [doc])
  for (const read of [asAnon, (sql, p) => as(unverified, sql, p), (sql, p) => as(revoked, sql, p)]) {
    assert.equal((await read('select id from public.documents where id = $1', [doc])).rows.length, 0)
    assert.equal((await read('select id from public.guidelines where id = $1', [sec])).rows.length, 0)
    assert.equal((await read('select id from public.document_chunks where document_id = $1', [doc])).rows.length, 0)
  }
  assert.equal((await as(verified, 'select id from public.documents where id = $1', [doc])).rows.length, 1)
  assert.equal((await as(verified, 'select id from public.document_chunks where document_id = $1', [doc])).rows.length, 1)
})

test('moving restricted content into Visitor Information needs a confirmed admin action', async () => {
  const enrolledId = await collection('Area Move From', 'authenticated')
  const visitorId = await collection('Area Move To', 'public')
  const doc = await source('Theta Restricted', enrolledId)
  const sec = await section('Theta section', 'Theta text.', { sourceId: doc })
  const note = (await db.query("insert into public.knowledge_notes (source_document_id, title, status, visibility) values ($1, 'Theta note', 'published', 'authenticated') returning id", [doc])).rows[0].id
  await db.query("insert into public.knowledge_chunks (note_id, chunk_index, content, note_title, source_document_id, visibility) values ($1, 0, 'Theta chunk.', 'Theta note', $2, 'authenticated')", [note, doc])

  await assert.rejects(as(admin, 'update public.documents set collection_id = $2 where id = $1', [doc, visitorId]), /must be confirmed/)
  await assert.rejects(as(admin, "select public.move_knowledge_item('source', $1, $2)", [doc, visitorId]), /must be confirmed/)
  await assert.rejects(as(verified, "select public.move_knowledge_item('source', $1, $2, true)", [doc, visitorId]), /Only administrators/)
  assert.equal(await visibilityOf('documents', doc), 'authenticated')

  await as(admin, "select public.move_knowledge_item('source', $1, $2, true)", [doc, visitorId])
  assert.equal((await one('select collection_id from public.documents where id = $1', [doc])).collection_id, visitorId)
  assert.equal(await visibilityOf('documents', doc), 'public')
  assert.equal(await visibilityOf('guidelines', sec), 'public')
  assert.equal((await one('select visibility from public.knowledge_chunks where source_document_id = $1', [doc])).visibility, 'public')
  // The confirmation does not outlive the action.
  const other = await source('Theta Second', enrolledId)
  await assert.rejects(as(admin, 'update public.documents set collection_id = $2 where id = $1', [other, visitorId]), /must be confirmed/)

  // Moving to Enrolled Student Information restricts immediately, without confirmation.
  await as(admin, "select public.move_knowledge_item('source', $1, $2)", [doc, enrolledId])
  assert.equal(await visibilityOf('documents', doc), 'authenticated')
  assert.equal(await visibilityOf('guidelines', sec), 'authenticated')
  assert.equal((await one('select visibility from public.knowledge_chunks where source_document_id = $1', [doc])).visibility, 'authenticated')
})

test('legacy collections stay unclassified until an admin assigns them; public needs confirmation', async () => {
  const legacy = await legacyCollection('Area Legacy Handbook')
  const doc = await source('Legacy Handbook Source', legacy, 'public')
  const sec = await section('Legacy handbook section', 'Iota text.', { sourceId: doc })
  // Unchanged behavior inside a legacy collection: nothing is reclassified automatically.
  assert.equal(await visibilityOf('documents', doc), 'public')
  assert.equal(await visibilityOf('guidelines', sec), 'public')
  await as(admin, "update public.knowledge_collections set name = 'Area Legacy Handbook (old)' where id = $1", [legacy])

  await assert.rejects(as(admin, "select public.set_knowledge_collection_area($1, 'public')", [legacy]), /must be confirmed/)
  await assert.rejects(as(verified, "select public.set_knowledge_collection_area($1, 'authenticated')", [legacy]), /Only administrators/)
  await as(admin, "select public.set_knowledge_collection_area($1, 'authenticated')", [legacy])
  assert.equal(await visibilityOf('documents', doc), 'authenticated')
  assert.equal(await visibilityOf('guidelines', sec), 'authenticated')
  await assert.rejects(as(admin, "update public.knowledge_collections set access_area = 'public' where id = $1", [legacy]), /must be confirmed/)
  await as(admin, "select public.set_knowledge_collection_area($1, 'public', true)", [legacy])
  assert.equal(await visibilityOf('guidelines', sec), 'public')
})

test('a moved source goes to the end of its new collection; a manual entry moves without copying', async () => {
  const from = await collection('Area Order From', 'authenticated')
  const to = await collection('Area Order To', 'authenticated')
  const first = await source('Order One', to)
  await db.query('update public.documents set sort_order = 4 where id = $1', [first])
  const a = await source('Order A', from)
  const b = await source('Order B', from)
  await as(admin, "select public.move_knowledge_item('source', $1, $2)", [a, to])
  await as(admin, "select public.move_knowledge_item('source', $1, $2)", [b, to])
  const { rows } = await db.query('select id, sort_order from public.documents where collection_id = $1 order by sort_order', [to])
  assert.deepEqual(rows.map((r) => [r.id, r.sort_order]), [[first, 4], [a, 5], [b, 6]])
  const entry = await section('Order manual entry', 'Order text.', { collectionId: from })
  await as(admin, "select public.move_knowledge_item('manual', $1, $2)", [entry, to])
  assert.equal((await one('select count(*)::int as n from public.guidelines where title = $1', ['Order manual entry'])).n, 1)
  assert.equal((await one('select collection_id from public.guidelines where id = $1', [entry])).collection_id, to)
  await assert.rejects(as(admin, "select public.move_knowledge_item('other', $1, $2)", [entry, to]), /Unknown item type/)
})

test('guests cannot call the knowledge area functions', async () => {
  const visitorId = await collection('Area Guest Probe', 'public')
  await assert.rejects(asAnon("select public.move_knowledge_item('source', gen_random_uuid(), $1, true)", [visitorId]), /permission denied/)
  await assert.rejects(asAnon("select public.set_knowledge_collection_area($1, 'public', true)", [visitorId]), /permission denied/)
})

test('the rollback removes the knowledge areas and keeps stored access values', async () => {
  const fresh = await migratedDb()
  try {
    await fresh.exec(fs.readFileSync(ROLLBACK, 'utf8'))
    const { rows } = await fresh.query("select 1 from information_schema.columns where table_name = 'knowledge_collections' and column_name = 'access_area'")
    assert.equal(rows.length, 0)
    const { rows: fns } = await fresh.query("select proname from pg_proc where proname in ('move_knowledge_item', 'set_knowledge_collection_area', 'enforce_source_area')")
    assert.equal(fns.length, 0)
  } finally {
    await fresh.close()
  }
})
