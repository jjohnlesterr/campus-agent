// Knowledge area helpers (lib/knowledge/areas.ts) and the page structure that uses them.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const root = fileURLToPath(new URL('../', import.meta.url))
function load(relative) {
  const filename = path.join(root, relative)
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const loaded = { exports: {} }
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`, { filename })(() => ({}), loaded, loaded.exports)
  return loaded.exports
}
const areas = load('lib/knowledge/areas.ts')

test('there are exactly two knowledge areas, mapped onto the existing access classifications', () => {
  assert.deepEqual(areas.KNOWLEDGE_AREAS.map((a) => [a.slug, a.access, a.name]), [
    ['visitor', 'public', 'Visitor Information'],
    ['enrolled', 'authenticated', 'Enrolled Student Information'],
  ])
  assert.equal(areas.areaBySlug('visitor').access, 'public')
  assert.equal(areas.areaBySlug('legacy'), null, 'legacy is a review view, not an area')
  assert.equal(areas.areaBySlug('../admin'), null)
})

test('area links and names, with unclassified collections shown as legacy', () => {
  assert.equal(areas.areaHref('public'), '/admin/knowledge/areas/visitor')
  assert.equal(areas.areaHref('authenticated'), '/admin/knowledge/areas/enrolled')
  assert.equal(areas.areaHref(null), '/admin/knowledge/areas/legacy')
  assert.equal(areas.areaName(null), 'Legacy knowledge')
  assert.equal(areas.areaForAccess(undefined), null)
})

test('only restricted content entering Visitor Information needs confirmation', () => {
  assert.equal(areas.movingIntoPublic('authenticated', 'public'), true)
  assert.equal(areas.movingIntoPublic('public', 'public'), false)
  assert.equal(areas.movingIntoPublic('authenticated', 'authenticated'), false)
  assert.equal(areas.movingIntoPublic('public', 'authenticated'), false)
  assert.equal(areas.movingIntoPublic('authenticated', null), false)
})

test('the Knowledge Library root shows the two areas; information is added inside an area without a category step', () => {
  const root_ = fs.readFileSync(path.join(root, 'app/admin/knowledge/page.tsx'), 'utf8')
  assert.match(root_, /KNOWLEDGE_AREAS\.map/)
  assert.doesNotMatch(root_, /CreateCollectionButton|AddInformationButton/, 'nothing is added outside an area')
  const areaPage = fs.readFileSync(path.join(root, 'app/admin/knowledge/areas/[area]/page.tsx'), 'utf8')
  assert.ok(areaPage.includes('<AddInformationButton area={area.access} />'))
  assert.doesNotMatch(areaPage, /CreateCollectionButton/, 'no Create category step')
  for (const text of ['Knowledge Library', 'placeholder="Search information"', 'LIBRARY_TABS.map', 'No information in this area yet.', 'InformationMenu']) assert.ok(areaPage.includes(text), text)
  const dialog = fs.readFileSync(path.join(root, 'components/admin/add-information-dialog.tsx'), 'utf8')
  for (const text of ['Add information', 'Write sections', 'Supporting PDF', 'addManualInformation', 'Upload PDF', 'Paste text', 'Save information', 'autoComplete="off"', 'Source reference', 'router.push(`/admin/documents/${result.id}`)']) assert.ok(dialog.includes(text), text)
  assert.doesNotMatch(dialog, /Category name|Document type|sourceType/, 'no category or document type is asked for')
})

test('the Legacy knowledge panel is shown only while legacy collections or uncategorized sources exist', () => {
  const page = fs.readFileSync(path.join(root, 'app/admin/knowledge/page.tsx'), 'utf8')
  assert.match(page, /\{\(legacyCount > 0 \|\| looseSources > 0\) && \(/)
  assert.ok(page.includes('const legacyCount = collections.data.filter((c) => c.access_area === null).length'))
})

test('document workflow states come from stored status and section counts; nothing implies auto-publishing', () => {
  const library = load('lib/knowledge/library.ts', { '@/lib/sources': load('lib/sources.ts') })
  const state = (status, published = 0, drafts = 0, analyzable = true) => library.documentWorkflowStatus({ status, analyzable, published, drafts }).label
  assert.equal(state('uploaded'), 'Uploaded')
  assert.equal(state('processing'), 'Analyzing')
  assert.equal(state('ready', 0, 3), 'Draft', 'analyzed sections wait for review')
  assert.equal(state('ready', 2, 1), 'Published')
  assert.equal(state('ready'), 'No sections')
  assert.equal(state('failed', 2), 'Failed')
  assert.equal(state('archived', 2), 'Archived')
  assert.equal(state('ready', 0, 0, false), 'Reference')
})

test('Knowledge Library UI says category and document; routes, tables and actions are unchanged', () => {
  const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')
  const dialogs = read('components/admin/collection-dialogs.tsx')
  for (const text of ['Create category', 'Category name', 'Edit category', 'Delete category', 'Move to category', 'Categories organize related university information']) assert.ok(dialogs.includes(text), text)
  assert.match(dialogs, /createCollection\(\{ \.\.\.input, area \}\), \(result\) => router\.push\(collectionHref\(result\.id\)\)\)/, 'opens the new category after creating it')
  assert.match(dialogs, /areaInfo\.classification/, 'shows the inherited access classification')
  const page = read('app/admin/knowledge/collections/[id]/page.tsx')
  for (const text of ['Source documents', '"Documents"', '"Published sections"', '"Draft sections"', 'No documents in this category yet.']) assert.ok(page.includes(text), text)
  assert.ok(read('components/admin/add-source-button.tsx').includes('Upload document'))
  // Bulk publishing is scoped to one document's drafts and confirmed with the count.
  const sections = read('components/admin/source-sections.tsx')
  assert.ok(sections.includes('Publish all drafts ({drafts.length})'))
  assert.match(sections, /Publish \{drafts\.length\} draft/)
  for (const file of ['components/admin/collection-dialogs.tsx', 'app/admin/knowledge/areas/[area]/page.tsx', 'app/admin/knowledge/collections/[id]/page.tsx', 'components/admin/add-source-button.tsx', 'components/admin/source-actions.tsx']) {
    assert.doesNotMatch(read(file).replace(/\/\/.*|\/\*[\s\S]*?\*\//g, ''), />[^<{]*\b[Cc]ollections?\b[^<{]*<|"[^"]*\b(?:Create|Search|Delete|Edit|Rename) collections?\b[^"]*"/, file)
  }
})
