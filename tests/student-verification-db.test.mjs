// Student verification, enrolled-student knowledge access and conversation ownership,
// against a real Postgres (PGlite) with every migration applied. Nothing connects to Supabase.
import assert from 'node:assert/strict'
import { before, test } from 'node:test'

import { asRole, migratedDb } from './support/migrated-db.mjs'

const admin = '00000000-0000-4000-8000-00000000a001'
const student = '00000000-0000-4000-8000-00000000a002'
const other = '00000000-0000-4000-8000-00000000a003'
const visitor = '00000000-0000-4000-8000-00000000a004'

let db
let restrictedId

const as = (userId, sql, params = []) => asRole(db, 'authenticated', () => db.query(sql, params), { userId })
const asAnon = (sql, params = []) => asRole(db, 'anon', () => db.query(sql, params))
const request = (userId, email, sid) => as(userId, 'select status from public.request_student_verification($1, $2)', [email, sid])
const review = (userId, target, decision, reason = null, expires = null) =>
  as(userId, 'select status from public.review_student_verification($1, $2, $3, $4)', [target, decision, reason, expires])
const status = async (userId) => (await db.query('select status from public.student_verifications where user_id = $1', [userId])).rows[0]?.status ?? null
const visibleSections = async (userId) => (await as(userId, "select title from public.guidelines where title like 'Test %' order by title")).rows.map((r) => r.title)
const searchTitles = async (userId) => (await as(userId, "select title from public.search_knowledge('enrollment procedure', 10)")).rows.map((r) => r.title).sort()

before(async () => {
  db = await migratedDb()
  const users = [[admin, 'admin'], [student, 'user'], [other, 'user'], [visitor, 'user']]
  for (const [id] of users) await db.query("insert into auth.users (id, email) values ($1::uuid, $1::text || '@example.test')", [id])
  for (const [id, role] of users) {
    await db.query(
      "insert into public.profiles (id, email, full_name, role) values ($1::uuid, $1::text || '@example.test', 'Test', $2) on conflict (id) do update set role = excluded.role",
      [id, role],
    )
  }
  const { rows: [category] } = await db.query('select id from public.guideline_categories order by sort_order limit 1')
  const section = async (title, visibility) =>
    (await db.query(
      "insert into public.guidelines (title, slug, content, status, visibility, category_id) values ($1, $2, 'Enrollment procedure for the semester', 'published', $3, $4) returning id",
      [title, title.toLowerCase().replaceAll(' ', '-'), visibility, category.id],
    )).rows[0].id
  await section('Test Public Enrollment', 'public')
  restrictedId = await section('Test Enrolled Enrollment', 'authenticated')
})

test('a signed-in user who is not verified sees only public knowledge', async () => {
  assert.deepEqual(await visibleSections(visitor), ['Test Public Enrollment'])
  assert.deepEqual(await searchTitles(visitor), ['Test Public Enrollment'])
  const direct = await as(visitor, 'select id from public.guidelines where id = $1', [restrictedId])
  assert.equal(direct.rows.length, 0, 'guessing a restricted section id returns nothing')
})

test('guests see only public knowledge', async () => {
  const { rows } = await asAnon("select title from public.guidelines where title like 'Test %'")
  assert.deepEqual(rows.map((r) => r.title), ['Test Public Enrollment'])
})

test('submitting a request leaves the user pending, without restricted access', async () => {
  assert.deepEqual((await request(student, ' Juan@School.EDU.ph ', 'abc-123')).rows, [{ status: 'pending' }])
  const { rows: [row] } = await db.query('select school_email, student_id from public.student_verifications where user_id = $1', [student])
  assert.deepEqual(row, { school_email: 'juan@school.edu.ph', student_id: 'ABC-123' })
  assert.deepEqual(await visibleSections(student), ['Test Public Enrollment'])
  await assert.rejects(request(student, 'juan@school.edu.ph', 'ABC-123'), /already pending/)
})

test('users cannot change verification status themselves', async () => {
  await assert.rejects(as(student, "update public.student_verifications set status = 'verified' where user_id = $1", [student]), /permission denied/)
  await assert.rejects(as(student, "insert into public.student_verifications (user_id, student_id, status) values ($1, 'X-1', 'verified')", [visitor]), /permission denied/)
  await assert.rejects(review(student, student, 'verified'), /Only administrators/)
  assert.equal(await status(student), 'pending')
})

test('another account cannot claim identifiers that are pending or verified', async () => {
  await assert.rejects(request(other, 'someone@else.test', 'ABC-123'), /already linked to another account/)
  await assert.rejects(request(other, 'JUAN@school.edu.ph', null), /already linked to another account/)
})

test('validation rejects empty and malformed identifiers', async () => {
  await assert.rejects(request(visitor, '  ', null), /school email or your student ID/)
  await assert.rejects(request(visitor, 'not-an-email', null), /valid school email/)
  await assert.rejects(request(visitor, null, 'id with spaces'), /letters, numbers and dashes/)
})

