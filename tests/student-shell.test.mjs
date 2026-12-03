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
const h = React.createElement

function load(relative, mocks = {}) {
  const filename = path.join(root, relative)
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  const loaded = { exports: {} }
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`, { filename })((id) => (id in mocks ? mocks[id] : nodeRequire(id)), loaded, loaded.exports)
  return loaded.exports
}

const passthrough = ({ children }) => h(React.Fragment, null, children)
const none = () => null
const asElement = (tag) => ({ children, render, ...props }) => (render ? React.cloneElement(render, props, children ?? render.props.children) : h(tag, props, children))
const { StudentShell } = load('components/student/student-shell.tsx', {
  'next/link': { default: ({ href, children, className, 'aria-label': label, 'aria-current': current }) => h('a', { href, className, 'aria-label': label, 'aria-current': current }, children) },
  'next/navigation': { usePathname: () => '/app/academic-calendar', useRouter: () => ({ push() {} }) },
  // Popups are portalled; render triggers only.
  '@base-ui/react/menu': { Menu: { Root: passthrough, Trigger: asElement('button'), Portal: none, Positioner: none, Popup: none, Item: none } },
  '@base-ui/react/tooltip': { Tooltip: { Provider: passthrough, Root: passthrough, Trigger: asElement('span'), Portal: none, Positioner: none, Popup: none } },
  '@/components/auth/sign-out-dialog': { SignOutDialog: none },
  '@/components/shared/logo': { Logo: () => h('span', null, 'WupAgent'), LogoMark: none },
  '@/components/student/conversation-actions': { ConversationActions: none },
  '@/components/student/user-avatar': load('components/student/user-avatar.tsx'),
  // Render only the desktop sidebar, not the mobile drawer copy.
  '@/components/ui/sheet': { Sheet: none, SheetContent: none, SheetTitle: none, SheetTrigger: none },
  '@/lib/sidebar': load('lib/sidebar.ts'),
})

const props = (extra = {}) => ({
  assistantName: 'WupAgent',
  user: { name: 'Juan Dela Cruz', detail: 'juan@example.test' },
  recentConversations: [
    { id: 'a', title: 'Older question', pinned: false },
    { id: 'b', title: 'Pinned question', pinned: true },
  ],
  children: null,
  ...extra,
})
const links = (html) => [...html.matchAll(/<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map(([, href, inner]) => [href, inner.replace(/<[^>]+>/g, '').trim()])

test('Campus information lists Academic Calendar instead of Announcements', () => {
  const html = renderToStaticMarkup(h(StudentShell, props()))
  const nav = links(html).filter(([href]) => href.startsWith('/app/') && !href.startsWith('/app/chat'))
  assert.deepEqual(nav.map(([href, label]) => `${label} → ${href}`), [
    'School Guides → /app/guides',
    'Departments → /app/departments',
    'Campus Map → /app/map',
    'Academic Calendar → /app/academic-calendar',
  ])
  assert.doesNotMatch(html, /announcements/i)
  assert.match(html, /<a href="\/app\/academic-calendar"[^>]*aria-current="page"/)
})

test('pinned conversations are listed first with a pin marker', () => {
  const html = renderToStaticMarkup(h(StudentShell, props()))
  const chats = links(html).filter(([href]) => href.startsWith('/app/chat/'))
  assert.deepEqual(chats, [['/app/chat/b', 'Pinned: Pinned question'], ['/app/chat/a', 'Older question']])
})

test('the account area shows initials, name, email and a menu button', () => {
  const html = renderToStaticMarkup(h(StudentShell, props()))
  assert.match(html, />JC</)
  assert.match(html, /Juan Dela Cruz/)
  assert.match(html, /juan@example\.test/)
  assert.match(html, /aria-label="Account menu"/)
})

test('collapsed, the rail keeps icon links with accessible names and hides the conversation list', () => {
  const html = renderToStaticMarkup(h(StudentShell, props({ initialCollapsed: true })))
  for (const label of ['New conversation', 'School Guides', 'Academic Calendar', 'Recent conversations', 'Expand sidebar']) {
    assert.match(html, new RegExp(`aria-label="${label}"`), label)
  }
  assert.doesNotMatch(html, /Older question/)
  assert.match(html, /aria-label="Account menu for Juan Dela Cruz"/)
  assert.match(html, /w-\[4\.25rem\]/)
})
