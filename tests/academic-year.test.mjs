import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { test, before, after } from 'node:test'
import ts from 'typescript'
import { migratedDb, asRole } from './support/migrated-db.mjs'

const code = ts.transpileModule(fs.readFileSync(new URL('../lib/academic-year.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
const loadedModule = { exports: {} }
new Function('module', 'exports', 'require', code)(loadedModule, loadedModule.exports, createRequire(import.meta.url))
const { chunkAcademicCalendar, requestedAcademicYear, calendarQuestion } = loadedModule.exports

test('calendar chunks preserve semester, month, year and complete date/event lines', () => {
  const text = '# First Semester\n## December 2026\nDecember 19–January 3: Christmas break\n# Second Semester\n## May 2027\nMay 25–29: Final examinations\nMay 30: Semester ends'
  const chunks = chunkAcademicCalendar(text, '2026-2027')
  assert.equal(chunks.length, 2)
  assert.match(chunks[0].content, /Academic Year 2026-2027\nFirst Semester \/ December 2026/)
  assert.match(chunks[0].content, /December 19–January 3: Christmas break/)
  assert.match(chunks[1].content, /Second Semester \/ May 2027/)
  assert.doesNotMatch(chunks[1].content, /First Semester|December/)
  const long = chunkAcademicCalendar('# First Semester\n## August 2026\n' + Array.from({ length: 80 }, (_, i) => `August ${i + 1}: Registration event ${'detail '.repeat(12)}`).join('\n'), '2026-2027')
  assert.ok(long.length > 1)
  assert.ok(long.every(c => c.content.includes('First Semester / August 2026')))
  assert.equal(long.flatMap(c => c.content.match(/Registration event/g) ?? []).length, 80)
  for (const range of ['August 5', 'August 5–September 2', 'Aug. 5 to Sept. 2']) {
    const pair = chunkAcademicCalendar(`# First Semester 2026-2027\n## August 2026\n${'x'.repeat(1595)}\n${range}\n\nEnrollment and registration period`, '2026-2027')
    const event = pair.find(c => c.content.includes('Enrollment and registration period'))
    assert.ok(event.content.includes(range), range)
    assert.match(event.content, /First Semester 2026-2027 \/ August 2026/)
  }
})
test('calendar routing recognizes schedules and explicit historical years', () => {
  for (const q of ['When does enrollment start?', 'When is Christmas break?', 'When will classes resume?', 'When does the second semester end?', 'Show the academic calendar']) assert.ok(calendarQuestion(q), q)
  assert.equal(requestedAcademicYear('midterms 2025–2026'), '2025-2026')
  assert.equal(requestedAcademicYear('enrollment in academic year 2024'), '2024')
  assert.equal(requestedAcademicYear('When are classes ending in June 2027?'), null)
  assert.equal(requestedAcademicYear('When was enrollment last academic year?'), 'previous')
  assert.equal(requestedAcademicYear('When are midterms?'), null)
})

let db
const admin = '00000000-0000-4000-8000-000000000991'
const user = '00000000-0000-4000-8000-000000000992'
let first, second
before(async () => {
  db = await migratedDb()
  // pgvector is absent from PGlite. NULL embeddings use text ranking; this strict
  // placeholder only lets PostgreSQL resolve the unused vector expression.
  await db.exec(`create function extensions.test_distance(real[], real[]) returns double precision language sql immutable strict as $$ select 1::double precision $$;
    create operator extensions.<=> (leftarg = real[], rightarg = real[], function = extensions.test_distance);`)
  await db.query("insert into auth.users(id,email) values ($1,'calendar-admin@example.test'),($2,'calendar-user@example.test')", [admin, user])
  await db.query("update public.profiles set role = 'admin' where id = $1", [admin])
  // Core schema may not provision profiles through auth triggers in isolated tests.
  await db.query("insert into public.profiles(id,email,full_name,role) values ($1,'calendar-admin@example.test','Admin','admin') on conflict(id) do update set role='admin'", [admin])
  const result = await db.query("insert into public.academic_years(label) values ('2025-2026'),('2026-2027') returning id,label")
  first = result.rows.find(y => y.label === '2025-2026').id
  second = result.rows.find(y => y.label === '2026-2027').id
})
after(async () => { await db?.close() })
const save = (id, revision, text, publish = true) => asRole(db, 'authenticated', () => db.query('select public.save_academic_calendar($1,$2,$3,$4,$5::jsonb)', [id, revision, text, publish, JSON.stringify(publish ? chunkAcademicCalendar(text, id === first ? '2025-2026' : '2026-2027') : [])]), { userId: admin })
const search = (year = null) => asRole(db, 'anon', async () => (await db.query('select * from public.search_academic_calendar($1,$2)', ['registration', year])).rows)

test('calendar lifecycle: active-only default, published history, replacement, unpublish and RLS', async () => {
  await save(first, 0, '# First Semester\nAugust 4: Registration closes')
  await save(second, 0, '# First Semester\nAugust 12: Registration closes')
  await asRole(db, 'authenticated', () => db.query('select public.set_active_academic_year($1)', [second]), { userId: admin })
  assert.equal((await search()).length, 1)
  assert.match((await search())[0].content, /August 12/)
  assert.match((await search('2025-2026'))[0].content, /August 4/)
  assert.match((await search('previous'))[0].content, /August 4/)
  await assert.rejects(save(second, 0, 'Stale registration date'), /Calendar changed/)
  await save(second, 1, '# Second Semester\nJanuary 9: Registration closes')
  assert.match((await search())[0].content, /January 9/)
  assert.doesNotMatch((await search())[0].content, /August 12/)
  await save(second, 2, 'Saved unpublished registration content', false)
  assert.equal((await search()).length, 0)
  const visible = await asRole(db, 'anon', () => db.query('select id from public.academic_years where id=$1', [second]))
  assert.equal(visible.rows.length, 0)
  await assert.rejects(asRole(db, 'authenticated', () => db.query('select public.set_active_academic_year($1)', [first]), { userId: user }), /Administrator/)
  await asRole(db, 'authenticated', () => db.query('select public.set_active_academic_year($1)', [first]), { userId: admin })
  assert.equal((await db.query('select count(*)::int as n from public.academic_years where active')).rows[0].n, 1)
  await db.query('update public.academic_years set active=false, archived=true where id=$1', [first])
  assert.equal((await search()).length, 0)
  assert.equal((await search('2025-2026')).length, 1)
  assert.equal((await db.query('select content from public.academic_years where id=$1', [second])).rows[0].content, 'Saved unpublished registration content')
})

test('Library transition refuses missing content, then excludes legacy results while preserving sources', async () => {
  await save(second, 3, '# First Semester\nAugust 12: Registration closes')
  await asRole(db, 'authenticated', () => db.query('select public.set_active_academic_year($1)', [second]), { userId: admin })
  // A legacy collection from before knowledge areas (new collections must name an area).
  await db.exec('alter table public.knowledge_collections disable trigger enforce_area')
  const collection = (await db.query("insert into public.knowledge_collections(name) values ('Academic Calendar') returning id")).rows[0].id
  await db.exec('alter table public.knowledge_collections enable trigger enforce_area')
  const category = (await db.query('select id from public.guideline_categories limit 1')).rows[0].id
  const source = (await db.query("insert into public.documents(title,file_path,file_name,mime_type,file_size,status,collection_id,visibility) values ('Legacy Calendar','legacy-calendar.txt','legacy-calendar.txt','text/plain',25,'ready',$1,'public') returning id", [collection])).rows[0].id
  await db.query("insert into public.document_chunks(document_id,chunk_index,content) values ($1,0,'August 4: Registration closes')", [source])
  await db.query("insert into public.guidelines(title,slug,category_id,source_document_id,content,status,visibility) values ('Registration','legacy-cal-registration',$1,$2,'August 4: Registration closes','published','public')", [category, source])
  const retire = () => asRole(db, 'authenticated', () => db.query('select public.retire_calendar_collection($1)', [collection]), { userId: admin })
  assert.equal((await asRole(db, 'anon', () => db.query("select * from public.search_knowledge('registration')"))).rows.length, 1)
  // Legacy first-year text already exists in a published historical calendar.
  await db.query("update public.document_chunks set content='Scholarship deadline: March 20' where document_id=$1", [source])
  await assert.rejects(retire(), /not fully preserved/)
  await save(second, 4, '# First Semester\nAugust 12: Registration closes\nScholarship deadline: March 20')
  await retire()
  assert.equal((await asRole(db, 'anon', () => db.query("select * from public.search_knowledge('registration')"))).rows.length, 0)
  assert.equal((await db.query('select count(*)::int as n from public.documents where id=$1', [source])).rows[0].n, 1)
  assert.equal((await db.query('select content from public.document_chunks where document_id=$1', [source])).rows[0].content, 'Scholarship deadline: March 20')
})
