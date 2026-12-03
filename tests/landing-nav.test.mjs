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
const React = nodeRequire('react')
const { renderToStaticMarkup } = nodeRequire('react-dom/server')

function load(relative, mocks) {
  const filename = path.join(root, relative)
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  const loaded = { exports: {} }
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`, { filename })((id) => (id in mocks ? mocks[id] : nodeRequire(id)), loaded, loaded.exports)
  return loaded.exports
}

const h = React.createElement
const passthrough = ({ children }) => h(React.Fragment, null, children)
const { LandingNav } = load('components/landing/landing-nav.tsx', {
  'next/link': { default: ({ href, children, className, 'aria-current': current }) => h('a', { href, className, 'aria-current': current }, children) },
  'next/navigation': { usePathname: () => '/' },
  '@/components/landing/brand': {
    ...load('components/landing/brand.tsx', { 'next/image': { default: () => null }, '@/lib/product': load('lib/product.ts') }),
    WupAgentLogo: () => null,
  },
  '@/lib/motion': { pressMotion: '' },
  // Render only the header bar, not the mobile menu sheet.
  '@/components/ui/sheet': { Sheet: () => null, SheetContent: passthrough, SheetTitle: passthrough, SheetTrigger: passthrough },
})

/** Header links as "label → href" (desktop label; the phone-only short label is dropped). */
function links(account) {
  const html = renderToStaticMarkup(h(LandingNav, { account }))
  return [...html.matchAll(/<a href="([^"]+)"[^>]*>(.*?)<\/a>/g)].map(([, href, inner]) => {
    const label = inner.replace(/<span class="sm:hidden">.*?<\/span>/g, '').replace(/<[^>]+>/g, '').trim()
    return `${label} → ${href}`
  })
}

test('on phones the signed-in button uses a short label so the header fits at 360px', () => {
  const html = renderToStaticMarkup(h(LandingNav, { account: { homeHref: '/app' } }))
  assert.match(html, /<span class="sm:hidden">Open app<\/span><span class="hidden sm:inline">Open WupAgent<\/span>/)
})

test('guests see Log in and Sign up', () => {
  const guest = links(null)
  assert.ok(guest.includes('Log in → /login'))
  assert.ok(guest.includes('Sign up → /signup'))
  assert.ok(!guest.some((l) => l.startsWith('Open WupAgent')))
})

test('public links are Home, About, Departments, Campus Map and Academic Calendar, each its own page', () => {
  for (const account of [null, { homeHref: '/app' }]) {
    const all = links(account)
    for (const l of ['Home → /', 'About → /about', 'Departments → /departments', 'Campus Map → /campus-map', 'Academic Calendar → /academic-calendar']) assert.ok(all.includes(l), l)
    // Separate pages, not sections of the landing page.
    assert.ok(!all.some((l) => l.includes('#')), all.join(', '))
    // No public link leads into the signed-in app (which would redirect guests to Log in).
    assert.ok(!all.some((l) => /^(Home|About|Departments|Campus Map|Academic Calendar) → \/(app|admin)/.test(l)), all.join(', '))
  }
})

test('the current page is marked in the header', () => {
  const html = renderToStaticMarkup(h(LandingNav, { account: null }))
  const marked = [...html.matchAll(/<a href="([^"]+)"[^>]*aria-current="page"/g)].map(([, href]) => href)
  assert.deepEqual(marked, ['/'])
})

test('signed-in users see Open WupAgent instead of the sign-in actions', () => {
  const user = links({ homeHref: '/app' })
  assert.ok(user.includes('Open WupAgent → /app'))
  assert.ok(!user.some((l) => /profile/i.test(l)))
  assert.ok(!user.some((l) => l.startsWith('Log in') || l.startsWith('Sign up')))
})

test('a signed-in admin opens /admin', () => {
  const admin = links({ homeHref: '/admin' })
  assert.ok(admin.includes('Open WupAgent → /admin'))
  assert.ok(!admin.some((l) => l.startsWith('Profile') || l.startsWith('Log in') || l.startsWith('Sign up')))
})

test('no admin sign-up or admin login option is exposed', () => {
  for (const account of [null, { homeHref: '/app' }]) {
    assert.ok(!links(account).some((l) => /admin/i.test(l.split(' → ')[0])))
  }
})

test('Departments stays marked on a department page, and Home only on the home page', () => {
  const { LandingNav: NavOnDepartment } = load('components/landing/landing-nav.tsx', {
    'next/link': { default: ({ href, children, className, 'aria-current': current }) => h('a', { href, className, 'aria-current': current }, children) },
    'next/navigation': { usePathname: () => '/departments/0b7c2f0e-1111-4c4c-8888-123456789abc' },
    '@/components/landing/brand': {
      ...load('components/landing/brand.tsx', { 'next/image': { default: () => null }, '@/lib/product': load('lib/product.ts') }),
      WupAgentLogo: () => null,
    },
    '@/lib/motion': { pressMotion: '' },
    '@/components/ui/sheet': { Sheet: () => null, SheetContent: passthrough, SheetTitle: passthrough, SheetTrigger: passthrough },
  })
  const html = renderToStaticMarkup(h(NavOnDepartment, { account: null }))
  const marked = [...html.matchAll(/<a href="([^"]+)"[^>]*aria-current="page"/g)].map(([, href]) => href)
  assert.deepEqual(marked, ['/departments'])
})
