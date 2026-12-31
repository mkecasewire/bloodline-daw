// Draws the picture for the Dock: ours on a tile with round corners, with the margin that macOS leaves around its own.
// Usage: node desktop/mac/icon.mjs <file.png>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { inflateSync } from 'node:zlib'
import { encodePng } from '../../tools/page_check.mjs'

// Apple's grid: a tile of 824 points in a picture of 1024.
const SIZE = 1024
const TILE = 824
const ROUND = 185
const EDGE = (SIZE - TILE) / 2

/** Our picture has two colours and one bit for each point. Returns the colour of a point. */
function ourPicture() {
  const bytes = readFileSync(new URL('../../web/icons/bloodline-512.png', import.meta.url))
  const parts = {}
  for (let at = 8; at < bytes.length; at += bytes.readUInt32BE(at) + 12) {
    const type = bytes.toString('latin1', at + 4, at + 8)
    parts[type] = Buffer.concat([parts[type] ?? Buffer.alloc(0), bytes.subarray(at + 8, at + 8 + bytes.readUInt32BE(at))])
  }
  const [width, bits, kind] = [parts.IHDR.readUInt32BE(0), parts.IHDR[8], parts.IHDR[9]]
  const row = width / 8 + 1
  const rows = inflateSync(parts.IDAT)
  for (let y = 0; y < width; y++) if (bits !== 1 || kind !== 3 || rows[y * row]) throw Error('The picture is kept in another way now: teach desktop/mac/icon.mjs to read it')
  return { width, colour: (x, y) => parts.PLTE.subarray(3 * (rows[y * row + 1 + (x >> 3)] >> (7 - x % 8) & 1)).subarray(0, 3) }
}

/** The share of this point that lies on the tile, from 0 to 1. */
function covered(x, y) {
  const beyond = at => Math.max(0, Math.abs(at + 0.5 - SIZE / 2) - (TILE / 2 - ROUND))
  return Math.min(1, Math.max(0, ROUND + 0.5 - Math.hypot(beyond(x), beyond(y))))
}

const { width, colour } = ourPicture()
const out = Buffer.alloc(SIZE * SIZE * 4)
const from = at => Math.floor((at + 0.5 - EDGE) * width / TILE)
for (let y = EDGE; y < SIZE - EDGE; y++) for (let x = EDGE; x < SIZE - EDGE; x++) {
  const to = (y * SIZE + x) * 4
  colour(from(x), from(y)).copy(out, to)
  out[to + 3] = Math.round(255 * covered(x, y))
}
mkdirSync(dirname(process.argv[2]), { recursive: true })
writeFileSync(process.argv[2], encodePng(SIZE, SIZE, out))
