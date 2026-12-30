// Run after `node tools/build.mjs stretch`: node --test web/slice-worker.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { createSlicing, findHits } from './slice-worker.js'
import { instantiate } from './wasm.js'

const x = instantiate(new WebAssembly.Module(await readFile(new URL('../dist/stretch.wasm', import.meta.url))))
const RATE = 48000

function loop(times, seconds) {
  const out = new Float32Array(seconds * RATE)
  for (const at of times) {
    for (let i = 0, from = Math.round(at * RATE); i < 9600 && from + i < out.length; i++) out[from + i] += 0.8 * Math.exp(-i / 1200) * Math.sin(1.1 * i)
  }
  return out
}

test('gives the hits in seconds, in mono and stereo, and nothing for audio it cannot read', () => {
  const times = [0.5, 1, 1.5]
  const mono = loop(times, 2)
  for (const channels of [[mono], [mono, mono]]) {
    const rows = findHits(x, RATE, channels)
    assert.equal(rows.length, 12)
    assert.deepEqual([...rows.slice(0, 2)], [0, 2])
    times.forEach((at, i) => assert.ok(at - rows[3 * i + 3] >= 0 && at - rows[3 * i + 3] < 0.006))
  }
  assert.equal(findHits(x, 100, [mono]).length, 0)
  assert.equal(findHits(x, RATE, [new Float32Array(0)]).length, 0)
})

test('a recording that is gone is answered with no rows, and a stopped request is not answered', async () => {
  const answers = []
  const app = {
    memory: x.memory, blood_alloc: x.blood_alloc, blood_free: x.blood_free,
    app_clip_source: (h, clip, ptr, room) => { if (room >= 3) new Float64Array(x.memory.buffer, ptr, 3).set([1, 0, 1]); return 3 },
    app_hits: (h, clip, ptr, length) => { answers.push([clip, length]); return 0 },
  }
  let found
  const slicing = createSlicing({ ui: () => ({ exports: app, handle: 1, wake() {} }), store: { sample: () => new Promise((resolve) => { found = resolve }) } })
  const first = slicing.start(7)
  found(undefined)
  await first
  const second = slicing.start(8)
  slicing.stop()
  found(undefined)
  await second
  assert.deepEqual(answers, [[7, 0]])
})
