import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { storeBlocks } from './compressed-import.js'
import { decodeToStore, PIECE } from './long-import.js'
import { sampleAtRate } from './wav.js'
import { instantiate } from './wasm.js'
import { sniffFormat } from './decode.js'

test('compressed signatures opt into streaming without changing tag detection', async () => {
  for (const [signature, kind] of [['fLaC', 'flac'], ['ID3', 'mp3'], ['    ftyp', 'm4a']]) {
    const file = new Blob([signature.padEnd(12)])
    assert.equal(await sniffFormat(file, true), kind)
    assert.equal(await sniffFormat(file), null)
  }
})

test('uneven compressed blocks resample like one recording across storage boundaries', async () => {
  const x = instantiate(new WebAssembly.Module(readFileSync(new URL('../dist/engine.wasm', import.meta.url))))
  const rate = 8000, frames = 301 * rate + 5
  const data = Float32Array.from({ length: frames }, (_, i) => (i % 113 - 55) / 64)
  const whole = await sampleAtRate(x, { rate, channels: [data] }, 11025)
  let next = 0, read = 0
  async function* blocks() {
    while (read < frames) {
      const at = read
      read = Math.min(frames, at + 1152)
      yield [data.subarray(at, read)]
    }
  }
  const result = await storeBlocks(x, { rate, frames, count: 1, blocks }, 11025, {
    pieceFrames: PIECE,
    async take({ channels: [piece], at }) {
      assert.equal(at, next)
      next += piece.length
      assert.ok(read <= next * rate / 11025 + 2 ** 15)
      assert.deepEqual(piece, whole.channels[0].subarray(at, next))
    },
  })
  assert.equal(result.channels, undefined)
  assert.equal(next, whole.channels[0].length)
})

test('full storage, cancellation and late damage drop staged compressed audio without retrying in memory', async () => {
  for (const reason of ['quota', 'abort', 'damage']) {
    const stop = new AbortController()
    let calls = 0, dropped = 0
    const store = {
      writable: () => true,
      takeIn: async () => ({
        async add() { if (reason === 'quota') throw Error('quota') },
        async drop() { dropped++ },
      }),
    }
    async function decode(file, pick, pieces) {
      calls++
      await pieces.take({ at: 0, compressed: 'mp3', channels: [new Float32Array(8)], frames: 8, rate: 44100 })
      if (reason === 'damage') throw Error('damage')
      stop.abort()
      return { rate: 44100 }
    }
    await assert.rejects(decodeToStore(new Blob(), stop.signal, { decode, store }), /abort|damage|quota/i)
    assert.equal(calls, 1)
    assert.equal(dropped, 1)
  }
})

test('quad and 5.1 compressed blocks keep each surround on its own side', async () => {
  const g = Math.fround(Math.SQRT1_2)
  for (const [count, expected] of [
    [4, [[0.5, 0, 0.5, 0], [0, 0.5, 0, 0.5]]],
    [6, [[1, 0, g, 0, g, 0], [0, 1, g, 0, 0, g]]],
  ]) {
    // Each speaker plays once, in file order. The 5.1 subwoofer stays silent in stereo.
    async function* blocks() {
      yield Array.from({ length: count }, (_, ch) => Float32Array.from({ length: count }, (_, i) => +(i === ch)))
    }
    const result = await storeBlocks(null, { rate: 48000, frames: count, count, blocks }, 48000, { step: 2 })
    assert.deepEqual(result.channels.map(channel => [...channel]), expected)
  }
})

test('damaged compressed files fail before staging even without WebCodecs', { timeout: 2000 }, async t => {
  const { compressedImport } = await import('./compressed-import.js')
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'AudioDecoder')
  Object.defineProperty(globalThis, 'AudioDecoder', { value: undefined, configurable: true })
  t.after(() => saved ? Object.defineProperty(globalThis, 'AudioDecoder', saved) : delete globalThis.AudioDecoder)
  const frame = new Uint8Array(417)
  frame.set([255, 251, 144, 0])
  const info = frame.slice()
  info.set(new TextEncoder().encode('Info'), 36)
  const view = new DataView(info.buffer)
  view.setUint32(40, 1)
  view.setUint32(44, 2)
  const check = (kind, ...parts) => compressedImport(null, new Blob(parts), kind, 48000, { take: () => assert.fail('staged bad audio') })
  await assert.rejects(check('mp3', info, frame, frame.slice(0, 210)), /incomplete MP3/)
  await assert.rejects(check('mp3', info, frame, 'not a frame', frame), /incomplete MP3/)
  await assert.rejects(check('mp3', info, frame), /number of MP3/)
  await assert.rejects(check('m4a', Uint8Array.of(0, 0, 1, 0), 'ftypM4A '), /metadata|M4A/)
  assert.equal(await check('mp3', info, frame, frame), null)
  await assert.rejects(sniffFormat(new File(["ordinary text pretending to be music"], "song.mp3"), true), /audio header/)
})
