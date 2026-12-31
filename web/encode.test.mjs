import assert from 'node:assert/strict'
import { test } from 'node:test'
import { available, encode, m4a, ogg } from './encode.js'

const title = 'جلسة 月光 Δοκιμή'
const delay = 312

test('Ogg pages have valid checksums, complete lacing, a UTF-8 title and exact sample counts', async () => {
  const packets = Array.from({ length: 53 }, (_, i) => Buffer.alloc(i === 3 ? 255 : 42, i))
  const frames = 52 * 960 + 160 - delay
  const file = Buffer.from(await (await ogg(packets, frames, delay, title)).arrayBuffer())
  let seq = 0, at = 0, skip = 0
  const decoded = []
  const granules = []
  while (at < file.length) {
    assert.equal(file.toString('ascii', at, at + 4), 'OggS')
    assert.equal(file.readUInt32LE(at + 18), seq)
    assert.equal(file.readUInt32LE(at + 14), file.readUInt32LE(14))
    const flags = file[at + 5]
    const sizes = file.subarray(at + 27, at + 27 + file[at + 26])
    let pos = at + 27 + sizes.length
    const end = pos + sizes.reduce((sum, n) => sum + n, 0)
    const expected = file.readUInt32LE(at + 22)
    file.writeUInt32LE(0, at + 22)
    let crc = 0
    for (const byte of file.subarray(at, end)) {
      crc ^= byte << 24
      for (let bit = 0; bit < 8; bit++) crc = (crc << 1) ^ ((crc >>> 31) * 0x04c11db7)
    }
    assert.equal(crc >>> 0, expected)
    assert.equal(flags, seq === 0 ? 2 : end === file.length ? 4 : 0)
    if (seq === 0) {
      assert.equal(file.toString('ascii', pos, pos + 8), 'OpusHead')
      skip = file.readUInt16LE(pos + 10)
    } else if (seq === 1) {
      assert.equal(file.toString('utf8', pos + 29, end), 'TITLE=' + title)
    } else {
      granules.push(Number(file.readBigUInt64LE(at + 6)))
      let length = 0
      for (const n of sizes) {
        length += n
        if (n < 255) {
          decoded.push(file.subarray(pos, pos + length))
          pos += length
          length = 0
        }
      }
      assert.equal(length, 0)
    }
    at = end
    seq++
  }
  assert.deepEqual(decoded, packets)
  assert.deepEqual(granules, [24000, 48000, frames + skip])
  assert.equal(skip, delay)
})

function box(file, type) {
  for (let pos = 0; pos < file.length;) {
    const size = file.readUInt32BE(pos)
    assert.ok(size >= 8 && pos + size <= file.length)
    if (file.toString('latin1', pos + 4, pos + 8) === type) return file.subarray(pos + 8, pos + size)
    pos += size
  }
  assert.fail('Missing box ' + type)
}

test('M4A edits trim AAC priming and padding, and every packet is reachable through the chunk tables', async () => {
  for (const count of [2, 32, 65, 513]) {
    const frames = (count - 1) * 1024 - 11
    const packets = Array.from({ length: count }, (_, i) => Buffer.alloc(i % 23 + 1, i))
    const blob = await m4a(packets, frames, 1024, 44100, 128000, Uint8Array.of(0x12, 0x10), title)
    const file = Buffer.from(await blob.arrayBuffer())
    const movie = box(file, 'moov')
    const track = box(movie, 'trak')
    const media = box(track, 'mdia')
    const table = box(box(media, 'minf'), 'stbl')
    const edits = box(box(track, 'edts'), 'elst')
    assert.equal(edits.readUInt32BE(8), frames)
    assert.equal(edits.readUInt32BE(12), 1024)
    assert.equal(box(movie, 'mvhd').readUInt32BE(12), 44100)
    assert.equal(box(track, 'tkhd').readUInt32BE(20), frames)
    assert.equal(box(media, 'mdhd').readUInt32BE(16), count * 1024)
    assert.equal(box(table, 'stts').readUInt32BE(12), 1024)
    const meta = box(box(movie, 'udta'), 'meta')
    const name = box(box(meta.subarray(4), 'ilst'), '©nam')
    assert.equal(box(name, 'data').toString('utf8', 8), title)
    const chunks = box(table, 'stco')
    const map = box(table, 'stsc')
    const sizes = box(table, 'stsz')
    let packet = 0, row = 0
    for (let chunk = 1; chunk <= chunks.readUInt32BE(4); chunk++) {
      if (row + 1 < map.readUInt32BE(4) && chunk === map.readUInt32BE(20 + row * 12)) row++
      let offset = chunks.readUInt32BE(4 + chunk * 4)
      for (let i = 0; i < map.readUInt32BE(12 + row * 12); i++) {
        const size = sizes.readUInt32BE(12 + packet * 4)
        assert.deepEqual(file.subarray(offset, offset + size), packets[packet++])
        offset += size
      }
    }
    assert.equal(packet, count)
  }
})

