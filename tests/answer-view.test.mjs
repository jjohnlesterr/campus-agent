import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const nodeRequire = createRequire(import.meta.url)
const code = ts.transpileModule(fs.readFileSync(new URL('../components/assistant/answer-view.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText
function loadTs(relative) {
  const out = ts.transpileModule(fs.readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const m = { exports: {} }
  vm.runInThisContext(`(function(require,module,exports){${out}\n})`)(nodeRequire, m, m.exports)
  return m.exports
}
const mocks = {
  '@/lib/ai/answer-types': loadTs('lib/ai/answer-types.ts'),
  '@/lib/ai/answer-links': loadTs('lib/ai/answer-links.ts'),
  'next/link': { default: ({ children, href }) => React.createElement('a', { href }, children) },
  '@/components/assistant/simple-markdown': { SimpleMarkdown: ({ text }) => React.createElement('span', null, text) },
  '@/components/ui/button': { buttonVariants: () => '' },
  '@/lib/announcements': { safeSourceUrl: () => null },
}
const loaded = { exports: {} }
vm.runInThisContext(`(function(require,module,exports){${code}\n})`)((id) => id in mocks ? mocks[id] : nodeRequire(id), loaded, loaded.exports)
const { AnswerView } = loaded.exports
const complete = {
  status: 'answered', summary: 'Pay ₱100 at the Treasurer’s Office.', steps: ['Request COG at the Registrar’s Office.'], requirements: [], details: 'Same-day or next-day processing.', gaps: '',
  sources: [{ label: 'University FAQ — Pages 2, 3', documentTitle: 'University FAQ', pageNumber: 2, sectionTitle: 'Documents and Academic Requests' }],
}
const render = (answer, variant) => renderToStaticMarkup(React.createElement(AnswerView, { answer, variant }))

test('complete student and public answers show details/citations without a warning or disclaimer', () => {
  for (const variant of ['student', 'public']) {
    const html = render({ ...complete, gaps: 'A stale limitation that does not belong on a full answer.' }, variant)
    assert.match(html, /₱100/)
    assert.match(html, /Same-day or next-day/)
    assert.match(html, /University FAQ — Pages 2, 3/)
    assert.doesNotMatch(html, /Not covered|stale limitation|confirm with the responsible/i)
  }
})

test('partial answers in both surfaces show specific omissions in the answer language, without a handbook box', () => {
  const gaps = 'Hindi tinutukoy sa available university information ang eksaktong replacement fee.'
  for (const variant of ['student', 'public']) {
    const html = render({ ...complete, status: 'partial', summary: 'Pumunta sa OSA para sa replacement form.', gaps }, variant)
    assert.match(html, /Pumunta sa OSA/)
    assert.ok(html.includes(gaps))
    assert.doesNotMatch(html, /Not covered|For exact procedures|rounded-lg border bg-muted/)
    assert.match(html, /University FAQ — Pages 2, 3/)
  }
})

test('no-source fallback remains distinct from a cited partial answer', () => {
  const html = render({ ...complete, status: 'not_found', summary: 'No reliable university source was found.', sources: [], steps: [], details: '' }, 'student')
  assert.match(html, /No reliable university source was found/)
  assert.doesNotMatch(html, /University FAQ|Source:|Not covered/)
})

test('public answers link to the public Campus Map, Departments and Calendar, and hide account-only pages', () => {
  const map = render({ ...complete, location: { buildingNumbers: [12], mapAvailable: true } }, 'public')
  assert.match(map, /href="\/campus-map#building-12"/)
  assert.doesNotMatch(map, /href="\/app\//)
  const departments = render({ ...complete, link: { label: 'View departments', href: '/app/departments' } }, 'public')
  assert.match(departments, /href="\/departments"/)
  const calendar = render({ ...complete, link: { label: 'View academic calendar', href: '/academic-year/2026-2027' } }, 'public')
  assert.match(calendar, /href="\/academic-year\/2026-2027"/)
  for (const href of ['/app/announcements', '/app/profile', '/signup', 'https://evil.example/x']) {
    const html = render({ ...complete, link: { label: 'Hidden', href } }, 'public')
    assert.doesNotMatch(html, /Hidden/, href + ' must not be offered to public visitors')
  }
})

test('student answers keep their in-app links', () => {
  const map = render({ ...complete, location: { buildingNumbers: [3, 4], mapAvailable: true } }, 'student')
  assert.match(map, /href="\/app\/map"/)
  const announcements = render({ ...complete, link: { label: 'View all announcements', href: '/app/announcements' } }, 'student')
  assert.match(announcements, /href="\/app\/announcements"/)
})
