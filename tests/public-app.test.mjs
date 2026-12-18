// The public application: "/" opens the assistant directly (no landing page), the campus
// information pages share its sidebar, conversations are anonymous and temporary, and the
// public side never shows account or administrator controls. /admin stays a separate,
// server-protected entry point. No database, network or AI calls.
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
const exists = (relative) => fs.existsSync(path.join(root, relative))
const React = nodeRequire('react')
const { renderToStaticMarkup } = nodeRequire('react-dom/server')
const h = React.createElement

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

// ---------- "/" is the chat application ----------

test('the root route renders the assistant, not a landing page', () => {
  assert.equal(exists('app/page.tsx'), false, 'the old landing page is gone')
  const home = read('app/(public)/page.tsx')
  assert.match(home, /<PublicChatView \/>/)
  for (const gone of ['hero-waves', 'landing-footer', 'landing-nav', 'How it works', 'Got questions?']) {
    assert.doesNotMatch(home, new RegExp(gone, 'i'))
  }
  for (const file of ['hero-waves', 'footer-waves', 'landing-footer', 'landing-nav', 'public-shell']) {
    assert.equal(exists(`components/landing/${file}.tsx`), false, file)
  }
  assert.doesNotMatch(read('app/globals.css'), /hero-wave|footer-drift|landing-page/)
})

test('every public page shares one layout with the conversation provider and sidebar', () => {
  const layout = read('app/(public)/layout.tsx')
  assert.match(layout, /<PublicChatProvider>/)
  assert.match(layout, /<PublicAppShell/)
  assert.doesNotMatch(layout, /requireProfile|requireAdmin|getCurrentProfile|lib\/auth/)
  for (const page of ['about', 'guides', 'guides/[id]', 'departments', 'departments/[id]', 'campus-map', 'academic-calendar']) {
    assert.ok(exists(`app/(public)/${page}/page.tsx`), page)
    assert.equal(exists(`app/${page}/page.tsx`), false, `${page} lives only in the public group`)
  }
})

