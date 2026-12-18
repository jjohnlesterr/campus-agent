// Public-first WUP Agent (thesis panel revision): visitors ask without an account or a
// question limit, abuse is rate-limited on the server, anonymous conversations stay in the
// visitor's own tab, and nothing on the public side leads to sign-up or sign-in.
// No database, network or AI calls: the pipeline is replaced.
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
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8')

function load(relative, mocks = {}) {
  const filename = path.join(root, relative)
  const code = ts.transpileModule(read(relative), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  const loaded = { exports: {} }
  vm.runInThisContext('(function(require,module,exports){' + code + '\n})', { filename })(
    (id) => (id in mocks ? mocks[id] : nodeRequire(id)), loaded, loaded.exports,
  )
  return loaded.exports
}

const followUp = load('lib/ai/follow-up.ts', { '@/lib/campus/location-match': load('lib/campus/location-match.ts') })
const answered = (summary) => ({ status: 'answered', summary, steps: [], requirements: [], details: '', gaps: '', sources: [], text: summary, retrieved: [] })

/** askPublic with the pipeline replaced; `ip` is read on each call. */
function publicAction({ answer = async (q) => answered(`Answer to ${q}`) } = {}) {
  const visitor = { ip: '10.0.0.1' }
  const calls = []
  const { askPublic } = load('app/actions.ts', {
    'next/headers': { headers: async () => new Map([['x-forwarded-for', visitor.ip]]) },
    '@/lib/ai/campus-agent': { answerQuestion: async (q, options) => { calls.push({ q, ...options }); return answer(q) } },
    '@/lib/ai/follow-up': followUp,
    '@/lib/rate-limit': load('lib/rate-limit.ts'),
  })
  return { askPublic, visitor, calls }
}

// ---------- No account, no question limit ----------

test('a visitor can keep asking: there is no 3-question limit or sign-up gate', async () => {
  const { askPublic, visitor, calls } = publicAction()
  for (let i = 0; i < 20; i++) {
    visitor.ip = `10.0.1.${i}`
    const result = await askPublic(`How do I enroll? (${i})`)
    assert.equal(result.ok, true, `question ${i + 1} is answered`)
    assert.equal('remaining' in result, false)
    assert.equal('limitReached' in result, false)
  }
  assert.ok(calls.every((c) => c.audience === 'public'), 'every answer uses public information only')
})

test('the public action reads no session, account, quota or verification state', () => {
  const source = read('app/actions.ts')
  for (const forbidden of ['@/lib/auth', '@/lib/guest-quota', '@/lib/verification', '@/lib/supabase/server', 'restricted-guidance', 'cookies']) {
    assert.ok(!source.includes(forbidden), `app/actions.ts must not use ${forbidden}`)
  }
  assert.ok(!fs.existsSync(path.join(root, 'lib/guest-quota.ts')), 'the guest question quota is gone')
})

test('rate limiting protects the API: a burst from one visitor is slowed, others are unaffected', async () => {
  const { askPublic, visitor, calls } = publicAction()
  visitor.ip = '10.0.2.1'
  for (let i = 0; i < 8; i++) assert.equal((await askPublic(`Question number ${i}`)).ok, true)
  const limited = await askPublic('One more question')
  assert.equal(limited.ok, false)
  assert.match(limited.error, /wait a moment/i)
  assert.equal(calls.length, 8, 'a limited question never reaches the AI')
  visitor.ip = '10.0.2.2'
  assert.equal((await askPublic('A different visitor')).ok, true)
})

test('invalid questions are refused before the rate limiter or the AI', async () => {
  const { askPublic, calls } = publicAction()
  assert.deepEqual(await askPublic(' '), { ok: false, error: 'Type a question first.' })
  assert.equal((await askPublic('x'.repeat(501))).ok, false)
  assert.equal(calls.length, 0)
})

test('a failed answer gives a friendly WUP Agent error and nothing else', async () => {
  const { askPublic } = publicAction({ answer: async () => { throw new Error('upstream secret detail') } })
  const result = await askPublic('What are the admission requirements?')
  assert.deepEqual(result, { ok: false, error: "WUP Agent couldn't answer right now. Please try again." })
})

test('map and follow-up links reach the answer (the view maps them to public pages)', async () => {
  const { askPublic } = publicAction({
    answer: async () => ({ ...answered('The Registrar is in Building 12.'), location: { buildingNumbers: [12], mapAvailable: true }, link: { label: 'View departments', href: '/app/departments' }, retrieved: [{ content: 'internal' }], usage: { inputTokens: 1, outputTokens: 1 }, query: 'internal' }),
  })
  const { answer } = await askPublic('Where is the Registrar?')
  assert.deepEqual(answer.location, { buildingNumbers: [12], mapAvailable: true })
  assert.deepEqual(answer.link, { label: 'View departments', href: '/app/departments' })
  for (const internal of ['retrieved', 'usage', 'query', 'text', 'handledLocally']) assert.equal(internal in answer, false, internal)
})

test('public answer links lead to public pages only', () => {
  const { answerHref } = load('lib/ai/answer-links.ts')
  assert.equal(answerHref('/app/map#building-12', 'public'), '/campus-map#building-12')
  assert.equal(answerHref('/app/departments/abc', 'public'), '/departments/abc')
  assert.equal(answerHref('/app/academic-calendar', 'public'), '/academic-calendar')
  assert.equal(answerHref('/academic-year/2026-2027', 'public'), '/academic-year/2026-2027')
  for (const hidden of ['/app/announcements', '/app/profile', '/signup', '/login', '/admin', 'https://example.com']) {
    assert.equal(answerHref(hidden, 'public'), null, hidden)
  }
  assert.equal(answerHref('/app/announcements', 'student'), '/app/announcements')
})

// ---------- Rate limiter ----------

test('the rate limiter has a burst window and an hourly window, and frees visitors after waiting', () => {
  const { createRateLimiter } = load('lib/rate-limit.ts')
  const limiter = createRateLimiter([{ ms: 1_000, max: 2 }, { ms: 10_000, max: 3 }])
  assert.equal(limiter.hit('a', 0), false)
  assert.equal(limiter.hit('a', 10), false)
  assert.equal(limiter.hit('a', 20), true, 'burst limit')
  assert.equal(limiter.hit('b', 20), false, 'visitors are counted separately')
  assert.equal(limiter.hit('a', 1_100), false, 'the burst window has passed')
  assert.equal(limiter.hit('a', 2_500), true, 'hourly-style limit: 3 within the long window')
  assert.equal(limiter.hit('a', 10_200), false, 'free again once the long window passes')
})

// ---------- Anonymous conversation history: one per browser, in localStorage ----------

const store = load('lib/public-chat-store.ts', { '@/lib/ai/follow-up': followUp })

function memoryStorage() {
  const data = new Map()
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) }
}

