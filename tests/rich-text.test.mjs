// Rich knowledge sections: paste cleanup (Word, Excel, Google Docs/Sheets, web, TSV), the
// server-side sanitizer (XSS), retrieval text for search and Claude, legacy compatibility,
// School Guides grouping, and retrieval of rich sections.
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
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const loaded = { exports: {} }
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`, { filename })((id) => id in mocks ? mocks[id] : nodeRequire(id), loaded, loaded.exports)
  return loaded.exports
}
const tables = load('lib/knowledge/tables.ts')
const rich = load('lib/knowledge/rich-text.ts', { '@/lib/knowledge/tables': tables })
const topics = load('lib/knowledge/topics.ts', { '@/lib/knowledge/tables': tables })
const paste = (html) => rich.sanitizeRichHtml(rich.cleanPastedHtml(html))

test('malicious HTML is removed: scripts, event handlers, dangerous URLs, embeds and styles', () => {
  const out = rich.sanitizeRichHtml(`
    <p onclick="steal()" style="color:red">Hello <script>alert(1)</script><img src=x onerror=alert(1)></p>
    <iframe src="https://evil.example"></iframe><object data="x"></object><embed src="x"><svg onload="alert(1)"><text>svg</text></svg>
    <form action="https://evil.example"><input value="x"></form><style>p{}</style>
    <p><a href="javascript:alert(1)">js</a> <a href=" JaVaScRiPt:alert(1)">js2</a> <a href="data:text/html,x">data</a>
    <a href="vbscript:x">vb</a> <a href="https://ok.example/a?b=1" target="_self" onmouseover="x">ok</a> <a href="mailto:registrar@wup.edu.ph">mail</a></p>
    <table border="1" onclick="x"><tr><td colspan="2" style="x" data-x="1">A</td></tr></table>`)
  assert.doesNotMatch(out, /script|onclick|onerror|onload|onmouseover|style=|<img|iframe|object|embed|<svg|<form|<input|javascript:|vbscript:|data:|target=|data-x|border=/i)
  assert.match(out, /<a href="https:\/\/ok\.example\/a\?b=1">ok<\/a>/)
  assert.match(out, /<a href="mailto:registrar@wup\.edu\.ph">mail<\/a>/)
  assert.match(out, /<td colspan="2">A<\/td>/)
  assert.match(out, />js<\/a>|js /, 'unsafe links keep their text')
  assert.equal(rich.sanitizeRichHtml(out), out, 'sanitizing is stable')
})

test('safeUrl allows only http(s), mailto and tel', () => {
  assert.equal(rich.safeUrl('https://wup.edu.ph'), 'https://wup.edu.ph')
  assert.equal(rich.safeUrl('tel:+63451234567'), 'tel:+63451234567')
  for (const bad of ['javascript:alert(1)', 'java\u0000script:alert(1)', 'data:text/html,x', 'file:///etc/passwd', '//evil.example', '']) assert.equal(rich.safeUrl(bad), null, bad)
})

test('Word HTML: styling is stripped; headings, bold, numbered and nested lists are kept in order', () => {
  const word = `<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><style>p.MsoNormal{}</style></head><body><!--StartFragment-->
<h1 style="mso-list:none"><span style="font-family:Calibri">Leave of Absence</span></h1>
<p class=MsoNormal><b><span style="font-size:12pt">Requirements</span></b><o:p></o:p></p>
<p class=MsoListParagraphCxSpFirst style="mso-list:l0 level1 lfo1"><![if !supportLists]><span>1.<span style="font:7pt">&nbsp;&nbsp;</span></span><![endif]>Submit the request form.</p>
<p class=MsoListParagraphCxSpMiddle style="mso-list:l0 level2 lfo1"><![if !supportLists]><span>a.<span>&nbsp;</span></span><![endif]>Signed by the Dean.</p>
<p class=MsoListParagraphCxSpLast style="mso-list:l0 level1 lfo1"><![if !supportLists]><span>2.<span>&nbsp;</span></span><![endif]>Pay ₱150.00 at the Cashier.</p>
<p class=MsoNormal>Processing takes 3–5 working days.</p><!--EndFragment--></body></html>`
  const out = paste(word)
  assert.doesNotMatch(out, /mso|class=|style=|<o:p|font-family|StartFragment|supportLists|<span/i)
  assert.match(out, /<h2>Leave of Absence<\/h2>/)
  assert.match(out, /<strong>Requirements<\/strong>/)
  assert.match(out, /<ol><li>(<p>)?Submit the request form\.(<\/p>)?<ol[^>]*><li>Signed by the Dean\.<\/li><\/ol><\/li><li>Pay ₱150\.00 at the Cashier\.<\/li><\/ol>/)
  assert.doesNotMatch(out, /1\.\s*Submit|a\.\s*Signed/, 'Word list markers are not duplicated as text')
  assert.ok(out.indexOf('Requirements') < out.indexOf('Submit') && out.indexOf('Cashier') < out.indexOf('Processing'), 'order kept')
})

test('Excel / Word tables become real tables with headers, merged cells and exact values', () => {
  const excel = `<html><body><!--StartFragment--><table border=0 cellpadding=0 style='border-collapse:collapse'>
