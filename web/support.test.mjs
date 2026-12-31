// Run after `node tools/build.mjs`: node --test web/support.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { renderBuiltin } from './builtin.js'
import { clipHits, createSupport, fitSound } from './support.js'
import { instantiate } from './wasm.js'

const load = async (name) => instantiate(new WebAssembly.Module(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url))))
const x = await load('listen')
const engine = await load('engine')
const RATE = 48000
const sound = (id) => renderBuiltin(engine, { id, bpm: 120, semitones: 0, stereo: false }, RATE).channels[0]

// Hits of the built-in sounds at [seconds, gain].
function take(parts, seconds) {
  const out = new Float32Array(seconds * RATE)
  for (const [data, hits] of parts) for (const [at, gain] of hits) data.forEach((s, i) => { if (Math.round(at * RATE) + i < out.length) out[Math.round(at * RATE) + i] += gain * s })
  return out
}

test('the hits of a clip are within a millisecond, as loud as they were, and only its own', () => {
  const kicks = [[0.05, 0.8], [0.3, 0.8], [0.8123, 0.2], [1.35, 0.4], [1.9, 0.05], [2.6, 0.8]]
  const hats = [[0.2, 0.3], [0.297, 0.3], [0.55, 0.3], [0.82, 0.3], [1.35, 0.3], [2.3, 0.3]]
  // The clip begins 0.05 seconds into what the worker gets and lasts 2.5 seconds.
  const channels = [take([[sound('kick-punch'), kicks], [sound('hat-closed'), hats]], 3)]
  for (const audio of [channels, [channels[0], channels[0]]]) {
    const rows = clipHits(x, { rate: RATE, channels: audio, lead: 0.05, dur: 2.5 })
    const found = []
    for (let i = 0; i < rows.length; i += 3) if (rows[i + 1] === 0) found.push([rows[i], rows[i + 2]])
    assert.equal(found.length, 5)
    found.forEach(([at, peak], i) => {
      assert.ok(Math.abs(at - (kicks[i][0] - 0.05)) < 0.001, `${at}`)
      assert.ok(Math.abs(peak / found[0][1] - kicks[i][1] / 0.8) < 0.05)
    })
  }
  assert.equal(clipHits(x, { rate: RATE, channels: [new Float32Array(0)], lead: 0, dur: 1 }).length, 0)
  assert.throws(() => clipHits(x, { rate: 100, channels, lead: 0, dur: 1 }))
})

test('a sound upside down cancels the hits of every clip', () => {
  const kick = sound('kick-punch')
  const channels = [take([[kick, [[0.1, 0.8], [0.6, 0.8]]]], 1)]
  const clip = { rate: RATE, channels, lead: 0, rows: clipHits(x, { rate: RATE, channels, lead: 0, dur: 1 }) }
  const none = { ...clip, rows: new Float64Array(0) }
  const same = fitSound(x, [none, clip, clip], { rate: RATE, channels: [kick] })
  const turned = fitSound(x, [clip], { rate: RATE, channels: [kick.map((s) => -s)] })
  assert.equal(same.length, 10)
  assert.equal(turned.length, 6)
  for (let i = 2; i < 10; i += 2) assert.ok(same[i] > 0.8 * same[i + 1])
  for (let i = 2; i < 6; i += 2) assert.ok(turned[i] < -0.8 * turned[i + 1])
  assert.equal(fitSound(x, [clip], { rate: RATE, channels: [new Float32Array(100)] }).length, 0)
})

test('clips are sent one after another, a lost recording closes the panel, and nothing is answered after a stop', async () => {
  const calls = []
  const app = {
    memory: x.memory, blood_alloc: x.blood_alloc, blood_free: x.blood_free,
    app_support_clips: (h, ptr, room) => { if (room >= 2) new Float64Array(x.memory.buffer, ptr, 2).set([7, 8]); return 2 },
    app_clip_source: (h, clip, ptr, room) => { if (room >= 3) new Float64Array(x.memory.buffer, ptr, 3).set([clip, 1, 0.5]); return 3 },
    app_support_hits: (h, clip, ptr, n) => calls.push(['hits', clip, n]),
    app_support_fit: (h, sample, ptr, n) => calls.push(['fit', sample, n]),
    app_support_failed: () => calls.push(['failed']),
  }
  const workers = []
  const start = () => {
    const worker = { sent: [], postMessage(data) { this.sent.push(data) }, terminate() { this.over = true } }
    workers.push(worker)
    return worker
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve))
  const kept = { 7: { rate: 1000, channels: [new Float32Array(3000)] }, 8: { rate: 1000, channels: [new Float32Array(1200)] } }
  const support = createSupport({ ui: () => ({ exports: app, handle: 1, wake() {} }), read: async (id) => kept[id], report: (text) => calls.push([text]), start })
  support.listen()
  await settle()
  const [first] = workers
  assert.equal(first.sent.length, 1)
  assert.equal(first.sent[0].channels[0].length, 650)
  assert.ok(Math.abs(first.sent[0].lead - 0.05) < 1e-9)
  first.onmessage({ data: { clip: 7, rows: new Float64Array(3) } })
  await settle()
  first.onmessage({ data: { clip: 8, rows: new Float64Array(0) } })
  await support.compare(9)
  assert.deepEqual(calls, [['hits', 7, 3], ['hits', 8, 0], ['fit', 9, 0]])
  support.stop()
  first.onmessage({ data: { sound: 9, words: new Float64Array(2) } })
  assert.ok(first.over && calls.length === 3)
  delete kept[7]
  support.listen()
  await settle()
  assert.deepEqual(calls.slice(3), [['The recording of a clip is missing.'], ['failed']])
})