test('users read only their own verification record', async () => {
  const { rows } = await as(other, 'select user_id from public.student_verifications')
  assert.equal(rows.length, 0)
  assert.equal((await as(admin, 'select user_id from public.student_verifications')).rows.length, 1)
})

test('an admin approval grants enrolled-student knowledge; guests still see public only', async () => {
  assert.deepEqual((await review(admin, student, 'verified')).rows, [{ status: 'verified' }])
  const { rows: [row] } = await db.query('select reviewed_by, verified_at is not null as verified from public.student_verifications where user_id = $1', [student])
  assert.deepEqual(row, { reviewed_by: admin, verified: true })
  assert.deepEqual(await visibleSections(student), ['Test Enrolled Enrollment', 'Test Public Enrollment'])
  assert.deepEqual(await searchTitles(student), ['Test Enrolled Enrollment', 'Test Public Enrollment'])
  assert.deepEqual(await visibleSections(visitor), ['Test Public Enrollment'])
})

test('changing verified identifiers requires verification again', async () => {
  assert.deepEqual((await request(student, 'juan@school.edu.ph', 'ABC-999')).rows, [{ status: 'pending' }])
  assert.deepEqual(await visibleSections(student), ['Test Public Enrollment'])
  await review(admin, student, 'verified')
})

test('revoking removes access at once, and the user may request again', async () => {
  assert.deepEqual((await review(admin, student, 'revoked', 'No longer enrolled')).rows, [{ status: 'revoked' }])
  assert.deepEqual(await visibleSections(student), ['Test Public Enrollment'])
  await assert.rejects(review(admin, student, 'verified'), /can no longer be verified/)
  assert.deepEqual((await request(student, 'juan@school.edu.ph', 'ABC-999')).rows, [{ status: 'pending' }])
})

test('rejection records the reason; the user can correct and resubmit', async () => {
  await review(admin, student, 'rejected', 'Student ID not found')
  const { rows: [row] } = await db.query('select status, rejection_reason from public.student_verifications where user_id = $1', [student])
  assert.deepEqual(row, { status: 'rejected', rejection_reason: 'Student ID not found' })
  assert.deepEqual(await visibleSections(student), ['Test Public Enrollment'])
  assert.deepEqual((await request(student, 'juan@school.edu.ph', 'ABC-1000')).rows, [{ status: 'pending' }])
})

test('an expired verification no longer grants access', async () => {
  await review(admin, student, 'verified', null, new Date(Date.now() + 60_000).toISOString())
  assert.equal((await visibleSections(student)).length, 2)
  await db.query("update public.student_verifications set expires_at = now() - interval '1 minute' where user_id = $1", [student])
  assert.deepEqual(await visibleSections(student), ['Test Public Enrollment'])
})

test('a deactivated verified account loses access', async () => {
  await db.query('update public.student_verifications set expires_at = null where user_id = $1', [student])
  assert.equal((await visibleSections(student)).length, 2)
  await db.query('update public.profiles set deactivated_at = now() where id = $1', [student])
  assert.deepEqual(await visibleSections(student), ['Test Public Enrollment'])
  await db.query('update public.profiles set deactivated_at = null where id = $1', [student])
})

test('users can pin and rename only their own conversations', async () => {
  const { rows: [conv] } = await as(student, "insert into public.conversations (user_id, title) values ($1, 'Mine') returning id", [student])
  const pinned = await as(other, 'update public.conversations set pinned_at = now(), title = $2 where id = $1 returning id', [conv.id, 'Hijacked'])
  assert.equal(pinned.rows.length, 0, "another user's update matches nothing")
  assert.equal((await as(other, 'select id from public.conversations where id = $1', [conv.id])).rows.length, 0)
  const own = await as(student, 'update public.conversations set pinned_at = now() where id = $1 returning pinned_at is not null as pinned', [conv.id])
  assert.deepEqual(own.rows, [{ pinned: true }])
  const { rows: [row] } = await db.query('select title from public.conversations where id = $1', [conv.id])
  assert.equal(row.title, 'Mine')
})

test('renaming or pinning does not move a conversation up; a new message does', async () => {
  const { rows: [conv] } = await db.query("insert into public.conversations (user_id, title, updated_at) values ($1, 'Old', now() - interval '1 day') returning id, updated_at", [student])
  await as(student, "update public.conversations set title = 'Renamed', pinned_at = now() where id = $1", [conv.id])
  const { rows: [after] } = await db.query('select updated_at from public.conversations where id = $1', [conv.id])
  assert.equal(after.updated_at.getTime(), conv.updated_at.getTime())
  await db.query("insert into public.messages (conversation_id, role, content) values ($1, 'user', 'Hello')", [conv.id])
  const { rows: [touched] } = await db.query('select updated_at from public.conversations where id = $1', [conv.id])
  assert.ok(touched.updated_at > conv.updated_at)
})

test('new sources default to restricted until an admin marks them public', async () => {
  const { rows: [doc] } = await db.query(
    "insert into public.documents (title, status, mime_type, file_path, file_name, file_size) values ('Test Default', 'ready', 'text/plain', 'x.txt', 'x.txt', 1) returning visibility",
  )
  assert.equal(doc.visibility, 'authenticated')
})
