import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const ART_DIR = new URL('./art/', import.meta.url)
const MAX_FILE_BYTES = 200 * 1024
const MAX_TOTAL_BYTES = 1024 * 1024
// Those of the blood-sound windows begin with bs- and the name of the family, those of other new windows with face- and the name of
// the instrument. Each has room of its own.
const MAX_FAMILY_BYTES = 250 * 1024
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

function parseHeight(buf, name) {
  if (name.endsWith('.png')) {
    assert(buf.length >= 24 && buf.subarray(0, 8).equals(PNG_SIG), `${name}: invalid PNG signature`)
    assert.equal(buf.toString('ascii', 12, 16), 'IHDR', `${name}: missing IHDR chunk`)
    return buf.readUInt32BE(20)
  }
  assert(buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP', `${name}: invalid WebP header`)
  let offset = 12
  while (offset + 8 <= buf.length) {
    const fourcc = buf.toString('ascii', offset, offset + 4)
    const size = buf.readUInt32LE(offset + 4)
    const payload = offset + 8
    if (fourcc === 'VP8 ') {
      assert(payload + 10 <= buf.length, `${name}: truncated VP8 chunk`)
      assert(buf[payload + 3] === 0x9d && buf[payload + 4] === 0x01 && buf[payload + 5] === 0x2a, `${name}: bad VP8 start code`)
      return buf.readUInt16LE(payload + 8) & 0x3fff
    }
    if (fourcc === 'VP8L') {
      assert(payload + 5 <= buf.length, `${name}: truncated VP8L chunk`)
      assert.equal(buf[payload], 0x2f, `${name}: bad VP8L signature`)
      const bits = buf.readUInt32LE(payload + 1)
      return ((bits >>> 14) & 0x3fff) + 1
    }
    if (fourcc === 'VP8X') {
      assert(payload + 10 <= buf.length, `${name}: truncated VP8X chunk`)
      return buf.readUIntLE(payload + 7, 3) + 1
    }
    offset = payload + size + (size & 1)
  }
  assert.fail(`${name}: no VP8/VP8L/VP8X header found`)
}

test('art strips fit size budgets and divide evenly by their frame count', () => {
  const files = readdirSync(ART_DIR).filter((name) => name.endsWith('.webp') || name.endsWith('.png')).sort()
  assert(files.length > 0, 'web/art/ must contain at least one image')
  let total = 0
  const families = {}
  for (const name of files) {
    const match = /-(\d+)\.(?:webp|png)$/.exec(name)
    assert(match, `${name}: filename must end with -<frames>.<ext>`)
    const frames = Number(match[1])
    assert(frames > 0, `${name}: frame count must be positive`)
    const buf = readFileSync(new URL(name, ART_DIR))
    assert(buf.length < MAX_FILE_BYTES, `${name}: ${buf.length} bytes exceeds ${MAX_FILE_BYTES}`)
    const family = /^(?:bs|face)-[a-z]+(?=-)/.exec(name)?.[0]
    if (family) families[family] = (families[family] ?? 0) + buf.length
    else total += buf.length
    const height = parseHeight(buf, name)
    assert(height > 0, `${name}: height must be positive`)
    assert.equal(height % frames, 0, `${name}: height ${height} is not divisible by ${frames} frames`)
  }
  for (const [family, size] of Object.entries(families)) assert(size < MAX_FAMILY_BYTES, `${family}: ${size} bytes exceed ${MAX_FAMILY_BYTES}`)
  assert(total < MAX_TOTAL_BYTES, `total art size ${total} bytes exceeds ${MAX_TOTAL_BYTES}`)
})