test('the About page keeps its content inside the shell, opens on the photos and ends with the developer', () => {
  const about = read('app/(public)/about/page.tsx')
  assert.match(about, /<DeveloperIdCard/)
  assert.match(about, /<AboutGallery/)
  assert.match(about, /INFORMATION_SOURCES/)
  assert.doesNotMatch(about, /<main|LandingNav|LandingFooter|#ask/)
  assert.ok(about.indexOf('<AboutGallery') < about.indexOf('id="about-title"'), 'the photos come before the heading')
  assert.doesNotMatch(about, /Your next question starts here|cta-title/)
  assert.ok(about.lastIndexOf('<section') === about.indexOf('aria-labelledby="developer-title"') - '<section '.length, 'Meet the developer is the last section')
})

// ---------- The sidebar ----------

const passthrough = ({ children }) => h(React.Fragment, null, children)
const none = () => null
const asElement = (tag) => ({ children, render, ...props }) => (render ? React.cloneElement(render, props, children ?? render.props.children) : h(tag, props, children))

function renderShell({ pathname = '/', conversations = [], activeId = null } = {}) {
  const chat = { conversations, activeId, active: null, pending: null, error: null, ask: async () => true, startNew() {}, open() {}, rename: () => true, remove() {} }
  const { PublicAppShell } = load('components/public/public-app-shell.tsx', {
    'next/link': { default: ({ href, children, className, 'aria-label': label, 'aria-current': current }) => h('a', { href, className, 'aria-label': label, 'aria-current': current }, children) },
    'next/navigation': { usePathname: () => pathname, useRouter: () => ({ push() {} }) },
    '@base-ui/react/menu': { Menu: { Root: passthrough, Trigger: asElement('button'), Portal: none, Positioner: none, Popup: none, Item: none } },
    '@base-ui/react/tooltip': { Tooltip: { Provider: passthrough, Root: passthrough, Trigger: asElement('span'), Portal: none, Positioner: none, Popup: none } },
    '@/components/landing/brand': { PUBLIC_NAME: 'WUP Agent' },
    '@/components/public/public-chat-provider': { usePublicChat: () => chat },
    '@/components/public/public-conversation-actions': {
      PublicConversationActions: none,
      NewConversationLink: ({ children, className, 'aria-label': label, 'aria-current': current }) => h('a', { href: '/', className, 'aria-label': label, 'aria-current': current }, children),
    },
    '@/lib/public-chat-store': { SAVED_LOCALLY_NOTE: "Your conversation is saved locally on this browser. No account is required." },
    '@/components/shared/logo': { Logo: () => h('span', null, 'Logo'), LogoMark: none },
    '@/components/ui/sheet': { Sheet: none, SheetContent: none, SheetTitle: none, SheetTrigger: none },
    '@/lib/sidebar': load('lib/sidebar.ts'),
  })
  return renderToStaticMarkup(h(PublicAppShell, { children: h('p', null, 'page') }))
}
const links = (html) => [...html.matchAll(/<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map(([, href, inner]) => [href, inner.replace(/<[^>]+>/g, '').trim()])

test('the sidebar lists New conversation, Campus information (with About) and Recent conversation', () => {
  const html = renderShell({ conversations: [{ id: 'c1', title: 'How do I enroll?', updatedAt: 1, turns: [] }], activeId: 'c1' })
  const labelled = links(html).filter(([, label]) => label)
  assert.deepEqual(labelled.map(([href, label]) => `${label} → ${href}`), [
    'Logo → /',
    'New conversation → /',
    'School Guides → /guides',
    'Departments → /departments',
    'Campus Map → /campus-map',
    'Academic Calendar → /academic-calendar',
    'About → /about',
    'How do I enroll? → /',
    'Logo → /', // the mobile top bar
  ])
  assert.match(html, /Campus information/)
  assert.match(html, />Recent conversation</)
  assert.doesNotMatch(html, /Recent conversations/)
  assert.match(html, /Wesleyan University–Philippines/, 'the university identity replaces the old disclaimer')
  assert.match(read('lib/public-chat-store.ts'), /SAVED_LOCALLY_NOTE = "Your conversation is saved locally on this browser\. No account is required\."/)
  assert.match(read('components/public/public-chat-view.tsx'), /\{SAVED_LOCALLY_NOTE\}/, 'the chat shows the saved-locally note')
  assert.doesNotMatch(read('components/public/public-chat-view.tsx'), /temporary|browser tab/i, 'the old disclaimer is gone')
  assert.match(html, /aria-current="page"[^>]*>(?:<[^>]+>)*How do I enroll\?/)
})

test('New conversation is outlined in green and fills green with white text on hover, everywhere', () => {
  const html = renderShell()
  const link = html.match(/<a href="\/" class="([^"]*)"[^>]*>(?:<[^>]+>)*New conversation/)
  assert.ok(link, 'the expanded sidebar button renders')
  const classes = link[1].split(' ')
  for (const c of ['border', 'border-[var(--brand-green)]', 'bg-transparent', 'text-[var(--brand-green)]', 'hover:bg-[var(--brand-green)]', 'hover:text-white', 'transition-colors', 'duration-150', 'focus-visible:ring-3']) {
    assert.ok(classes.includes(c), c)
  }
  assert.ok(!classes.includes('bg-[var(--brand-green)]') && !classes.includes('text-white'), 'no solid green default state')
  // The collapsed rail and the mobile top bar use the same style.
  const source = read('components/public/public-app-shell.tsx')
  assert.equal(source.match(/newConversationButton\b/g).length, 4, 'defined once, used by the sidebar, the rail and the mobile top bar')
  assert.doesNotMatch(source, /<Link[^>]*onClick=\{(startNew|newConversation)\}/, 'every New conversation control confirms through NewConversationLink')
})

function newConversationLink(chat) {
  let props = null
  const calls = { pushed: [] }
  const { NewConversationLink } = load('components/public/public-conversation-actions.tsx', {
    'next/link': { default: (p) => { props = p; return null } },
    'next/navigation': { useRouter: () => ({ push: (to) => calls.pushed.push(to) }) },
    '@base-ui/react/menu': { Menu: {} },
    '@/components/public/public-chat-provider': { usePublicChat: () => chat },
    '@/components/ui/button': { Button: none },
    '@/components/ui/dialog': { Dialog: none, DialogClose: none, DialogContent: none, DialogDescription: none, DialogFooter: none, DialogHeader: none, DialogTitle: none },
    '@/components/ui/input': { Input: none },
    '@/components/ui/label': { Label: none },
  })
  renderToStaticMarkup(h(NewConversationLink, { onStarted: () => { calls.started = true } }, 'New conversation'))
  const event = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true } }
  props.onClick(event)
  return { event, calls, href: props.href }
}

