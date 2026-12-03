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
const { ConversationActions } = load('components/student/conversation-actions.tsx', {
  '@/app/app/(shell)/chat/actions': { deleteConversation: none, renameConversation: none },
  'next/navigation': { useRouter: () => ({ replace() {} }) },
  '@/components/ui/button': { Button: passthrough },
  '@/components/ui/dialog': { Dialog: none, DialogClose: none, DialogContent: none, DialogDescription: none, DialogFooter: none, DialogHeader: none, DialogTitle: none },
  '@/components/ui/input': { Input: none },
  '@/components/ui/label': { Label: none },
  '@/lib/ai/chat-types': { CONVERSATION_DELETED_EVENT: 'deleted' },
  // Render the trigger only (the menu popup is portalled).
  '@base-ui/react/menu': { Menu: { Root: passthrough, Trigger: ({ children, ...props }) => h('button', props, children), Portal: none, Positioner: none, Popup: none, Item: none } },
})

function trigger(active) {
  const html = renderToStaticMarkup(h(ConversationActions, { conversation: { id: 'a', title: 'How do I enroll?' }, active, onDeleted() {}, onRenamed() {} }))
  return html.match(/<button[^>]*class="([^"]*)"/)[1]
}

test('the menu button appears on hover and keyboard focus for other conversations', () => {
  const cls = trigger(false).split(/\s+/)
  // Regression: a missing space once fused two classes and hid the button on hover.
  for (const c of cls) assert.ok(!/opacity-100\S*hover:/.test(c) || c.startsWith('[@media'), c)
  assert.ok(cls.includes('[@media(hover:hover)]:opacity-0'))
  assert.ok(cls.includes('[@media(hover:hover)]:group-hover:opacity-100'))
  assert.ok(cls.includes('[@media(hover:hover)]:group-focus-within:opacity-100'))
  assert.ok(cls.includes('data-popup-open:opacity-100'))
})

test('the menu button stays visible for the open conversation', () => {
  assert.ok(!trigger(true).includes('opacity-0'))
})
