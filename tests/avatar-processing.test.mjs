// Profile picture processing (lib/avatars.ts) with the real image library: format checks by
// content, size limits, square crop to at most 512×512, WebP output and metadata removal.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import ts from 'typescript'

const nodeRequire = createRequire(import.meta.url)
const root = fileURLToPath(new URL('../', import.meta.url))

function load(relative, mocks = {}) {
  const filename = path.join(root, relative)
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText
  const loaded = { exports: {} }
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`, { filename })((id) => (id in mocks ? mocks[id] : nodeRequire(id)), loaded, loaded.exports)
  return loaded.exports
}

const rules = load('lib/avatar-rules.ts')
const { processAvatar } = load('lib/avatars.ts', {
  'server-only': {},
  '@/lib/avatar-rules': rules,
  '@/lib/sources': load('lib/sources.ts'),
})

const image = (width, height, format = 'png', options = {}) =>
  sharp({ create: { width, height, channels: 3, background: { r: 3, g: 69, b: 43 } } })[format](options).toBuffer()

test('a large photo becomes a 512×512 WebP', async () => {
  const result = await processAvatar(new Uint8Array(await image(1200, 800, 'jpeg')))
  assert.equal(result.ok, true)
  const meta = await sharp(result.data).metadata()
  assert.deepEqual([meta.format, meta.width, meta.height], ['webp', 512, 512])
})

test('a small photo is cropped square but never enlarged', async () => {
  const result = await processAvatar(new Uint8Array(await image(120, 90, 'webp')))
  const meta = await sharp(result.data).metadata()
  assert.deepEqual([meta.width, meta.height], [90, 90])
})

test('metadata such as EXIF is removed', async () => {
  const withExif = await sharp({ create: { width: 600, height: 600, channels: 3, background: '#ffffff' } })
    .jpeg()
    .withExif({ IFD0: { Copyright: 'secret-owner', ImageDescription: 'Home address' } })
    .toBuffer()
  assert.ok((await sharp(withExif).metadata()).exif, 'fixture has EXIF')
  const result = await processAvatar(new Uint8Array(withExif))
  const meta = await sharp(result.data).metadata()
  assert.equal(meta.exif, undefined)
  assert.ok(!result.data.includes(Buffer.from('secret-owner')))
})

test('SVG, GIF, executables and renamed files are refused by content', async () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
  assert.deepEqual(await processAvatar(new Uint8Array(svg)), { ok: false, error: rules.AVATAR_TYPE_ERROR })
  const gif = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#000' } }).gif().toBuffer()
  assert.deepEqual(await processAvatar(new Uint8Array(gif)), { ok: false, error: rules.AVATAR_TYPE_ERROR })
  const exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(100)])
  assert.deepEqual(await processAvatar(new Uint8Array(exe)), { ok: false, error: rules.AVATAR_TYPE_ERROR })
})

test('a file over 2 MB is refused before decoding', async () => {
  const big = new Uint8Array(rules.AVATAR_MAX_BYTES + 1)
  big.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  assert.deepEqual(await processAvatar(big), { ok: false, error: rules.AVATAR_SIZE_ERROR })
  assert.deepEqual(await processAvatar(new Uint8Array()), { ok: false, error: 'Choose an image to upload.' })
})

test('a corrupt image with a valid signature is refused', async () => {
  const fake = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(200).fill(7)])
  const result = await processAvatar(fake)
  assert.equal(result.ok, false)
})

test('oversized dimensions are refused', async () => {
  const tall = await image(10, 9000, 'png', { compressionLevel: 9 })
  const result = await processAvatar(new Uint8Array(tall))
  assert.equal(result.ok, false)
  assert.match(result.error, /no larger than 8000×8000/)
})
