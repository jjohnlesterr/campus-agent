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
const DEPT = '00000000-0000-4000-8000-0000000000d1'
const PROG = '00000000-0000-4000-8000-0000000000e1'
/** Department and program lookups succeed (a published department offering the program). */
const ENROLLMENT_OK = { departments: { data: { id: DEPT, is_published: true }, error: null }, programs: { data: { id: PROG }, error: null } }

/**
 * A Supabase client double that records queries and returns `result` for every call, or
 * `tables[table]` for that table's queries. Storage calls are recorded too.
 */
function fakeDb(result = { data: { id: CONV }, error: null }, tables = {}, storageResult = { data: {}, error: null }) {
  const calls = []
  const chain = (entry) => {
    const q = {
      update(values) { entry.update = values; return q },
      delete() { entry.delete = true; return q },
      select() { return q },
      eq(column, value) { entry.eq.push([column, value]); return q },
      maybeSingle() { return Promise.resolve(tables[entry.table] ?? result) },
      then(resolve, reject) { return Promise.resolve(tables[entry.table] ?? result).then(resolve, reject) },
    }
    return q
  }
  return {
    calls,
    from(table) { const entry = { table, eq: [] }; calls.push(entry); return chain(entry) },
    rpc(name, args) { calls.push({ rpc: name, args }); return Promise.resolve(result) },
    storage: {
      from(bucket) {
        return {
          upload(path, data, options) { calls.push({ storage: 'upload', bucket, path, size: data.length, options }); return Promise.resolve(storageResult) },
          remove(paths) { calls.push({ storage: 'remove', bucket, paths }); return Promise.resolve({ data: [], error: null }) },
        }
      },
    },
  }
}

function profileActions(db, requireProfile = async () => ({ id: USER, avatar_url: null, intended_department_id: null }), processAvatar = async () => ({ ok: true, data: Buffer.from('webp') })) {
  return load('app/app/(shell)/profile/actions.ts', {
    'next/cache': { revalidatePath() {} },
    '@/lib/auth': { requireProfile },
    '@/lib/avatars': { AVATAR_BUCKET: 'avatars', processAvatar },
    '@/lib/forms': load('lib/forms.ts'),
    '@/lib/supabase/server': { createClient: async () => db },
    '@/lib/verification-format': format,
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
    // Used only by askCampusAgent (not exercised here).
    '@/lib/ai/answer-types': {},
    '@/lib/ai/follow-up': { HISTORY_LIMIT: 3 },
    '@/lib/ai/language': {},
    '@/lib/ai/restricted-guidance': {},
    '@/lib/verification': {},
  })
}

const form = (values) => {
  const data = new FormData()
  for (const [k, v] of Object.entries(values)) data.set(k, v)
  return data
}

const enrollment = { department_id: DEPT, program_id: PROG }

test('a verification request needs a WU-P email or Student ID number, checked before the database', async () => {
  const db = fakeDb()
  const { requestStudentVerification } = profileActions(db)
  const result = await requestStudentVerification(undefined, form({ ...enrollment, school_email: '', student_id: '' }))
  assert.deepEqual(result.fieldErrors, { identifiers: 'Please enter your WU-P email or Student ID number.' })
  const blank = await requestStudentVerification(undefined, form({ ...enrollment, school_email: '   ', student_id: '  ' }))
  assert.equal(blank.fieldErrors.identifiers, 'Please enter your WU-P email or Student ID number.')
  const bad = await requestStudentVerification(undefined, form({ ...enrollment, school_email: 'nope', student_id: 'has spaces' }))
  assert.ok(bad.fieldErrors.school_email && bad.fieldErrors.student_id)
  assert.equal(db.calls.length, 0)
})

for (const [label, ids] of [
  ['WU-P email only', { school_email: 'student@wup.edu.ph', student_id: '' }],
  ['Student ID only', { school_email: '', student_id: '2026-00123' }],
  ['both identifiers', { school_email: 'student@wup.edu.ph', student_id: '2026-00123' }],
]) {
  test(`a verification request with ${label} goes to the database as a pending request`, async () => {
    const db = fakeDb({ data: { status: 'pending' }, error: null }, ENROLLMENT_OK)
    const { requestStudentVerification } = profileActions(db)
    const result = await requestStudentVerification(undefined, form({ ...enrollment, ...ids }))
    assert.deepEqual(result, { submitted: true })
    const call = db.calls.find((c) => c.rpc === 'request_student_verification')
    assert.equal(call.args.p_school_email, ids.school_email || null)
    assert.equal(call.args.p_student_id, ids.student_id || null)
  })
}

