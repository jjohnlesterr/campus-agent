import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import ts from 'typescript'

const code = ts.transpileModule(fs.readFileSync(new URL('../lib/rag/embeddings.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
function service(key, fetch) {
  const loadedModule = { exports: {} }
  const require = createRequire(import.meta.url)
  new Function('module', 'exports', 'require', 'process', 'fetch', code)(loadedModule, loadedModule.exports, id => id === 'server-only' ? {} : require(id), { env: { OPENAI_API_KEY: key } }, fetch)
  return loadedModule.exports
}
const vector = n => Array(1536).fill(n)
test('missing embedding key disables vectors and reports a configuration error', async () => {
  const client = service('', () => { throw Error('must not fetch') })
  assert.equal(client.embeddingsAvailable(), false)
  await assert.rejects(client.embedTexts(['calendar']), /not configured/)
})
test('embedding requests batch inputs and preserve provider index order', async () => {
  const requests = []
  const client = service('test-key', async (url, init) => {
    assert.equal(url, 'https://api.openai.com/v1/embeddings')
    const body = JSON.parse(init.body)
    requests.push(body)
    assert.equal(body.model, 'text-embedding-3-small')
    assert.equal(body.dimensions, 1536)
    return { ok: true, json: async () => ({ data: body.input.map((_, i) => ({ index: i, embedding: vector(i) })).reverse() }) }
  })
  const result = await client.embedTexts(Array(65).fill('Academic Calendar 2026-2027'))
  assert.deepEqual(requests.map(r => r.input.length), [64, 1])
  assert.equal(result.length, 65)
  assert.equal(result[1][0], 1)
  assert.equal(result[64][0], 0)
})
test('provider errors and malformed vectors cannot be saved as valid embeddings', async () => {
  await assert.rejects(service('key', async () => ({ ok: false, status: 429 })).embedTexts(['calendar']), /429/)
  await assert.rejects(service('key', async () => ({ ok: true, json: async () => ({ data: [{ index: 0, embedding: [1] }] }) })).embedTexts(['calendar']), /invalid vector/)
  assert.throws(() => service('key').toVectorLiteral(vector(NaN)), /1536 dimensions/)
})
