import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { test } from 'node:test'
import ts from 'typescript'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const nodeRequire = createRequire(import.meta.url)
const testDirectory = path.dirname(fileURLToPath(import.meta.url))

// Load server modules without Next's request runtime; only auth/storage/DB are mocked.
function load(relative, mocks = {}) {
  const filename = path.resolve(testDirectory, '..', relative)
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const loadedModule = { exports: {} }
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`, { filename })(
    (id) => id in mocks ? mocks[id] : nodeRequire(id), loadedModule, loadedModule.exports,
  )
  return loadedModule.exports
}
const sources = load('lib/sources.ts')
const extract = load('lib/rag/extract.ts')
const chunk = load('lib/rag/chunk.ts')
const uploadPath = 'sources/12345678-1234-1234-1234-123456789abc.pdf'

function pdfFixture() {
  const texts = [
    ['ACADEMIC POLICIES', 'Students must submit enrollment requirements to the registrar before the semester begins.'],
    ['CAMPUS SERVICES', 'Students may visit the library during regular university hours for research and reference materials.'],
  ]
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>']
  for (let i = 0; i < texts.length; i++) {
    const stream = `BT /F1 12 Tf 40 700 Td (${texts[i][0]}) Tj 0 -24 Td (${texts[i][1]}) Tj ET`
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 7 0 R >> >> /Contents ${4 + i * 2} 0 R >>`)
    objects.push(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`)
  }
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  let body = '%PDF-1.4\n', offsets = [0]
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(body))
    body += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`
  }
  const xref = Buffer.byteLength(body)
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  body += offsets.slice(1).map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('')
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return Buffer.from(body)
}

function database(options = {}) {
  const state = { doc: null, removed: [], chunks: [], updates: [], inserts: 0, collection: null, collectionInserts: [] }
  const blob = options.blob ?? new Blob([pdfFixture()], { type: sources.PDF })
  const db = {
    storage: { from: () => ({
      upload: async (path, file) => { state.uploaded = { path, file }; return { error: options.uploadError ?? null } },
      download: async (path) => ({ data: options.downloadError ? null : state.uploaded?.path === path ? state.uploaded.file : blob, error: options.downloadError ?? null }),
      remove: async paths => { state.removed.push(...paths); return { error: options.cleanupError ?? null } },
    }) },
    from: table => {
      let operation = 'select', value
      const query = {
        select() { return query }, eq() { return query }, neq() { return query }, in() { return query }, is() { return query },
        not() { return query }, order() { return query }, limit() { return query },
        insert(v) { operation = 'insert'; value = v; return query },
        update(v) { operation = 'update'; value = v; return query },
        delete() { operation = 'delete'; return query },
        single: async () => execute(), maybeSingle: async () => execute(),
        then(resolve, reject) { return Promise.resolve(execute()).then(resolve, reject) },
      }
      function execute() {
        if (operation === 'select' && table === 'knowledge_collections') return { data: options.collection ?? state.collection, error: null }
        if (operation === 'insert' && table === 'knowledge_collections') {
          state.collectionInserts.push(value)
          if (options.collectionInsertError) return { data: null, error: options.collectionInsertError }
          state.collection = { id: '12345678-1234-4234-8234-0000000000cc', ...value }
          return { data: state.collection, error: null }
        }
        if (operation === 'select') return { data: state.doc, error: options.lookupError ?? null }
        if (operation === 'insert' && table === 'documents') {
          state.inserts++
          if (options.insertError) return { data: null, error: options.insertError }
          state.doc = { id: '12345678-1234-4234-8234-0000000000ff', ...value }
          return { data: state.doc, error: null }
        }
        if (operation === 'insert') {
          if (options.chunkError) return { error: options.chunkError }
          state.chunks.push(...value)
        }
        if (operation === 'update') {
          state.updates.push(value.status)
          if (options.failStatus === value.status) return { data: null, error: { message: 'status rejected' } }
          Object.assign(state.doc, value)
          return { data: state.doc, error: null }
        }
        if (operation === 'delete') state.chunks = []
        return { data: null, error: null }
      }
      return query
    },
  }
  const ingest = load('lib/rag/ingest.ts', {
    'server-only': {}, '@/lib/rag/chunk': chunk, '@/lib/rag/extract': extract, '@/lib/sources': sources,
    '@/lib/supabase/server': { createClient: async () => db },
    '@/lib/rag/embeddings': { embeddingsAvailable: () => false },
  })
  // Analysis is exercised here through its extraction step; draft creation and the
  // Claude overview are covered by knowledge-guides.test.mjs.
  const activeIngest = options.ingest ?? ingest
  const analyze = { analyzeSource: async (_db, id) => {
    const result = await activeIngest.ingestDocument(id)
    return result.ok ? { ok: true, pages: result.pages, created: 0, skipped: 0, overview: false } : result
  } }
  const actions = load('app/admin/documents/actions.ts', {
    'next/cache': { revalidatePath: () => {} }, 'next/navigation': { redirect: () => {} },
    '@/lib/auth': { requireAdmin: async () => { if (options.authError) throw new Error('Unauthorized') } },
    '@/lib/knowledge/analyze': analyze, '@/lib/sources': sources,
    '@/lib/knowledge/source-order': load('lib/knowledge/source-order.ts', { 'server-only': {} }),
    '@/lib/supabase/server': { createClient: async () => db },
    '@/lib/knowledge/collection-area': load('lib/knowledge/collection-area.ts', { 'server-only': {}, '@/lib/verification-format': load('lib/verification-format.ts') }),
    '@/lib/knowledge/areas': load('lib/knowledge/areas.ts'),
  })
  const input = { title: 'Upload test', sourceType: 'policy', filePath: uploadPath, fileName: 'test.pdf', fileSize: blob.size }
  return { state, input, ...actions }
}

