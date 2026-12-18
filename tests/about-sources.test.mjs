// About page › Sources of information: a static display list. It is not searchable knowledge,
// and chat citations still name the information entry each answer came from.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')
const about = read('app/(public)/about/page.tsx')

test('the About page lists every source of information, with the official websites as links', () => {
  for (const name of [
    'Wesleyan University–Philippines Student Handbook',
    'Wesleyan University–Philippines Official Website',
    'Wesleyan University–Philippines Official Facebook Page',
    'WUP Automate Student Information System',
    'University Official Notices, Posted Guidelines, and Price Lists',
    'Interviews and consultations with authorized Wesleyan University–Philippines personnel',
    'Office of the University Registrar, Client Memorandum No. 1, s. 2026, dated July 7, 2026',
    'Consultations with university student assistants',
  ]) assert.ok(about.includes(name), name)
  for (const href of ['https://www.wesleyan.edu.ph/', 'https://www.facebook.com/WesleyanOfficial', 'https://wup.schoolautomate.com/']) {
    assert.ok(about.includes(`href: "${href}"`), href)
  }
  assert.match(about, /target="_blank" rel="noopener noreferrer"/)
  assert.match(about, /Sources of information/)
})

test('the About page shows source names only: no knowledge queries and no handbook content', () => {
  assert.doesNotMatch(about, /@\/lib\/(knowledge|rag|supabase)|from\("(guidelines|documents|document_chunks)"\)/)
})

test('the general source list is not part of the knowledge base or the assistant prompt', () => {
  for (const file of ['lib/ai/campus-agent.ts', 'lib/rag/search.ts', 'lib/ai/public-scope.ts']) {
    const code = read(file)
    assert.doesNotMatch(code, /schoolautomate|Client Memorandum No\. 1|student assistants/i, file)
  }
})

test('chat citations come from the retrieved information entry, not a fixed list', () => {
  const agent = read('lib/ai/campus-agent.ts')
  assert.match(agent, /sources\.push\(\{ label: p\.sourceLabel, documentTitle: p\.documentTitle/)
  const search = read('lib/rag/search.ts')
  // Retrieval runs with the caller's client, so RLS limits citations to what the user may read.
  assert.match(search, /supabase\.rpc\("search_knowledge"|rpc\("search_knowledge"/)
})
