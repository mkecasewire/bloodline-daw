// Run with node --test web/flac-pieces.test.mjs after building engine.wasm.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { instantiate } from './wasm.js'
import { encodeFlacSample, decodeFlacSample } from './flac-storage.js'
import { flacSource } from './flac-pieces.js'

const x = instantiate(new WebAssembly.Module(await readFile(new URL('../dist/engine.wasm', import.meta.url))))

function fixture(rate, frames, count, bits) {
  const channels = Array.from({ length: count }, (_, ch) =>
    Float32Array.from({ length: frames }, (_, i) => ((i * (16381 - ch * 37) % 65536) - 32768) / 32768))
  return encodeFlacSample(x, { rate, channels }, { bits, scale: 'pow2' })
}

test('three minutes of stereo FLAC match whole decoding with bounded reads and no read ahead while paused', async () => {
  const record = fixture(8000, 3 * 60 * 8000 + 17, 2, 16)
  const whole = decodeFlacSample(x, record)
  const blob = new Blob([record.data])
  let read = 0
  const source = await flacSource(x, {
    size: blob.size,
    slice(start, end) {
      assert.ok(end - start <= 256 * 1024)
      read += end - start
      return blob.slice(start, end)
    },
  })
  assert.equal(read, 42)
  assert.deepEqual([source.rate, source.count, source.frames], [record.rate, record.count, record.frames])
  let at = 0
  for await (const channels of source.blocks()) {
    if (!at) {
      const before = read
      await new Promise(resolve => setImmediate(resolve))
      assert.equal(read, before)
      assert.ok(read < blob.size)
    }
    const end = at + channels[0].length
    assert.equal(channels.length, 2)
    assert.ok(end - at <= 65535)
    channels.forEach((c, i) => assert.deepEqual(c, whole.channels[i].subarray(at, end)))
    at = end
  }
  assert.equal(at, record.frames)
  assert.equal(read, blob.size + 42)
})

test('unknown lengths, cancellation and checksum failure close the decoder', async () => {
  const record = fixture(44100, 20001, 1, 24)
  const { data } = record
  let open = 0
  const engine = {
    ...x,
    bl_flac_dec_open() { open++; return x.bl_flac_dec_open() },
    bl_flac_dec_close(h) { open--; return x.bl_flac_dec_close(h) },
  }
  assert.equal(await flacSource(engine, new Blob(['RIFF'])), null)
  data[21] &= 0xf0
  data.fill(0, 22, 26)
  const source = await flacSource(engine, new Blob([data]))
  assert.equal(source.frames, record.frames)
  for await (const block of source.blocks()) {
    assert.equal(block[0][0], -1)
    break
  }
  assert.equal(open, 0)
  data[26] ^= 1
  await assert.rejects(flacSource(engine, new Blob([data])), /FLAC/)
  assert.equal(open, 0)
})