<col width=120><tr height=20><td class=xl65 rowspan=2>Program</td><td class=xl66 colspan=2 style='text-align:center'>Tuition (per unit)</td></tr>
<tr><td class=xl65>1st Sem</td><td class=xl65>2nd Sem</td></tr>
<tr><td>BS Nursing</td><td align=right>₱1,250.00</td><td>₱1,300.50</td></tr>
<tr><td>BS Accountancy</td><td>1.25</td><td>2026-06-15</td></tr><!--EndFragment--></table></body></html>`
  const out = paste(excel)
  assert.doesNotMatch(out, /class=|style=|<col|height=|width=|border=/)
  assert.match(out, /<td rowspan="2">Program<\/td><td colspan="2">Tuition \(per unit\)<\/td>/)
  for (const value of ['₱1,250.00', '₱1,300.50', '1.25', '2026-06-15', 'BS Accountancy']) assert.ok(out.includes(`>${value}<`), value)
  const node = rich.richNodes(out).find((n) => n.kind === 'element' && n.tag === 'table')
  const grid = rich.tableGrid(node).rows
  assert.deepEqual(grid[0], ['Program', 'Tuition (per unit)', 'Tuition (per unit)'], 'merged header repeated in every column it covers')
  assert.deepEqual(grid[1], ['Program', '1st Sem', '2nd Sem'])
  assert.deepEqual(grid[2], ['BS Nursing', '₱1,250.00', '₱1,300.50'])
})

test('Google Docs and Google Sheets HTML keep bold/italic and table header cells', () => {
  const gdocs = `<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><p dir="ltr"><span style="font-weight:700">Deadline:</span><span style="font-weight:400"> June 15, 2026 </span><span style="font-style:italic">(final)</span></p><ul><li dir="ltr"><p dir="ltr"><span>Bring your ID</span></p></li></ul></b>`
  const out = paste(gdocs)
  assert.match(out, /<p><strong>Deadline:<\/strong> June 15, 2026 <em>\(final\)<\/em><\/p>/)
  assert.match(out, /<ul><li>(<p>)?Bring your ID(<\/p>)?<\/li><\/ul>/)
  assert.doesNotMatch(out, /docs-internal|dir=|style=/)
  const sheets = `<google-sheets-html-origin><table xmlns="http://www.w3.org/1999/xhtml" data-sheets-root="1"><colgroup><col width="100"></colgroup><tbody><tr><th>Year</th><th>Dean's List GWA</th></tr><tr><td>2026</td><td>1.75</td></tr></tbody></table>`
  const sheet = paste(sheets)
  assert.match(sheet, /<th>Year<\/th><th>Dean&#x27;s List GWA<\/th>|<th>Year<\/th><th>Dean's List GWA<\/th>/)
  assert.match(sheet, /<td>2026<\/td><td>1\.75<\/td>/)
})

test('plain tab-separated text (TSV) becomes a table; quoted cells keep tabs and line breaks', () => {
  const html = rich.tsvToTableHtml('Item\tFee\tNotes\nTranscript\t₱150.00\t"Claim in\n5 days"\nDiploma\t₱300.00\t')
  assert.ok(html)
  const grid = rich.tableGrid(rich.richNodes(html).find((n) => n.tag === 'table'))
  assert.equal(grid.header, false, 'every pasted row stays a data row; the admin can toggle the header row')
  assert.deepEqual(grid.rows, [['Item', 'Fee', 'Notes'], ['Transcript', '₱150.00', 'Claim in\n5 days'], ['Diploma', '₱300.00', '']])
  assert.equal(rich.tsvToTableHtml('Just one line of text'), null)
  assert.equal(rich.tsvToTableHtml('Paragraph one\n\nParagraph two'), null)
})

test('retrieval text keeps headings, steps and table header-to-cell relationships for search and Claude', () => {
  const html = rich.sanitizeRichHtml('<h2>Fees</h2><ol><li>Pay at the Cashier.</li><li>Claim after 5 days.</li></ol><table><tbody><tr><th>Item</th><th>Fee</th></tr><tr><td>TOR</td><td>₱150.00</td></tr><tr><td colspan="2">Free for graduating students</td></tr></tbody></table><p>See <a href="https://wup.edu.ph/fees">fee schedule</a>.</p>')
  const text = rich.richToRetrievalText(html)
  assert.doesNotMatch(text, /<[a-z]/i, 'no HTML reaches Claude')
  assert.match(text, /Fees/)
  assert.match(text, /1\. Pay at the Cashier\.\n2\. Claim after 5 days\./)
  assert.match(text, /\| Item \| Fee \|/)
  assert.match(text, /\| TOR \| ₱150\.00 \|/)
  assert.match(text, /\| Free for graduating students \| Free for graduating students \|/)
  assert.match(text, /fee schedule \(https:\/\/wup\.edu\.ph\/fees\)|fee schedule/)
  assert.equal(rich.richToRetrievalText('Legacy **plain** text\n- item'), 'Legacy **plain** text\n- item', 'extracted text unchanged')
})

