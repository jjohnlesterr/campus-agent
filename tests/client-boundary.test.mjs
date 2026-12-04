// Server/client boundary: a Server Component that imports a plain value (a constant or a
// helper function) from a "use client" module receives a client reference, not the value,
// so calling it fails at runtime (e.g. "ACCOUNT_FILTERS.map is not a function" on
// /admin/users). Shared values belong in framework-neutral modules such as lib/*.ts.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))

// Passed through unchanged as a prop to a Client Component, which resolves the reference.
const ALLOWED = new Set(['app/admin/announcements/new/page.tsx:CENTER_POSITION'])

function sourceFiles(dir) {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = path.posix.join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(rel)
    return /\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.d.ts') ? [rel] : []
  })
}

const isClient = (file) => /^\s*["']use client["']/.test(fs.readFileSync(path.join(root, file), 'utf8'))

function resolve(specifier) {
  if (!specifier.startsWith('@/')) return null
  const base = specifier.slice(2)
  return [`${base}.tsx`, `${base}.ts`, `${base}/index.tsx`, `${base}/index.ts`].find((f) => fs.existsSync(path.join(root, f))) ?? null
}

/** Value (non-type) names imported from each module, e.g. { "@/x": ["A", "b"] }. */
function valueImports(code) {
  const out = []
  for (const match of code.matchAll(/^import\s+(?!type\b)\{([^}]*)\}\s+from\s+["']([^"']+)["']/gm)) {
    const names = match[1]
      .split(',')
      .map((n) => n.trim())
      .filter((n) => n && !n.startsWith('type '))
      .map((n) => n.split(/\s+as\s+/)[0].trim())
    out.push({ specifier: match[2], names })
  }
  return out
}

// React components are PascalCase with a lowercase letter; anything else is a plain value.
const isComponentName = (name) => /^[A-Z]/.test(name) && /[a-z]/.test(name)

test('server modules import only components from "use client" modules', () => {
  const problems = []
  for (const file of [...sourceFiles('app'), ...sourceFiles('components'), ...sourceFiles('lib')]) {
    if (isClient(file)) continue
    const code = fs.readFileSync(path.join(root, file), 'utf8')
    for (const { specifier, names } of valueImports(code)) {
      const target = resolve(specifier)
      if (!target || !isClient(target)) continue
      for (const name of names) {
        if (!isComponentName(name) && !ALLOWED.has(`${file}:${name}`)) problems.push(`${file} imports ${name} from client module ${target}`)
      }
    }
  }
  assert.deepEqual(problems, [])
})

test('Admin › Users filter options live in a framework-neutral module', () => {
  const file = 'lib/admin-user-filters.ts'
  assert.equal(isClient(file), false)
  const code = fs.readFileSync(path.join(root, file), 'utf8')
  assert.match(code, /export const ACCOUNT_FILTERS = \[/)
  assert.match(code, /export const VERIFICATION_FILTERS = \[/)
  const page = fs.readFileSync(path.join(root, 'app/admin/users/page.tsx'), 'utf8')
  assert.match(page, /import \{ ACCOUNT_FILTERS, VERIFICATION_FILTERS \} from "@\/lib\/admin-user-filters"/)
})