const answer = { status: 'answered', summary: 'Submit your Form 138.', steps: ['Fill out the form.'], requirements: [], details: '', gaps: '', sources: [] }
const turn = (id, question, a = answer) => ({ id, question, answer: a, error: null })

test('only one conversation is saved per browser: the newest one', () => {
  const storage = memoryStorage()
  store.saveConversations(storage, [
    { id: 'old', title: 'Old', updatedAt: 1, turns: [turn('t1', 'How do I enroll?')] },
    { id: 'new', title: 'New', updatedAt: 2, turns: [turn('t2', 'Magkano ang tuition?')] },
  ])
  assert.equal(store.MAX_CONVERSATIONS, 1)
  assert.deepEqual([...storage.data.keys()], [store.STORAGE_KEY])
  assert.deepEqual(store.loadConversations(storage).map((c) => c.id), ['new'])
  // Another browser (a separate storage) sees nothing: conversations are isolated.
  assert.deepEqual(store.loadConversations(memoryStorage()), [])
})

test('the saved conversation is restored whole: title, questions, answers and sources', () => {
  const storage = memoryStorage()
  const sourced = { ...answer, sources: [{ label: 'Student Handbook 2026', url: null }] }
  store.saveConversations(storage, [{ id: 'c', title: 'Enrollment', updatedAt: 5, turns: [turn('t1', 'How do I enroll?', sourced), turn('t2', 'What about transferees?')] }])
  // A refresh or a reopened browser reads the same storage again.
  const [restored] = store.loadConversations(storage)
  assert.equal(restored.title, 'Enrollment')
  assert.deepEqual(restored.turns.map((t) => t.question), ['How do I enroll?', 'What about transferees?'])
  assert.deepEqual(restored.turns[0].answer.sources, sourced.sources)
  // Follow-ups after a restore still get the earlier questions as context.
  assert.deepEqual(store.followUpHistory(restored.turns), ['How do I enroll?', 'What about transferees?'])
})

test('a conversation with no finished answer is never saved', () => {
  const storage = memoryStorage()
  store.saveConversations(storage, [{ id: 'c', title: 'Q', updatedAt: 1, turns: [] }])
  assert.equal(storage.data.size, 0)
  store.saveConversations(storage, [{ id: 'c', title: 'Q', updatedAt: 1, turns: [{ id: 't', question: 'Q', answer: null, error: null }] }])
  assert.equal(storage.data.size, 0)
})

test('stored conversations keep no account or personal data, only questions and answers', () => {
  const storage = memoryStorage()
  store.saveConversations(storage, [{ id: 'c', title: 'Q', updatedAt: 1, turns: [turn('t', 'Q?')] }])
  const raw = storage.data.get(store.STORAGE_KEY)
  assert.doesNotMatch(raw, /user_id|email|token|profile/i)
})

