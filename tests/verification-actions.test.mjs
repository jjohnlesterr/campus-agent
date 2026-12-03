// Server actions for student verification and conversation management, with Supabase
// mocked: validation, admin-only reviews, ownership filters and error handling. The
// database rules themselves are tested against real Postgres in student-verification-db.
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

function load(relative, mocks = {}) {
  const filename = path.join(root, relative)
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  const loaded = { exports: {} }
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`, { filename })((id) => (id in mocks ? mocks[id] : nodeRequire(id)), loaded, loaded.exports)
  return loaded.exports
}

const format = load('lib/verification-format.ts')
const USER = '00000000-0000-4000-8000-0000000000aa'
const CONV = '00000000-0000-4000-8000-0000000000bb'

/** A Supabase client double that records queries and returns `result` for every call. */
function fakeDb(result = { data: { id: CONV }, error: null }) {
  const calls = []
  const chain = (entry) => {
    const q = {
      update(values) { entry.update = values; return q },
      delete() { entry.delete = true; return q },
      select() { return q },
      eq(column, value) { entry.eq.push([column, value]); return q },
      maybeSingle() { return Promise.resolve(result) },
      then(resolve, reject) { return Promise.resolve(result).then(resolve, reject) },
    }
    return q
  }
  return {
    calls,
    from(table) { const entry = { table, eq: [] }; calls.push(entry); return chain(entry) },
    rpc(name, args) { calls.push({ rpc: name, args }); return Promise.resolve(result) },
  }
}

function profileActions(db, requireProfile = async () => ({ id: USER })) {
  return load('app/app/(shell)/profile/actions.ts', {
    'next/cache': { revalidatePath() {} },
    '@/lib/auth': { requireProfile },
    '@/lib/forms': load('lib/forms.ts'),
    '@/lib/supabase/server': { createClient: async () => db },
    '@/lib/user-types': load('lib/user-types.ts'),
  })
}

function adminActions(db, requireAdmin = async () => ({ id: 'admin' })) {
  return load('app/admin/users/verification-actions.ts', {
    'next/cache': { revalidatePath() {} },
    '@/lib/auth': { requireAdmin },
    '@/lib/supabase/server': { createClient: async () => db },
    '@/lib/verification-format': format,
  })
}

function chatActions(db) {
  return load('app/app/(shell)/chat/actions.ts', {
    'next/cache': { revalidatePath() {} },
    '@/lib/ai/campus-agent': { answerQuestion: async () => { throw new Error('not used') } },
    '@/lib/auth': { requireProfile: async () => ({ id: USER }) },
    '@/lib/chat': { toChatMessage: (row) => row },
    '@/lib/supabase/server': { createClient: async () => db },
    '@/lib/verification-format': format,
  })
}

const form = (values) => {
  const data = new FormData()
  for (const [k, v] of Object.entries(values)) data.set(k, v)
  return data
}

test('a verification request needs a school email or student ID, checked before the database', async () => {
  const db = fakeDb()
  const { requestStudentVerification } = profileActions(db)
  const result = await requestStudentVerification(undefined, form({ school_email: '', student_id: '' }))
  assert.equal(result.fieldErrors.school_email, 'Enter your school email or your student ID.')
  const bad = await requestStudentVerification(undefined, form({ school_email: 'nope', student_id: 'has spaces' }))
  assert.ok(bad.fieldErrors.school_email && bad.fieldErrors.student_id)
  assert.equal(db.calls.length, 0)
})

test('a valid request goes only through request_student_verification (it cannot set a status)', async () => {
  const db = fakeDb({ data: { status: 'pending' }, error: null })
  const { requestStudentVerification } = profileActions(db)
  const result = await requestStudentVerification(undefined, form({ school_email: ' juan@school.example ', student_id: '', status: 'verified' }))
  assert.deepEqual(result, { submitted: true })
  assert.deepEqual(db.calls, [{ rpc: 'request_student_verification', args: { p_school_email: 'juan@school.example', p_student_id: null } }])
})

test('database refusals are shown to the user; unexpected errors are not', async () => {
  const pending = profileActions(fakeDb({ data: null, error: { code: 'P0001', message: 'Your verification request is already pending review.' } }))
  assert.deepEqual(await pending.requestStudentVerification(undefined, form({ school_email: '', student_id: 'A-1' })), { error: 'Your verification request is already pending review.' })
  const broken = profileActions(fakeDb({ data: null, error: { code: 'XX000', message: 'internal details' } }))
  const result = await broken.requestStudentVerification(undefined, form({ school_email: '', student_id: 'A-1' }))
  assert.equal(result.error, 'Your request could not be submitted. Please try again.')
})

test('a signed-out request is refused before anything is written', async () => {
  const db = fakeDb()
  const { requestStudentVerification } = profileActions(db, async () => { throw new Error('NEXT_REDIRECT') })
  await assert.rejects(requestStudentVerification(undefined, form({ school_email: 'a@b.co', student_id: '' })), /NEXT_REDIRECT/)
  assert.equal(db.calls.length, 0)
})

test('only administrators can review verification requests', async () => {
  const db = fakeDb()
  const { reviewStudentVerification } = adminActions(db, async () => { throw new Error('NEXT_REDIRECT') })
  await assert.rejects(reviewStudentVerification({ userId: USER, decision: 'verified' }), /NEXT_REDIRECT/)
  assert.equal(db.calls.length, 0)
})

test('approve, reject and revoke call the review function with the decision', async () => {
  const db = fakeDb({ data: {}, error: null })
  const { reviewStudentVerification } = adminActions(db)
  assert.deepEqual(await reviewStudentVerification({ userId: USER, decision: 'verified', validUntil: '2027-05-31' }), { ok: true })
  assert.deepEqual(await reviewStudentVerification({ userId: USER, decision: 'rejected', reason: ' ID not found ' }), { ok: true })
  assert.deepEqual(await reviewStudentVerification({ userId: USER, decision: 'revoked' }), { ok: true })
  assert.deepEqual(db.calls.map((c) => [c.rpc, c.args.p_decision, c.args.p_reason, c.args.p_expires_at]), [
    ['review_student_verification', 'verified', null, '2027-05-31T23:59:59+08:00'],
    ['review_student_verification', 'rejected', 'ID not found', null],
    ['review_student_verification', 'revoked', null, null],
  ])
})

test('reviews reject unknown decisions and malformed input', async () => {
  const db = fakeDb()
  const { reviewStudentVerification } = adminActions(db)
  assert.equal((await reviewStudentVerification({ userId: USER, decision: 'pending' })).ok, false)
  assert.equal((await reviewStudentVerification({ userId: 'not-a-uuid', decision: 'verified' })).ok, false)
  assert.equal((await reviewStudentVerification({ userId: USER, decision: 'verified', validUntil: 'tomorrow' })).ok, false)
  assert.equal(db.calls.length, 0)
})

test('pin, rename and delete only target the signed-in user\'s own conversation', async () => {
  const db = fakeDb()
  const { setConversationPinned, renameConversation, deleteConversation } = chatActions(db)
  assert.deepEqual(await setConversationPinned(CONV, true), { ok: true })
  assert.deepEqual(await renameConversation(CONV, '  Enrollment   steps '), { ok: true, title: 'Enrollment steps' })
  assert.deepEqual(await deleteConversation(CONV), { ok: true })
  for (const call of db.calls) assert.deepEqual(call.eq, [['id', CONV], ['user_id', USER]], call.table)
  assert.ok(typeof db.calls[0].update.pinned_at === 'string')
  assert.deepEqual(db.calls[1].update, { title: 'Enrollment steps' })
})

test('unpinning clears pinned_at; bad ids and titles are refused before the database', async () => {
  const db = fakeDb()
  const { setConversationPinned, renameConversation } = chatActions(db)
  await setConversationPinned(CONV, false)
  assert.deepEqual(db.calls[0].update, { pinned_at: null })
  assert.equal((await setConversationPinned('nope', true)).ok, false)
  assert.equal((await renameConversation(CONV, '   ')).ok, false)
  assert.equal((await renameConversation(CONV, 'x'.repeat(81))).ok, false)
  assert.equal(db.calls.length, 1)
})

test("another user's conversation (no row matched) is reported as not updated", async () => {
  const { setConversationPinned, renameConversation } = chatActions(fakeDb({ data: null, error: null }))
  assert.equal((await setConversationPinned(CONV, true)).ok, false)
  assert.equal((await renameConversation(CONV, 'Mine now')).ok, false)
})

test('identifiers are masked for display', () => {
  assert.equal(format.maskEmail('juan.delacruz@school.example'), 'j•••@school.example')
  assert.equal(format.maskStudentId('2026-12345'), '••••2345')
  assert.equal(format.maskStudentId('AB1'), '••••')
  assert.equal(format.maskEmail(null), null)
})

test('a missing table or column is recognized (the migration is not applied yet)', () => {
  for (const code of ['42P01', '42703', 'PGRST205', 'PGRST204']) assert.ok(format.isMissingSchema({ code }), code)
  assert.ok(!format.isMissingSchema({ code: '42501' }))
  assert.ok(!format.isMissingSchema(null))
})