test('legacy extracted text opens in the editor with its lists and tables, and plain text is not mistaken for HTML', () => {
  const legacy = 'Requirements:\n- Form 137\n- Two ID photos\n\n| Item | Fee |\n| --- | --- |\n| TOR | ₱150.00 |'
  const html = rich.contentToEditorHtml(legacy)
  assert.match(html, /<ul><li>(<p>)?Form 137/)
  assert.match(html, /<th>(<p>)?Item/)
  assert.match(html, /₱150\.00/)
  assert.equal(rich.isRichContent(legacy), false)
  assert.equal(rich.isRichContent('<p>x</p>'), true)
  assert.equal(rich.isRichContent('Grades < 75 fail'), false)
  assert.equal(rich.normalizeSectionContent('<p> </p><p><br></p>'), '')
  assert.equal(rich.normalizeSectionContent('Plain answer'), 'Plain answer', 'plain text still accepted')
})

test('School Guides group published entries by knowledge area, in admin order; drafts and empty entries never appear', () => {
  const guides = load('lib/knowledge/school-guides.ts', { 'server-only': {} })
  const collections = [{ id: 'v', access_area: 'public' }, { id: 'e', access_area: 'authenticated' }, { id: 'legacy', access_area: null }]
  const sources = [
    { id: 's2', title: 'Tuition', description: null, collection_id: 'v', sort_order: 2 },
    { id: 's1', title: 'Admission FAQ', description: 'Common questions', collection_id: 'v', sort_order: 1 },
    { id: 's3', title: 'Grading System', description: null, collection_id: 'e', sort_order: 1 },
    { id: 's4', title: 'No published sections', description: null, collection_id: 'e', sort_order: 2 },
  ]
  const sections = [
    { id: 'a', title: 'How do I apply?', description: null, source_document_id: 's1', collection_id: null },
    { id: 'b', title: 'Fees', description: null, source_document_id: 's2', collection_id: null },
    { id: 'c', title: 'INC', description: null, source_document_id: 's3', collection_id: null },
    { id: 'd', title: 'Office hours', description: null, source_document_id: 's3', collection_id: null },
    { id: 'm', title: 'Old manual entry', description: null, source_document_id: null, collection_id: 'legacy' },
  ]
  const areas = guides.groupGuideAreas(sections, sources, collections)
  assert.deepEqual(areas.map((a) => [a.name, a.entries.map((e) => e.title)]), [
    ['Visitor Information', ['Admission FAQ', 'Tuition']],
    ['Enrolled Student Information', ['Grading System']],
    ['Other guides', ['Old manual entry']],
  ])
  assert.equal(areas[1].entries[0].sections, 2)
  // A guest receives only public rows from RLS: the restricted area is simply absent.
  const guest = guides.groupGuideAreas(sections.filter((s) => ['s1', 's2'].includes(s.source_document_id)), sources.filter((s) => s.collection_id === 'v'), collections.filter((c) => c.id === 'v'))
  assert.deepEqual(guest.map((a) => a.name), ['Visitor Information'])
})

test('retrieval of a rich section sends readable text (with table values) and cites the admin source reference', async () => {
  const search = load('lib/rag/search.ts', {
    '@/lib/knowledge/rich-text': rich, '@/lib/knowledge/source-precedence': load('lib/knowledge/source-precedence.ts'), 'server-only': {}, '@/lib/knowledge/topics': topics,
    '@/lib/supabase/server': { createClient: async () => { throw Error('use the passed client') } },
  })
  const content = rich.sanitizeRichHtml('<table><tbody><tr><th>Item</th><th>Fee</th></tr><tr><td>TOR</td><td>₱150.00</td></tr></tbody></table>')
  const rows = [{ section_id: 'a', title: 'Document fees', source_id: 's', source_title: 'Registrar FAQ', source_reference: JSON.stringify({ version: 1, topic: 'fees', chunkIds: [], pages: [], note: 'Registrar Memo 2026-04' }), content, rank: 1 }]
  const passages = await search.searchKnowledge('TOR fee', { supabase: { rpc: async () => ({ data: rows, error: null }) } })
  const [passage] = passages
  assert.doesNotMatch(passage.content, /<table|<td/)
  assert.match(passage.content, /\| TOR \| ₱150\.00 \|/)
  assert.match(passage.sourceLabel, /Registrar FAQ/)
  assert.match(passage.sourceLabel, /Registrar Memo 2026-04/)
})
