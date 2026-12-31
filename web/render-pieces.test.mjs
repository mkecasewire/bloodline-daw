// Run after `node tools/build.mjs engine`: node --test web/render-pieces.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Engine } from './engine.js'
import { createRenderPieces, isLong, readInPieces } from './render-pieces.js'
import { instantiate } from './wasm.js'
import { exportFiles, framesAtRate, partAtRate, partNeeded, renderMix, sampleAtRate } from './wav.js'

const RATE = 48000
const module = new WebAssembly.Module(await readFile(new URL('../dist/engine.wasm', import.meta.url)))
const noise = (length, seed) => Float32Array.from({ length }, (_, i) => 0.4 * Math.sin(i * i * 0.0001 * seed) + 0.1 * Math.sin(i * seed))
// Longer than two pieces of 262,144 frames.
const recording = (rate, sides = 2) => ({ rate, channels: [noise(13 * rate, 1), noise(13 * rate, 3)].slice(0, sides) })
// Two clips of sample 1, the second at another speed, and one of sample 2 far into it.
const clips = [[0, 1, 0, 0.5, 6, 1, 0, 0, 1], [0, 1, 6.5, 2, 5, 1, 0, 0, 1.37], [0, 2, 3, 7.3, 5, 1, 0, 0, 1]]
// A delay, and a limiter that makes the engine read some clips later than others.
const DELAY = [1000, 0, 0, 3, 6, 0, 0.25, 60, 20, 20000, 0, 50]
const plan = (list = clips) => Float64Array.from([
  2, 120, 4, 1, 1, 0, 8, 1, 1, 1, 6, 0, 0, 1, 1, list.length, 0, 0, 0, 0,
  1, 1, 0, 1, 0, 1, ...DELAY, ...list.flat(), 0,
])
const bytes = ({ files }) => Buffer.concat(files.flatMap(({ parts }) => parts))

test('a part of a recording at another rate is, to the bit, that part of the whole one converted', async () => {
  const x = instantiate(module)
  for (const [rate, target] of [[44100, 48000], [48000, 44100], [96000, 44100], [44056, 48000]]) {
    const sample = { rate, channels: [noise(rate, 1), noise(rate, 3)] }
    const whole = await sampleAtRate(x, sample, target)
    const frames = framesAtRate({ rate, frames: rate }, target)
    assert.equal(whole.channels[0].length, frames)
    for (const [from, count] of [[0, 5000], [12345, 9000], [frames - 700, 700]]) {
      const { at, length, skip } = partNeeded({ rate, frames: rate }, target, from, count)
      assert.ok(length < count * 4 + 50000 && at + length <= rate)
      const part = await partAtRate(x, { rate, channels: sample.channels.map((data) => data.slice(at, at + length)) }, target, skip, count)
      part.channels.forEach((data, side) => assert.deepEqual(data, whole.channels[side].slice(from, from + count)))
    }
  }
})

test('an export that reads pieces is the same, to the bit, as one that has the recordings whole', async () => {
  const first = recording(44100)
  const second = recording(RATE, 1)
  let most = 0
  const long = ({ rate, channels }) => ({
    rate, sides: channels.length, frames: channels[0].length,
    async read(from, count) {
      most = Math.max(most, count)
      return { rate, channels: channels.map((data) => data.slice(from, from + count)) }
    },
  })
  for (const settings of [{ range: 'song' }, { range: 'loop', start_s: 2, end_s: 8, fold_tail: true }, { range: 'song', finer: true }]) {
    const make = (samples) => exportFiles({ module, plan: plan(), samples, projectRate: RATE, settings: { format: 'wav', bits: 32, ...settings } })
    const whole = await make(new Map([[1, first], [2, second]]))
    const pieces = await make(new Map([[1, long(first)], [2, long(second)]]))
    assert.ok(bytes(whole).equals(bytes(pieces)), JSON.stringify(settings))
    assert.ok(whole.files[0].frames > RATE)
  }
  assert.ok(most < 270000)
})

test('an export fails rather than leave out a piece, and recordings that are played backwards or by cells are read whole', async () => {
  const lost = { rate: RATE, sides: 1, frames: 13 * RATE, read: async () => undefined }
  await assert.rejects(exportFiles({ module, plan: plan(), samples: new Map([[1, lost]]), projectRate: RATE, settings: { format: 'wav' } }), /missing/)

  const engine = new Engine(module, RATE)
  const long = new Map([[1, { ...lost, read: async (_, count) => ({ rate: RATE, channels: [new Float32Array(count)] }) }]])
  const pieces = createRenderPieces({ engine, plan: plan(), rate: RATE, long })
  await assert.rejects(renderMix(engine, plan(), RATE, { pieces: { ready() {}, check: pieces.check } }), /in time/)

  assert.deepEqual([...readInPieces(plan())], [1, 2])
  assert.deepEqual([...readInPieces(plan([clips[0], [0, 1, 7, 2, 3, 1, 0, 0, -1], clips[2]]))], [2])
  const hour = { rate: 44100, channels: 2, frames: 3600 * 44100 }
  assert.ok(isLong(hour, RATE) && isLong({ ...hour, format: 'flac', ranged: true }, RATE))
  assert.ok(!isLong({ ...hour, format: 'flac' }, RATE) && !isLong({ ...hour, frames: 44100 }, RATE) && !isLong({ ...hour, channels: 6 }, RATE) && !isLong(undefined, RATE))
})