test('corrupted, foreign or unfinished data is ignored safely', () => {
  for (const raw of ['not json', '{"a":1}', '[1,2,3]', JSON.stringify([{ id: 'x', title: 'X', turns: [{ id: 't', question: 'Q' }] }])]) {
    const storage = memoryStorage()
    storage.setItem(store.STORAGE_KEY, raw)
    assert.deepEqual(store.loadConversations(storage), [], raw)
  }
  const blocked = { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('full') }, removeItem: () => {} }
  assert.deepEqual(store.loadConversations(blocked), [])
  assert.doesNotThrow(() => store.saveConversations(blocked, [{ id: 'c', title: 'Q', updatedAt: 1, turns: [turn('t', 'Q?')] }]))
  assert.deepEqual(store.loadConversations(null), [])
})

test('history is bounded: one conversation of at most 30 turns', () => {
  const storage = memoryStorage()
  const many = Array.from({ length: 14 }, (_, i) => ({
    id: `c${i}`, title: `C${i}`, updatedAt: i, turns: Array.from({ length: 40 }, (_, j) => turn(`t${i}-${j}`, `Question ${j}`)),
  }))
  store.saveConversations(storage, many)
  const loaded = store.loadConversations(storage)
  assert.equal(loaded.length, store.MAX_CONVERSATIONS)
  assert.equal(loaded[0].id, 'c13', 'the newest are kept')
  assert.ok(loaded.every((c) => c.turns.length === store.MAX_TURNS))
  assert.equal(loaded[0].turns.at(-1).question, 'Question 39', 'the latest turns are kept')
})

test('clearing the conversations removes the stored data', () => {
  const storage = memoryStorage()
  store.saveConversations(storage, [{ id: 'c', title: 'Q', updatedAt: 1, turns: [turn('t', 'Q?')] }])
  store.saveConversations(storage, [])
  assert.equal(storage.data.size, 0)
})

test('follow-ups send only the last three answered questions, oldest first, never answers', () => {
  const turns = [turn('1', 'Q1'), turn('2', 'Q2'), { id: '3', question: 'Failed', answer: null, error: 'x' }, turn('4', 'Q4'), turn('5', 'Magkano tuition sa CECT?')]
  const history = store.followUpHistory(turns)
  assert.deepEqual(history, ['Q2', 'Q4', 'Magkano tuition sa CECT?'])
  assert.ok(history.every((q) => !q.includes(answer.summary)))
  assert.equal(store.conversationTitle('x'.repeat(80)).length <= 58, true)
})

// ---------- No sign-up or sign-in on the public side; admin stays protected ----------

test('/signup leads to the assistant instead of a registration form', () => {
  let target = null
  const { default: SignupPage } = load('app/(auth)/signup/page.tsx', { 'next/navigation': { redirect: (to) => { target = to; throw new Error('NEXT_REDIRECT') } } })
  assert.throws(() => SignupPage(), /NEXT_REDIRECT/)
  assert.equal(target, '/')
})

test('no public page or component offers sign-up, sign-in or guest-limit prompts', () => {
  const files = [
    'app/(public)/page.tsx', 'app/(public)/layout.tsx', 'app/(public)/about/page.tsx', 'app/(public)/guides/page.tsx',
    'app/(public)/departments/page.tsx', 'app/(public)/campus-map/page.tsx', 'app/(public)/academic-calendar/page.tsx',
    'components/public/public-app-shell.tsx', 'components/public/public-chat-view.tsx', 'components/public/public-chat-provider.tsx',
    'components/public/public-conversation-actions.tsx',
  ]
  for (const file of files) {
    const source = read(file)
    assert.doesNotMatch(source, /href=["'`]\/(signup|login)|Sign up|Create an account|\d-question limit|questions? remaining/i, file)
  }
})

test('/admin stays protected on the server, not only hidden from the header', () => {
  assert.match(read('lib/supabase/proxy.ts'), /PROTECTED_PREFIXES = \[[^\]]*"\/admin"/)
  assert.match(read('app/admin/layout.tsx'), /requireAdmin\(\)/)
  assert.match(read('lib/auth.ts'), /if \(profile\.role !== "admin"\) redirect/)
})

test('the product is named WUP Agent everywhere in the interface', () => {
  assert.match(read('lib/product.ts'), /PRODUCT_NAME = "WUP Agent"/)
  const offenders = []
  for (const dir of ['app', 'components', 'lib']) {
    for (const file of fs.readdirSync(path.join(root, dir), { recursive: true })) {
      if (!/\.(tsx?|css)$/.test(file)) continue
      const source = read(path.join(dir, file))
      // Component names (WupAgentLogo) and storage keys are internal identifiers, not interface text.
      if (/\bWupAgent\b|Wup Agent|WUPAGENT/.test(source.replace(/WupAgentLogo/g, ''))) offenders.push(path.join(dir, file))
    }
  }
  assert.deepEqual(offenders, [])
})
