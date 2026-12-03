import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const code = ts.transpileModule(fs.readFileSync(new URL('../components/admin/academic-year-manager.tsx', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText
const loaded = { exports: {} }
const mocks = {
  'next/navigation': { useRouter: () => ({ refresh() {} }) },
  '@/app/admin/academic-year/actions': {},
  '@/components/admin/campus-map-image-controls': { CampusMapImageControls: ({ hasMap }) => createElement('button', { type: 'button' }, hasMap ? 'Replace image' : 'Upload image') },
  '@/components/ui/button': { Button: props => createElement('button', props), buttonVariants: () => 'outline' },
  '@/lib/datetime': { formatDate: value => value },
}
new Function('module', 'exports', 'require', code)(loaded, loaded.exports, id => id in mocks ? mocks[id] : require(id))
const calendar = { id: 'calendar', label: '2026-2027', active: true, archived: false, content: '', revision: 0, published: false, image_path: null, image_updated_at: null, updated_at: '2026-11-30T00:00:00Z', indexed_chunks: 0, embedded_chunks: 0 }
const render = (props = {}) => renderToStaticMarkup(createElement(loaded.exports.AcademicYearManager, { calendar, timezone: 'Asia/Manila', ...props }))

test('empty calendar immediately shows exactly two cards, uploader and editable text with a single save action', () => {
  const html = render()
  assert.equal((html.match(/<section\b/g) ?? []).length, 2)
  assert.match(html, /Academic Calendar Image/)
  assert.match(html, /Upload image/)
  assert.match(html, /Academic Calendar Information/)
  assert.match(html, /<textarea\b/)
  assert.match(html, /h-\[500px\]/)
  assert.match(html, /resize-y overflow-y-auto overscroll-y-contain/)
  assert.doesNotMatch(html, /readOnly|readonly|<select|type="checkbox"|Create year|Set as active|Archive year|Publish calendar|Unpublish|Complete transition|Edit content|Save draft/i)
  assert.equal((html.match(/Save Changes/g) ?? []).length, 1)
})
test('saved text remains directly editable and image preview keeps full-size viewing', () => {
  const html = render({ calendar: { ...calendar, content: '# First Semester\n\n- August 12: Registration closes', published: true, revision: 1, indexed_chunks: 2, image_path: 'calendar.png' }, image: 'https://example.test/calendar.png' })
  assert.match(html, /View full size/)
  assert.match(html, /Replace image/)
  assert.match(html, /August 12: Registration closes/)
  assert.match(html, /Available to the AI assistant/)
  assert.doesNotMatch(html, /readOnly|readonly/)
})