const sourceId = '12345678-1234-4234-8234-123456789abc'

test('uploading a PDF only registers it: nothing is extracted until Analyze with AI', async () => {
  const { state, input, registerSource } = database()
  const result = await registerSource(input)
  assert.equal(result.ok, true)
  assert.equal(result.referenceOnly, false)
  assert.equal(state.doc.status, 'uploaded')
  assert.equal(state.doc.visibility, 'authenticated', 'new sources start as Enrolled Students only until an admin marks them Public')
  assert.equal(state.doc.description, null, 'description is optional')
  assert.equal(state.chunks.length, 0)
  assert.deepEqual(state.updates, [])
})

test('Analyze with AI runs real extraction/chunking and stores page/section metadata before Ready', async () => {
  const { state, input, registerSource, analyzeDocument } = database()
  await registerSource(input)
  const result = await analyzeDocument(sourceId)
  assert.equal(result.ok, true)
  assert.equal(result.pages, 2)
  assert.deepEqual(state.updates, ['processing', 'ready'])
  assert.deepEqual(state.chunks.map(c => c.page_number), [1, 2])
  assert.deepEqual(state.chunks.map(c => c.section_title), ['ACADEMIC POLICIES', 'CAMPUS SERVICES'])
  assert.equal(state.chunks[0].metadata.page_count, 2)
  assert.equal(state.chunks[0].embedding, null)
})

