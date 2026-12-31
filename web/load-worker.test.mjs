import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { createComparison, timeEffects } from './load-worker.js'
import { instantiate, planEffects } from './wasm.js'

// A synth, two saturators with the same settings and a sidechained compressor.
const sat = [0, 12, 20000, 0, 100]
const plan = Float64Array.from([
  2, 137, 4, 0, 0, 0, 0, 1, 1, 4, 12, 0, 0, 1, 1, 0, 0, 0, 0, 0,
  1, 1, 0, 1, 0, 1,
  2, 0, 1, 100, 1, 0,
  0xf1234567, 0, 0, 6, 5, 0,
  4, 0, 0, 6, 5, 0,
  5, 1, 2, 2, 1, 0,
  42, ...sat, ...sat, -12,
])

test('worker comparison uses effect settings, treats identical devices alike and preserves large ids', async t => {
  const effects = planEffects(plan)
  assert.deepEqual(effects.map(({ kind, values }) => [kind, ...values]), [[6, ...sat], [6, ...sat], [2, -12]])
  const x = instantiate(new WebAssembly.Module(await readFile(new URL('../dist/process.wasm', import.meta.url))))
  const times = timeEffects(x, { effects, rate: 48000, bpm: plan[1] })
  assert.deepEqual([times[0], times[1], times[3], times[6]], [0x4567, 0xf123, 4, 5])
  assert.ok(times[2] > 0 && times[8] > 0)
  assert.equal(times[2], times[5])
  t.diagnostic(`µs per stereo block on test input, saturator ${times[2].toFixed(1)}, compressor ${times[8].toFixed(1)}`)
})

test('worker comparison stops on close and discards a late answer after an edit', () => {
  const workers = []
  const seen = []
  const start = () => {
    const worker = { postMessage(job) { this.job = job }, terminate() { this.stopped = true } }
    workers.push(worker)
    return worker
  }
  const compare = createComparison(() => plan, () => 96000, data => seen.push(data), start)
  compare(false)
  assert.equal(workers.length, 0)
  compare(true)
  assert.deepEqual(workers[0].job, { rate: 96000, bpm: 137, effects: planEffects(plan) })
  compare(true)
  assert.equal(workers[0].stopped, true)
  workers[0].onmessage({ data: [1] })
  workers[1].onmessage({ data: [2] })
  compare(true)
  compare(false)
  workers[2].onmessage({ data: [3] })
  assert.equal(workers[2].stopped, true)
  assert.deepEqual(seen, [[2]])
})

test('a worker interruption in one batch cannot dominate the ranking', () => {
  const x = {
    memory: { buffer: new ArrayBuffer(2048) },
    blood_alloc: () => 16, blood_free() {},
    process_new: () => 1, process_set: () => true, process_run: () => true, process_close() {},
  }
  const clock = [0, 1, 1, 251, 251, 253]
  const result = timeEffects(x, { effects: [{ id: 7, kind: 1, values: [] }], rate: 48000, bpm: 120 }, () => clock.shift())
  assert.deepEqual([...result], [7, 0, 62.5])
})
