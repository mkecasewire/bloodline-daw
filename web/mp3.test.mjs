import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { encode } from './encode.js'
import { readTags } from './tags.js'

const fetched = globalThis.fetch
test.before(() => { globalThis.fetch = async () => new Response(await readFile(new URL('../dist/mp3.wasm', import.meta.url))) })
test.after(() => { globalThis.fetch = fetched })

/** One second and a bit, soft at both ends, in blocks like those of a mix. */
function mixOf(rate, sample, mono = false) {
  const frames = rate + 1234
  const blocks = []
  for (let at = 0; at < frames; at += 4096) {
    const sides = [0, 1].map((side) => Float32Array.from({ length: Math.min(4096, frames - at) },
      (_, i) => sample((at + i) / rate, side) * Math.min(1, (at + i) / 1000, (frames - at - i) / 1000)))
    blocks.push(sides)
  }
  return { blocks, frames, peak: 0.5, mono }
}
const tone = (t, side) => 0.5 * Math.sin(2 * Math.PI * (side ? 1503 : 997) * t)

/** The sizes of the frames behind the tag. Every one must begin where the last ends. */
function framesOf(file) {
  const tag = file.toString('latin1', 0, 3) === 'ID3' ? 10 + file.subarray(6, 10).reduce((n, byte) => 128 * n + byte, 0) : 0
  const sizes = []
  let at = tag
  while (at < file.length) {
    assert.equal(file.readUInt16BE(at), 0xfffb)
    const kbps = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320][file[at + 2] >> 4]
    const size = Math.floor(144000 * kbps / (file[at + 2] & 4 ? 48000 : 44100)) + (file[at + 2] >> 1 & 1)
    sizes.push({ kbps, size, mono: file[at + 3] >> 6 === 3 })
    at += size
  }
  assert.equal(at, file.length)
  return { tag, sizes }
}

test('an MP3 keeps its rate, says its exact length and carries title, artist, picture and chapters', async () => {
  const mix = mixOf(44100, tone)
  const progress = []
  const tags = {
    title: 'Nacht 月光', artist: 'Ada', picture: { data: Uint8Array.of(0xff, 0xd8, 1, 2, 3, 0xff, 0xd9), width: 1, height: 1 },
    chapters: [{ name: 'One', start_s: 0, end_s: 1 }],
  }
  const blob = await encode(mix, 44100, { format: 'mp3', bitrate: 192000, tags }, (p) => progress.push(p))
  assert.equal(blob.type, 'audio/mpeg')
  const file = Buffer.from(await blob.arrayBuffer())
  const { tag, sizes } = framesOf(file)
  assert.ok(sizes.every(({ kbps, mono }) => kbps === 192 && !mono))
  assert.equal(file.toString('latin1', tag + 36, tag + 40), 'Info')
  assert.equal(file.readUInt32BE(tag + 44), sizes.length - 1)
  assert.equal(file.readUInt32BE(tag + 48), file.length - tag)
  const cut = file.readUIntBE(tag + 36 + 141, 3)
  assert.equal((sizes.length - 1) * 1152 - (cut >> 12) - (cut & 4095), mix.frames)
  assert.equal(progress.at(-1), 1)
  assert.ok(file.subarray(0, tag).includes('CHAP') && file.subarray(0, tag).includes('APIC'))
  const read = await readTags(new Blob([file]))
  assert.equal(read.title, 'Nacht 月光')
  assert.equal(read.artist, 'Ada')
})

test('one channel, and a mix at another rate', async () => {
  const mono = framesOf(Buffer.from(await (await encode(mixOf(48000, tone, true), 48000, { format: 'mp3', bitrate: 128000 })).arrayBuffer()))
  assert.ok(mono.tag === 0 && mono.sizes.every((frame) => frame.mono && frame.size === 384))
  const high = framesOf(Buffer.from(await (await encode(mixOf(96000, tone), 96000, { format: 'mp3', bitrate: 320000 })).arrayBuffer()))
  assert.ok(high.sizes.every(({ size }) => size === 960))
})

test('what no MP3 can hold is refused, and stopping leaves nothing', async () => {
  const mix = mixOf(48000, tone)
  await assert.rejects(encode(mix, 48000, { format: 'mp3', bitrate: 100000 }), /refused these settings/)
  const stop = new AbortController()
  await assert.rejects(encode(mix, 48000, { format: 'mp3', bitrate: 128000 }, () => stop.abort(), stop.signal), { name: 'AbortError' })
})

test('another decoder finds the sound in its place, sample for sample', async (t) => {
  if (spawnSync('ffmpeg', ['-version']).status !== 0) return t.skip('ffmpeg is not installed')
  for (const rate of [44100, 48000]) {
    for (const bitrate of [128000, 192000, 256000, 320000]) {
      const mix = mixOf(rate, tone)
      const input = Buffer.from(await (await encode(mix, rate, { format: 'mp3', bitrate })).arrayBuffer())
      const { stdout, stderr } = spawnSync('ffmpeg', ['-v', 'warning', '-i', '-', '-f', 'f32le', '-c:a', 'pcm_f32le', '-'], { input, maxBuffer: 1 << 26 })
      assert.equal(stderr.toString(), '')
      const out = new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.length))
      assert.equal(out.length, 2 * mix.frames)
      let off = 0
      let at = 0
      for (const [left, right] of mix.blocks) {
        for (let i = 0; i < left.length; i++) off = Math.max(off, Math.abs(left[i] - out[at++]), Math.abs(right[i] - out[at++]))
      }
      assert.ok(off < 0.005, `${rate} Hz, ${bitrate}: ${off}`)
    }
  }
})