test('a verification request needs a department and program', async () => {
  const db = fakeDb()
  const { requestStudentVerification } = profileActions(db)
  const result = await requestStudentVerification(undefined, form({ school_email: 'a@b.co', student_id: '' }))
  assert.equal(result.fieldErrors.department_id, 'Choose your department.')
  assert.equal(result.fieldErrors.program_id, 'Choose your program.')
  assert.equal(db.calls.length, 0)
})

test('a program from another department is refused on the server', async () => {
  const db = fakeDb({ data: null, error: null }, { departments: ENROLLMENT_OK.departments, programs: { data: null, error: null } })
  const { requestStudentVerification } = profileActions(db)
  const result = await requestStudentVerification(undefined, form({ ...enrollment, school_email: 'a@b.co', student_id: '' }))
  assert.equal(result.fieldErrors.program_id, 'Choose a program offered by the selected department.')
  assert.ok(!db.calls.some((c) => c.rpc))
})

test('a valid request goes only through request_student_verification (it cannot set a status)', async () => {
  const db = fakeDb({ data: { status: 'pending' }, error: null }, ENROLLMENT_OK)
  const { requestStudentVerification } = profileActions(db)
  const result = await requestStudentVerification(undefined, form({ ...enrollment, school_email: ' juan@school.example ', student_id: '', status: 'verified' }))
  assert.deepEqual(result, { submitted: true })
  assert.deepEqual(db.calls.filter((c) => c.rpc || c.update), [
    { rpc: 'request_student_verification', args: { p_school_email: 'juan@school.example', p_student_id: null, p_department_id: DEPT, p_program_id: PROG } },
  ])
})

test('database refusals are shown to the user; unexpected errors are not', async () => {
  const pending = profileActions(fakeDb({ data: null, error: { code: 'P0001', message: 'Your verification request is already pending review.' } }, ENROLLMENT_OK))
  assert.deepEqual(await pending.requestStudentVerification(undefined, form({ ...enrollment, school_email: '', student_id: 'A-1' })), { error: 'Your verification request is already pending review.' })
  const broken = profileActions(fakeDb({ data: null, error: { code: 'XX000', message: 'internal details' } }, ENROLLMENT_OK))
  const result = await broken.requestStudentVerification(undefined, form({ ...enrollment, school_email: '', student_id: 'A-1' }))
  assert.equal(result.error, 'Your request could not be submitted. Please try again.')
})

test('a signed-out request is refused before anything is written', async () => {
  const db = fakeDb()
  const { requestStudentVerification } = profileActions(db, async () => { throw new Error('NEXT_REDIRECT') })
  await assert.rejects(requestStudentVerification(undefined, form({ ...enrollment, school_email: 'a@b.co', student_id: '' })), /NEXT_REDIRECT/)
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
  assert.deepEqual(await reviewStudentVerification({ userId: USER, decision: 'verified', validUntil: '2027-05-31', enrollmentConfirmed: true }), { ok: true })
  assert.deepEqual(await reviewStudentVerification({ userId: USER, decision: 'rejected', reason: ' ID not found ' }), { ok: true })
  assert.deepEqual(await reviewStudentVerification({ userId: USER, decision: 'revoked', reason: 'Graduated' }), { ok: true })
  assert.deepEqual(db.calls.map((c) => [c.rpc, c.args.p_decision, c.args.p_reason, c.args.p_expires_at]), [
    ['review_student_verification', 'verified', null, '2027-05-31T23:59:59+08:00'],
    ['review_student_verification', 'rejected', 'ID not found', null],
    ['review_student_verification', 'revoked', 'Graduated', null],
  ])
})

test('approval needs the enrollment confirmation; rejection and revocation need a reason', async () => {
  const db = fakeDb({ data: {}, error: null })
  const { reviewStudentVerification } = adminActions(db)
  assert.deepEqual(await reviewStudentVerification({ userId: USER, decision: 'verified' }), { ok: false, error: 'Confirm that current enrollment was checked.' })
  assert.deepEqual(await reviewStudentVerification({ userId: USER, decision: 'rejected', reason: '   ' }), { ok: false, error: 'Enter a reason.' })
  assert.deepEqual(await reviewStudentVerification({ userId: USER, decision: 'revoked' }), { ok: false, error: 'Enter a reason.' })
  assert.equal(db.calls.length, 0)
})

