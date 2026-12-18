// The WUP Agent mark: the supplied logo (public/assets/new-logo.svg) in a dark forest-green
// rounded square, drawn by one component and copied into the generated icon files.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8')
const bytes = (relative) => fs.readFileSync(path.join(root, relative))
const pngSize = (buffer) => [buffer.readUInt32BE(16), buffer.readUInt32BE(20)]

const supplied = read('public/assets/new-logo.svg')
const suppliedPaths = [...supplied.matchAll(/<path\b[^>]*\bd="([^"]+)"/g)].map(([, d]) => d)

test('the mark draws the supplied logo, unchanged, on a #03452B rounded square', () => {
  const mark = read('components/shared/brand-mark.tsx')
  assert.deepEqual(suppliedPaths, ['M20 32 L42 88', 'M48 32 L69 88 L96 32'])
  assert.match(mark, /MARK_SAGE_PATH = "M20 32 L42 88"/)
  assert.match(mark, /MARK_WHITE_PATH = "M48 32 L69 88 L96 32"/)
  assert.match(mark, /MARK_SAGE = "#A8D5A2"/)
  assert.match(mark, /MARK_TILE = "#03452B"/)
  assert.match(mark, /viewBox="0 0 120 120"/, 'same coordinate system as the supplied file')
  assert.match(mark, /MARK_STROKE_WIDTH = 10/)
  assert.doesNotMatch(mark, /spark|gradient|filter|shadow|#006838/i, 'no sparkle, gradient, shadow or old green')
})

test('every logo in the interface goes through the one mark component', () => {
  assert.match(read('components/shared/logo.tsx'), /<BrandMark /)
  assert.match(read('components/landing/brand.tsx'), /<BrandMark /)
  assert.match(read('components/shared/loading-mark.tsx'), /<LogoMark /)
  assert.match(read('components/assistant/chat-turns.tsx'), /<LogoMark /)
  for (const file of ['components/public/public-app-shell.tsx', 'components/admin/admin-sidebar.tsx', 'app/(auth)/layout.tsx', 'components/public/public-chat-view.tsx']) {
    assert.match(read(file), /<Logo(Mark)?\b/, file)
    assert.doesNotMatch(read(file), /<img|\/assets\/(logo|new-?logo|wup-?agent)/, file)
  }
})

test('the public sidebar footer shows the official university seal, framed by nothing', () => {
  const shell = read('components/public/public-app-shell.tsx')
  assert.match(shell, /src="\/assets\/wup-logo\.jpg"[^>]*width=\{40\} height=\{40\}[^>]*object-contain/)
  assert.match(shell, /<RailTip label=\{UNIVERSITY\}>/)
  assert.match(shell, /Cabanatuan City, Nueva Ecija/)
  assert.doesNotMatch(shell, /Landmark/)
})

test('the generated icons and static mark come from the supplied logo', () => {
  const svg = read('public/assets/wup-agent-mark.svg')
  for (const d of suppliedPaths) assert.ok(svg.includes(`d="${d}"`), d)
  assert.match(svg, /fill="#03452B"/)
  assert.deepEqual(pngSize(bytes('app/icon.png')), [512, 512])
  assert.deepEqual(pngSize(bytes('app/apple-icon.png')), [180, 180])
  assert.deepEqual(pngSize(bytes('public/assets/wup-agent-mark.png')), [128, 128])
  const ico = bytes('app/favicon.ico')
  assert.equal(ico.readUInt16LE(2), 1, 'an icon file')
  const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, i) => ico.readUInt8(6 + 16 * i))
  assert.deepEqual(sizes, [16, 32, 48])
})