test('no silent truncation or substitution of unsupported formats', async () => {
  await assert.rejects(ogg([], 1, delay, title), /stopped early/)
  await assert.rejects(m4a([], 1, 1024), /stopped early/)
  await assert.rejects(encode({}, 48000, { format: 'wma' }), /MP3, Opus or AAC/)
  if (!globalThis.AudioEncoder) assert.deepEqual(await available(), [])
})

test('an aborted export never starts, and either container can be cancelled during assembly', async () => {
  const signal = AbortSignal.abort()
  await assert.rejects(encode({}, 48000, { format: 'opus' }, null, signal), { name: 'AbortError' })
  const packets = [Uint8Array.of(1)]
  await assert.rejects(ogg(packets, 1, 312, title, signal), { name: 'AbortError' })
  await assert.rejects(m4a(packets, 1, 0, 48000, 128000, Uint8Array.of(1), title, signal), { name: 'AbortError' })
})

test('the encoder scales both channels, drains delay, reports progress and releases resources on cancel', async (t) => {
  const previous = { AudioData: globalThis.AudioData, AudioEncoder: globalThis.AudioEncoder }
  t.after(() => {
    for (const [name, value] of Object.entries(previous)) {
      if (value) globalThis[name] = value
      else delete globalThis[name]
    }
  })
  const buffers = []
  let closed = 0
  globalThis.AudioData = class {
    constructor({ data }) { this.data = data }
    close() { this.data = null }
  }
  globalThis.AudioEncoder = class {
    static async isConfigSupported({ codec }) { return { supported: codec === 'opus' } }
    constructor({ output }) { this.output = output }
    configure() {}
    encode(frame) {
      buffers.push(frame.data)
      const head = Buffer.alloc(19)
      head.write('OpusHead')
      head.writeUInt16LE(delay, 10)
      this.output({ byteLength: 1, copyTo(dest) { dest[0] = 1 } }, { decoderConfig: { description: head } })
    }
    async flush() {}
    close() {
      this.state = 'closed'
      closed++
    }
  }
  const mix = { blocks: [[Float32Array.of(2, 1), Float32Array.of(-1, 0)]], frames: 2, peak: 2 }
  const progress = []
  await encode(mix, 48000, { format: 'opus' }, (done) => progress.push(done))
  assert.deepEqual([...buffers[0].subarray(0, 3)], [1, 0.5, 0])
  assert.deepEqual([...buffers[0].subarray(960, 962)], [-0.5, 0])
  assert.ok(buffers.length > 1 && buffers[1].every((x) => x === 0))
  assert.equal(progress[0], 0)
  assert.equal(progress.at(-1), 1)
  const controller = new AbortController()
  await assert.rejects(encode(mix, 44100, { format: 'opus' }, () => controller.abort(), controller.signal),
    { name: 'AbortError' })
  assert.equal(closed, 2)
})
