// Regenerates the WUP Agent mark files from the supplied logo, public/assets/new-logo.svg:
// the logo's own paths, centered at 76% in a dark forest-green (#03452B) rounded square,
// matching components/shared/brand-mark.tsx.
//
//   node scripts/generate-brand-icons.mjs
//
// Writes public/assets/wup-agent-mark.svg (static copy), public/assets/wup-agent-mark.png
// (128 px, used in account emails), app/icon.png (512 px), app/apple-icon.png (180 px,
// full-bleed and opaque, since iOS applies its own corner mask) and app/favicon.ico
// (16, 32 and 48 px).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const root = fileURLToPath(new URL('../', import.meta.url))
const at = (relative) => path.join(root, relative)

const TILE = '#03452B'
const RADIUS = 28 // of 120
const TRANSFORM = 'translate(60 60) scale(0.76) translate(-58 -60)'

// The supplied logo's paths, copied as they are (shape, colors, stroke widths, caps, joins).
const source = fs.readFileSync(at('public/assets/new-logo.svg'), 'utf8')
const paths = [...source.matchAll(/<path\b[^>]*\/>/g)].map(([tag]) => tag)
if (paths.length !== 2) throw new Error(`Expected 2 paths in new-logo.svg, found ${paths.length}`)
const logo = paths.map((tag) => (/\bfill=/.test(tag) ? tag : tag.replace('<path ', '<path fill="none" '))).join('')

function markSvg({ rounded = true } = {}) {
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" role="img" aria-label="WUP Agent">',
    `<rect width="120" height="120"${rounded ? ` rx="${RADIUS}"` : ''} fill="${TILE}"/>`,
    `<g transform="${TRANSFORM}">${logo}</g>`,
    '</svg>',
  ].join('')
}

const png = (svg, size) => sharp(Buffer.from(svg), { density: Math.max(72, (72 * size) / 120) * 4 }).resize(size, size).png().toBuffer()

/** An .ico holding PNG images (supported by every current browser). */
function ico(images) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2) // icon
  header.writeUInt16LE(images.length, 4)
  let offset = 6 + 16 * images.length
  const entries = images.map(({ size, data }) => {
    const entry = Buffer.alloc(16)
    entry.writeUInt8(size >= 256 ? 0 : size, 0)
    entry.writeUInt8(size >= 256 ? 0 : size, 1)
    entry.writeUInt16LE(1, 4) // color planes
    entry.writeUInt16LE(32, 6) // bits per pixel
    entry.writeUInt32LE(data.length, 8)
    entry.writeUInt32LE(offset, 12)
    offset += data.length
    return entry
  })
  return Buffer.concat([header, ...entries, ...images.map(({ data }) => data)])
}

const rounded = markSvg()
fs.writeFileSync(at('public/assets/wup-agent-mark.svg'), `${rounded}\n`)
fs.writeFileSync(at('public/assets/wup-agent-mark.png'), await png(rounded, 128))
fs.writeFileSync(at('app/icon.png'), await png(rounded, 512))
fs.writeFileSync(at('app/apple-icon.png'), await png(markSvg({ rounded: false }), 180))
fs.writeFileSync(at('app/favicon.ico'), ico(await Promise.all([16, 32, 48].map(async (size) => ({ size, data: await png(rounded, size) })))))
console.log('Wrote wup-agent-mark.svg/.png, icon.png, apple-icon.png and favicon.ico')