test('reviews reject unknown decisions and malformed input', async () => {
  const db = fakeDb()
  const { reviewStudentVerification } = adminActions(db)
  assert.equal((await reviewStudentVerification({ userId: USER, decision: 'pending' })).ok, false)
  assert.equal((await reviewStudentVerification({ userId: 'not-a-uuid', decision: 'verified', enrollmentConfirmed: true })).ok, false)
  assert.equal((await reviewStudentVerification({ userId: USER, decision: 'verified', validUntil: 'tomorrow', enrollmentConfirmed: true })).ok, false)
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

test('Personal Information saves only the name; saved department / program and verification are never touched', async () => {
  const db = fakeDb({ data: null, error: null }, ENROLLMENT_OK)
  const { updateProfile } = profileActions(db)
  // Extra fields (including an attempted department / program change or role) are ignored.
  const result = await updateProfile(undefined, form({ full_name: ' Juan Cruz ', department_id: DEPT, program_id: PROG, role: 'admin', user_type: 'visitor' }))
  assert.deepEqual(result, { saved: true })
  const update = db.calls.find((c) => c.update)
  assert.equal(update.table, 'profiles')
  assert.deepEqual(update.update, { full_name: 'Juan Cruz' })
  assert.deepEqual(update.eq, [['id', USER]])
  assert.ok(!db.calls.some((c) => c.rpc), 'never touches verification')
  assert.ok(!db.calls.some((c) => c.table === 'student_verifications'), 'never writes verification records')
})

test('Personal Information still requires a full name', async () => {
  const db = fakeDb({ data: null, error: null })
  const result = await profileActions(db).updateProfile(undefined, form({ full_name: ' J ' }))
  assert.equal(result.fieldErrors.full_name, 'Enter your full name.')
  assert.ok(!db.calls.some((c) => c.update))
})

const OLD_AVATAR = `${USER}/11111111-1111-4111-8111-111111111111.webp`

test('avatar upload stores a re-encoded file in the user folder, then deletes the old one', async () => {
  const db = fakeDb({ data: null, error: null })
  const { uploadAvatar } = profileActions(db, async () => ({ id: USER, avatar_url: OLD_AVATAR }))
  const data = new FormData()
  data.set('avatar', new File([new Uint8Array([1, 2, 3])], 'me.png', { type: 'image/png' }))
  assert.deepEqual(await uploadAvatar(data), { ok: true, message: 'Profile photo updated.' })
  const [upload, update, remove] = db.calls
  assert.equal(upload.storage, 'upload')
  assert.equal(upload.bucket, 'avatars')
  assert.match(upload.path, new RegExp(`^${USER}/[0-9a-f-]{36}\\.webp$`))
  assert.equal(upload.options.contentType, 'image/webp')
  assert.equal(upload.options.upsert, false)
  assert.deepEqual(update.update, { avatar_url: upload.path })
  assert.deepEqual(update.eq, [['id', USER]])
  assert.deepEqual(remove, { storage: 'remove', bucket: 'avatars', paths: [OLD_AVATAR] })
})

test('avatar upload refuses invalid images before storing anything', async () => {
  const db = fakeDb()
  const { uploadAvatar } = profileActions(db, undefined, async () => ({ ok: false, error: 'Choose a JPEG, PNG or WebP image.' }))
  const data = new FormData()
  data.set('avatar', new File(['<svg/>'], 'x.png', { type: 'image/png' }))
  assert.deepEqual(await uploadAvatar(data), { ok: false, error: 'Choose a JPEG, PNG or WebP image.' })
  assert.deepEqual(await uploadAvatar(new FormData()), { ok: false, error: 'Choose an image to upload.' })
  assert.equal(db.calls.length, 0)
})

test('a failed profile update removes the just-uploaded file and keeps the old one', async () => {
  const db = fakeDb({ data: null, error: { code: 'XX000', message: 'boom' } })
  const { uploadAvatar } = profileActions(db, async () => ({ id: USER, avatar_url: OLD_AVATAR }))
  const data = new FormData()
  data.set('avatar', new File([new Uint8Array([1])], 'me.png'))
  assert.equal((await uploadAvatar(data)).ok, false)
  const removed = db.calls.filter((c) => c.storage === 'remove').flatMap((c) => c.paths)
  assert.equal(removed.length, 1)
  assert.notEqual(removed[0], OLD_AVATAR)
})

test('removing a photo clears the path and deletes only the user\'s own object', async () => {
  const db = fakeDb({ data: null, error: null })
  const { removeAvatar } = profileActions(db, async () => ({ id: USER, avatar_url: OLD_AVATAR }))
  assert.deepEqual(await removeAvatar(), { ok: true, message: 'Profile photo removed.' })
  assert.deepEqual(db.calls[0].update, { avatar_url: null })
  assert.deepEqual(db.calls[1].paths, [OLD_AVATAR])
  const foreign = fakeDb({ data: null, error: null })
  await profileActions(foreign, async () => ({ id: USER, avatar_url: 'someone-else/x.webp' })).removeAvatar()
  assert.ok(!foreign.calls.some((c) => c.storage === 'remove'), 'never deletes outside the user folder')
})