test('New conversation asks before replacing the saved conversation, and starts at once when there is none', () => {
  let cleared = 0
  const base = { pending: null, startNew: () => { cleared += 1 } }
  const saved = newConversationLink({ ...base, conversations: [{ id: 'c1', title: 'Q', updatedAt: 1, turns: [] }] })
  assert.equal(saved.href, '/')
  assert.equal(saved.event.defaultPrevented, true, 'stays put while the confirmation is open')
  assert.equal(cleared, 0, 'the saved conversation is kept until the visitor confirms')
  assert.equal(saved.calls.started, undefined)

  const empty = newConversationLink({ ...base, conversations: [] })
  assert.equal(empty.event.defaultPrevented, false, 'no saved conversation: go straight to an empty chat')
  assert.equal(cleared, 1)
  assert.equal(empty.calls.started, true)

  const source = read('components/public/public-conversation-actions.tsx')
  assert.match(source, /Start a new conversation\?/)
  assert.match(source, /function replace\(\) \{\s*startNew\(\)\s*setConfirming\(false\)\s*router\.push\("\/"\)/)
  assert.match(source, /Delete conversation\?/, 'deleting is still confirmed')
  assert.doesNotMatch(source, /browser tab/)
})

test('the provider keeps one conversation: a new one replaces it and nothing empty is saved', () => {
  const provider = read('components/public/public-chat-provider.tsx')
  assert.match(provider, /return \[\{ \.\.\.current, updatedAt: Date\.now\(\), turns: \[\.\.\.current\.turns, turn\] \}\]/, 'only the answered conversation is kept')
  assert.match(provider, /const startNew = useCallback\(\(\) => \{\s*if \(busy\) return\s*setConversations\(\[\]\)/)
  assert.match(provider, /addEventListener\("storage", sync\)/, 'other tabs of the browser stay in step')
})

test('the public sidebar shows no account, sign-in or administrator controls', () => {
  for (const pathname of ['/', '/about', '/guides']) {
    const html = renderShell({ pathname })
    assert.doesNotMatch(html, /href="\/(admin|login|signup|app|change-password)/, pathname)
    assert.doesNotMatch(html, /Log ?in|Sign ?in|Sign ?up|Register|Log out|Profile|Account menu|Dashboard|Administrator|verif/i, pathname)
  }
  const source = read('components/public/public-app-shell.tsx')
  assert.doesNotMatch(source, /getCurrentProfile|requireAdmin|role|sign-out|user-avatar/)
})

// ---------- Temporary conversations ----------

const followUp = load('lib/ai/follow-up.ts', { '@/lib/campus/location-match': load('lib/campus/location-match.ts') })
const store = load('lib/public-chat-store.ts', { '@/lib/ai/follow-up': followUp })

test('renaming keeps one tidy line, at most 80 characters, and refuses a blank title', () => {
  assert.equal(store.cleanTitle('  Tuition\n  for   Nursing '), 'Tuition for Nursing')
  assert.equal(store.cleanTitle('x'.repeat(120)).length, 80)
  assert.equal(store.cleanTitle('   '), null)
})

test('a renamed conversation is saved and restored with its new title', () => {
  const data = new Map()
  const storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) }
  const answer = { status: 'answered', summary: 'S', steps: [], requirements: [], details: '', gaps: '', sources: [] }
  store.saveConversations(storage, [{ id: 'c1', title: store.cleanTitle('My enrollment'), updatedAt: 1, turns: [{ id: 't', question: 'Q', answer, error: null }] }])
  assert.equal(store.loadConversations(storage)[0].title, 'My enrollment')
  // Deleting the last one clears the tab's storage entirely.
  store.saveConversations(storage, [])
  assert.equal(data.size, 0)
})

test('the conversation lives only in localStorage; the server keeps nothing and reuses the public pipeline', () => {
  const provider = read('components/public/public-chat-provider.tsx')
  assert.match(provider, /window\.localStorage/)
  assert.doesNotMatch(provider, /sessionStorage|lib\/chat|chat\/actions|askCampusAgent|lib\/auth|supabase|profile|role/)
  assert.match(provider, /askPublic\(question, followUpHistory\(/)
  const action = read('app/actions.ts')
  assert.match(action, /audience: "public"/)
  assert.match(action, /limiter\.hit\(/)
})

// ---------- /admin is separate and protected ----------

function proxyFor(signedIn) {
  const { NextRequest } = nodeRequire('next/server')
  const { updateSession } = load('lib/supabase/proxy.ts', {
    '@supabase/ssr': { createServerClient: () => ({ auth: { getClaims: async () => ({ data: signedIn ? { claims: { sub: 'u1' } } : null }) } }) },
    './env': { getSupabaseEnv: () => ({ url: 'http://supabase.test', publishableKey: 'pk' }) },
  })
  return (pathname) => updateSession(new NextRequest(new URL(pathname, 'http://wup.test')))
}

test('signed out, /admin and its subroutes redirect to /admin/login', async () => {
  const run = proxyFor(false)
  for (const pathname of ['/admin', '/admin/knowledge', '/admin/users']) {
    const res = await run(pathname)
    assert.equal(res.status, 307, pathname)
    assert.equal(new URL(res.headers.get('location')).pathname, '/admin/login', pathname)
  }
})

test('/admin/login shows the sign-in page, and the retired /login redirects to it', async () => {
  const run = proxyFor(false)
  const login = await run('/admin/login')
  assert.equal(new URL(login.headers.get('x-middleware-rewrite')).pathname, '/login')
  const old = await run('/login')
  assert.equal(new URL(old.headers.get('location')).pathname, '/admin/login')
})

test('public pages pass straight through, signed in or not', async () => {
  for (const signedIn of [false, true]) {
    const run = proxyFor(signedIn)
    for (const pathname of ['/', '/about', '/guides', '/campus-map']) {
      const res = await run(pathname)
      assert.equal(res.headers.get('location'), null, pathname)
      assert.equal(res.headers.get('x-middleware-rewrite'), null, pathname)
    }
  }
})

test('administrator access is still decided on the server, and logout returns admins to /admin/login', () => {
  assert.match(read('app/admin/layout.tsx'), /requireAdmin\(\)/)
  assert.match(read('lib/auth.ts'), /if \(profile\.role !== "admin"\) redirect\(`\$\{ADMIN_LOGIN_PATH\}\?error=forbidden`\)/)
  assert.match(read('app/(auth)/actions.ts'), /redirect\(profile\?\.role === "admin" \? ADMIN_LOGIN_PATH : "\/"\)/)
})