test('Knowledge Library uploads are PDF only: PNG and JPEG files are rejected and no source is saved', async () => {
  for (const [bytes, extension] of [
    [Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jF2kAAAAASUVORK5CYII=', 'base64'), 'png'],
    [Buffer.from([255, 216, 255, 224, 0, 16]), 'jpg'],
  ]) {
    const { state, input, registerSource } = database({ blob: new Blob([bytes]), ingest: { ingestDocument: () => { throw new Error('Images must not be processed') } } })
    const result = await registerSource({ ...input, sourceType: 'other', filePath: uploadPath.replace('.pdf', `.${extension}`), fileName: `test.${extension}`, fileSize: bytes.length })
    assert.equal(result.ok, false)
    assert.match(result.error, /Only PDF files are supported/)
    assert.equal(state.inserts, 0)
    assert.equal(state.chunks.length, 0)
  }
  assert.deepEqual(sources.acceptedMimeTypes(), ['application/pdf'])
})

test('a new source takes the knowledge area access of its collection; legacy and uncategorized uploads start restricted', async () => {
  const collectionId = '12345678-1234-4234-8234-123456789abd'
  for (const [collection, expected] of [
    [{ name: 'Admission and Application', access_area: 'public' }, 'public'],
    [{ name: 'Academic Policies', access_area: 'authenticated' }, 'authenticated'],
    [{ name: 'Old Handbook', access_area: null }, 'authenticated'],
  ]) {
    const upload = database({ collection })
    assert.equal((await upload.registerSource({ ...upload.input, collectionId })).ok, true)
    assert.equal(upload.state.doc.visibility, expected, collection.name)
  }
  const loose = database()
  assert.equal((await loose.registerSource(loose.input)).ok, true)
  assert.equal(loose.state.doc.visibility, 'authenticated')
})

test('a collection whose name implies a source type sets it; otherwise the chosen type is required', async () => {
  const collectionId = '12345678-1234-4234-8234-123456789abd'
  const handbook = database({ collection: { name: 'Student Handbook' } })
  const withoutType = { ...handbook.input, sourceType: undefined }
  assert.equal((await handbook.registerSource({ ...withoutType, collectionId })).ok, true)
  assert.equal(handbook.state.doc.document_type, 'handbook')
  assert.equal(handbook.state.doc.collection_id, collectionId)

  // The collection's type wins over a type sent by the browser.
  const overridden = database({ collection: { name: 'Student Handbook' } })
  await overridden.registerSource({ ...overridden.input, sourceType: 'other', collectionId })
  assert.equal(overridden.state.doc.document_type, 'handbook')

  const general = database({ collection: { name: 'General References' } })
  assert.equal((await general.registerSource({ ...withoutType, collectionId })).ok, false)
  assert.equal(general.state.inserts, 0)
  await general.registerSource({ ...general.input, collectionId })
  assert.equal(general.state.doc.document_type, 'policy')

  const missing = database()
  assert.equal((await missing.registerSource({ ...missing.input, collectionId })).ok, false)
  assert.equal(missing.state.inserts, 0)
})

test('collection names map to source types only when the name is clear', () => {
  assert.equal(sources.collectionSourceType('Student Handbook'), 'handbook')
  assert.equal(sources.collectionSourceType('Academic Calendar 2026'), 'calendar')
  assert.equal(sources.collectionSourceType('Registrar Memos'), 'policy')
  assert.equal(sources.collectionSourceType('University Policies'), 'policy')
  assert.equal(sources.collectionSourceType('Announcements'), 'announcement')
  assert.equal(sources.collectionSourceType('General References'), null)
  assert.equal(sources.collectionSourceType(null), null)
})

test('a text source is stored unchanged as a plain-text file in its collection and saved as Draft', async () => {
  const collectionId = '12345678-1234-4234-8234-123456789abd'
  const { state, createTextSource } = database({ collection: { name: 'Student Handbook' } })
  const content = 'Transferees enroll at the Registrar.\n\n## Late enrollment\nLate enrollment requires approval from the Registrar.'
  const form = new FormData()
  for (const [k, v] of Object.entries({ title: 'Enrollment note', description: '  Clarifies enrollment for transferees.  ', content, referenceLabel: 'Registrar memo, Aug 2026', sourceUrl: 'https://example.edu/memo', collectionId, intent: 'draft' })) form.set(k, v)
  await createTextSource({}, form)
  assert.equal(state.doc.mime_type, 'text/plain')
  assert.equal(state.doc.document_type, 'handbook', 'the collection sets the source type')
  assert.equal(state.doc.collection_id, collectionId)
  assert.equal(state.doc.status, 'uploaded', 'Save as Draft does not analyze')
  assert.equal(state.doc.reference_label, 'Registrar memo, Aug 2026')
  assert.equal(state.doc.description, 'Clarifies enrollment for transferees.')
  assert.equal(state.doc.source_url, 'https://example.edu/memo')
  assert.match(state.doc.file_path, /^sources\/[0-9a-f-]{36}\.txt$/)
  assert.equal(await state.uploaded.file.text(), content, 'the original text is kept exactly')
  assert.equal(state.chunks.length, 0)
})

test('Organize with AI chunks a text source without pages; text before the first heading is named after the source', async () => {
  const { state, createTextSource } = database()
  const form = new FormData()
  for (const [k, v] of Object.entries({ title: 'Enrollment note', content: 'Transferees enroll at the Registrar during the first week of classes.\n\n## Late enrollment\nLate enrollment requires approval from the Registrar and a late fee.', referenceLabel: '', sourceUrl: '', visibility: 'public', collectionId: '', intent: 'organize' })) form.set(k, v)
  await createTextSource({}, form)
  assert.equal(state.doc.document_type, 'other')
  assert.equal(state.doc.collection_id, null)
  assert.equal(state.doc.visibility, 'authenticated', 'a visibility sent by the browser is ignored')
  assert.equal(state.doc.status, 'ready')
  assert.deepEqual(state.chunks.map(c => c.section_title), ['Enrollment note', 'Late enrollment'])
  assert(state.chunks.every(c => c.page_number === null && c.metadata.page_count === undefined))
})

test('text sources reject invalid links and have no file to replace', async () => {
  const bad = database()
  const form = new FormData()
  for (const [k, v] of Object.entries({ title: 'Enrollment note', content: 'Verified enrollment text.', referenceLabel: '', sourceUrl: 'javascript:alert(1)', collectionId: '', intent: 'draft' })) form.set(k, v)
  const result = await bad.createTextSource({}, form)
  assert.match(result.error, /https/)
  assert.equal(bad.state.inserts, 0)
  assert.equal(bad.state.uploaded, undefined)

  const text = database()
  text.state.doc = { id: sourceId, file_path: 'sources/12345678-1234-1234-1234-123456789abd.txt', mime_type: 'text/plain', document_type: 'other', status: 'ready' }
  const replaced = await text.replaceSourceFile(sourceId, { filePath: uploadPath, fileName: 'new.pdf', fileSize: 10 })
  assert.equal(replaced.ok, false)
  assert.equal(text.state.doc.mime_type, 'text/plain')
})

test('the campus map cannot be registered as a Knowledge Library source (it belongs to Admin › Campus Map)', async () => {
  const { state, input, registerSource } = database()
  const result = await registerSource({ ...input, sourceType: 'campus_map' })
  assert.equal(result.ok, false)
  assert.equal(state.doc, null, 'no documents row is created')
  assert.equal(state.inserts, 0)
  assert.equal(state.chunks.length, 0)
})

test('analyzing a damaged PDF marks it failed and never reports success', async () => {
  const { state, input, registerSource, analyzeDocument } = database({ blob: new Blob(['%PDF-1.4\n%%EOF']) })
  assert.equal((await registerSource(input)).ok, true)
  const result = await analyzeDocument(sourceId)
  assert.equal(result.ok, false)
  assert.equal(state.doc.status, 'failed')
  assert.equal(state.chunks.length, 0)
  assert.deepEqual(state.removed, [])
})

for (const [name, options] of [
  ['missing Storage file', { downloadError: { message: 'not found' } }],
  ['failed database insert', { insertError: { message: 'RLS rejected insert' } }],
  ['invalid file signature', { blob: new Blob(['not a PDF']) }],
]) test(`${name} cannot report success and cleans the unregistered file`, async () => {
  const { state, input, registerSource } = database(options)
  const result = await registerSource(input)
  assert.equal(result.ok, false)
  assert.equal(state.doc, null)
  assert.deepEqual(state.removed, [uploadPath])
})

for (const [name, options] of [
  ['chunk persistence fails', { chunkError: { message: 'write failed' } }],
  ['Ready status update fails', { failStatus: 'ready' }],
  ['processing throws', { ingest: { ingestDocument: async () => { throw new Error('unexpected failure') } } }],
]) test(`${name} during analysis leaves a recoverable failed source, never success`, async () => {
  const { state, input, registerSource, analyzeDocument } = database(options)
  assert.equal((await registerSource(input)).ok, true)
  const result = await analyzeDocument(sourceId)
  assert.equal(result.ok, false)
  assert.equal(state.doc.status, 'failed')
  assert.deepEqual(state.removed, [])
})

test('cleanup cannot remove referenced files or the existing handbook path', async () => {
  const { state, input, registerSource, discardUnregisteredSource } = database()
  assert.equal((await registerSource(input)).ok, true)
  assert.equal(await discardUnregisteredSource(input.filePath), false)
  assert.equal(await discardUnregisteredSource('Information-WUP.pdf'), false)
  assert.deepEqual(state.removed, [])
  assert.equal((await registerSource(input)).ok, false)
  assert.equal(state.inserts, 1)
})

test('auth is still required for registration, analysis, archive, delete and cleanup', async () => {
  const { state, input, registerSource, discardUnregisteredSource, analyzeDocument, archiveDocument, deleteDocument } = database({ authError: true })
  await assert.rejects(registerSource(input), /Unauthorized/)
  await assert.rejects(analyzeDocument(sourceId), /Unauthorized/)
  await assert.rejects(archiveDocument(sourceId), /Unauthorized/)
  await assert.rejects(deleteDocument(sourceId), /Unauthorized/)
  await assert.rejects(discardUnregisteredSource(uploadPath), /Unauthorized/)
  assert.equal(state.inserts, 0)
  assert.deepEqual(state.removed, [])
})

test('editing source details changes only the title and description', async () => {
  const { state, input, registerSource, updateSourceDetails } = database({ failStatus: 'no-such-status' })
  await registerSource({ ...input, description: 'Old note' })
  const before = structuredClone(state.doc)
  const id = state.doc.id
  assert.deepEqual(await updateSourceDetails(id, { title: '  WUP Handbook – Section 1  ', description: '   ' }), { ok: true })
  assert.equal(state.doc.title, 'WUP Handbook – Section 1', 'trimmed')
  assert.equal(state.doc.description, null, 'an empty description is cleared')
  const { title, description, ...rest } = state.doc
  const { title: oldTitle, description: oldDescription, ...restBefore } = before
  assert.deepEqual(rest, restBefore, 'file, type, status and analysis data are unchanged')
  assert.notEqual(title + description, oldTitle + oldDescription)
  // A blank title is refused without writing.
  const updates = state.updates.length
  assert.equal((await updateSourceDetails(id, { title: '   ', description: 'x' })).ok, false)
  assert.equal(state.updates.length, updates)
})

// Add information: one form per knowledge area. No category or document type is asked for.
const GENERAL = { id: '12345678-1234-4234-8234-0000000000aa', name: 'General University Information', access_area: 'public' }
const pdfInfo = (blob) => ({ title: 'Admission Requirements', description: ' Requirements for new applicants. ', filePath: uploadPath, fileName: 'admission.pdf', fileSize: blob.size })

test('Add information (PDF) files into the area\'s existing internal category with its access, as an Uploaded "other" document', async () => {
  const upload = database({ collection: GENERAL })
  const result = await upload.registerInformation({ area: 'public', ...pdfInfo(new Blob([pdfFixture()])) })
  assert.equal(result.ok, true)
  assert.equal(upload.state.collectionInserts.length, 0, 'the existing General University Information category is reused')
  assert.equal(upload.state.doc.collection_id, GENERAL.id)
  assert.equal(upload.state.doc.visibility, 'public')
  assert.equal(upload.state.doc.document_type, 'other')
  assert.equal(upload.state.doc.status, 'uploaded', 'nothing is analyzed or published on save')
  assert.equal(upload.state.doc.description, 'Requirements for new applicants.')
})

test('the first information in an empty area creates one internal category named after the area', async () => {
  const upload = database()
  assert.equal((await upload.registerInformation({ area: 'authenticated', ...pdfInfo(new Blob([pdfFixture()])) })).ok, true)
  assert.deepEqual(upload.state.collectionInserts.map((c) => [c.name, c.access_area]), [['Enrolled Student Information', 'authenticated']])
  assert.equal(upload.state.doc.collection_id, '12345678-1234-4234-8234-0000000000cc')
  assert.equal(upload.state.doc.visibility, 'authenticated')
})

test('a failed PDF save leaves no file and no record; an invalid area is refused', async () => {
  const blob = new Blob([pdfFixture()])
  const insertFails = database({ collection: GENERAL, insertError: { message: 'insert failed' } })
  assert.equal((await insertFails.registerInformation({ area: 'public', ...pdfInfo(blob) })).ok, false)
  assert.deepEqual(insertFails.state.removed, [uploadPath])

  const noCategory = database({ collectionInsertError: { code: '42501', message: 'denied' } })
  assert.equal((await noCategory.registerInformation({ area: 'authenticated', ...pdfInfo(blob) })).ok, false)
  assert.deepEqual(noCategory.state.removed, [uploadPath])
  assert.equal(noCategory.state.inserts, 0)

  const badArea = database({ collection: GENERAL })
  assert.equal((await badArea.registerInformation({ area: 'everyone', ...pdfInfo(blob) })).ok, false)
  assert.equal(badArea.state.inserts, 0)
  assert.deepEqual(badArea.state.removed, [uploadPath])
})

const REQUEST = '12345678-1234-4234-8234-0000000000dd'
const textInfo = { area: 'authenticated', requestId: REQUEST, title: 'Grading System', description: '', content: '## Passing grade\nThe passing grade is 3.00.\n\n## INC\nComplete within one year.', referenceLabel: 'Student Handbook 2026, p. 12', sourceUrl: '' }

test('Add information (text) stores the text unchanged in the area with its access; a repeated submission returns the same entry', async () => {
  const text = database()
  const first = await text.addTextInformation(textInfo)
  assert.equal(first.ok, true)
  assert.equal(text.state.doc.file_path, `sources/${REQUEST}.txt`)
  assert.equal(text.state.doc.mime_type, 'text/plain')
  assert.equal(text.state.doc.visibility, 'authenticated')
  assert.equal(text.state.doc.document_type, 'other')
  assert.equal(text.state.doc.status, 'uploaded')
  assert.equal(text.state.doc.reference_label, 'Student Handbook 2026, p. 12')
  assert.equal(await text.state.uploaded.file.text(), textInfo.content.trim())
  const again = await text.addTextInformation(textInfo)
  assert.deepEqual(again, first, 'double submit → same document')
  assert.equal(text.state.inserts, 1)
  assert.equal(text.state.collectionInserts.length, 1)
})

test('Add information (text) validates title and content, and removes the text file if the record fails', async () => {
  const text = database({ collection: GENERAL })
  assert.deepEqual(await text.addTextInformation({ ...textInfo, title: ' ' }), { ok: false, error: 'Enter a title (at least 2 characters).' })
  assert.deepEqual(await text.addTextInformation({ ...textInfo, content: '   ' }), { ok: false, error: 'Add the information text (at least 10 characters).' })
  assert.equal(text.state.inserts, 0)
  const fails = database({ collection: GENERAL, insertError: { message: 'insert failed' } })
  assert.equal((await fails.addTextInformation({ ...textInfo, area: 'public' })).ok, false)
  assert.deepEqual(fails.state.removed, [`sources/${REQUEST}.txt`])
})

const MANUAL_REQUEST = '12345678-1234-4234-8234-0000000000ee'
test('Add information (write sections) creates a Ready entry with no file to analyze; a repeated submission returns the same entry', async () => {
  const manual = database()
  const info = { area: 'public', requestId: MANUAL_REQUEST, title: 'Admission FAQ', description: 'Common admission questions' }
  const first = await manual.addManualInformation(info)
  assert.equal(first.ok, true)
  assert.equal(manual.state.doc.status, 'ready', 'nothing to extract')
  assert.equal(manual.state.doc.file_name, 'manual-information.txt')
  assert.equal(manual.state.doc.mime_type, 'text/plain')
  assert.equal(manual.state.doc.visibility, 'public')
  assert.equal(await manual.state.uploaded.file.text(), 'Admission FAQ\n\nCommon admission questions')
  assert.deepEqual(await manual.addManualInformation(info), first)
  assert.equal(manual.state.inserts, 1)
  assert.deepEqual(await manual.addManualInformation({ ...info, requestId: '12345678-1234-4234-8234-0000000000ef', title: ' ' }), { ok: false, error: 'Enter a title (at least 2 characters).' })
})

test('manual information is recognized by its reserved file name only', () => {
  const sourcesLib = load('lib/sources.ts')
  assert.equal(sourcesLib.isManualEntry({ mime_type: 'text/plain', file_name: 'manual-information.txt' }), true)
  assert.equal(sourcesLib.isManualEntry({ mime_type: 'text/plain', file_name: 'Grading-System.txt' }), false)
  assert.equal(sourcesLib.isManualEntry({ mime_type: 'application/pdf', file_name: 'manual-information.txt' }), false)
})
