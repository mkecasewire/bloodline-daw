import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createLineUp } from './line-up.js'

test('the worker gets the sound of every clip, and the app where each fits', async () => {
  const sent = []
  globalThis.Worker = class {
    constructor() { sent.push(this) }
    postMessage(data) { this.data = data }
    terminate() { this.gone = true }
  }
  const memory = { buffer: new ArrayBuffer(4096) }
  let next = 16
  const list = (values, ptr, n) => {
    if (n) new Float64Array(memory.buffer, ptr, n).set(values)
    return values.length
  }
  const problems = []
  let applied
  const exports = {
    memory,
    blood_alloc: (bytes) => (next += 64) && next - 64,
    blood_free() {},
    app_align_targets: (handle, ptr, n) => list([4, 9], ptr, n),
    app_clip_source: (handle, clip, ptr, n) => list([clip + 100, 0.5, 2], ptr, n),
    app_align_progress() {},
    app_align_apply: (handle, ids, count, ok, okCount, offsets, offsetCount) => {
      applied = [[...new Uint32Array(memory.buffer, ids, count)], [...new Float64Array(memory.buffer, offsets, offsetCount)]]
      return 1
    },
  }
  const { start } = createLineUp({
    ui: () => ({ exports, handle: 1n, wake() {} }),
    store: { sample: async (id) => ({ rate: 8000, channels: [new Float32Array(4).fill(id)] }) },
    report: (text) => problems.push(text),
  })
  await start()
  assert.deepEqual(problems, [])
  const { ref, targets } = sent[0].data
  assert.deepEqual([ref, ...targets].map(({ id, channels, offset, dur }) => [id, channels[0][0], offset, dur]), [[4, 104, 0.5, 2], [9, 109, 0.5, 2]])
  sent[0].onmessage({ data: { done: true, results: [{ id: 9, ok: true, offsetS: -0.25, confidence: 0.9 }] } })
  assert.deepEqual(applied, [[9], [-0.25]])
  assert(sent[0].gone)
})
