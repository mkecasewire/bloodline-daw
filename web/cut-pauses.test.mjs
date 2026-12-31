import assert from 'node:assert/strict'
import test from 'node:test'
import { createCutPauses } from './cut-pauses.js'
import { findSound } from './repair-worker.js'

// A stand-in for app.wasm: a job for any clip, and a list of the answers.
function rig(audio) {
  const memory = new WebAssembly.Memory({ initial: 2 })
  const answers = []
  let top = 1024
  const exports = {
    memory,
    blood_alloc: (bytes) => { const at = top; top += Math.ceil(bytes / 16) * 16 + 16; return at },
    blood_free: () => true,
    app_pauses_job: (_, clip, p, n) => { if (n >= 5) new Float64Array(memory.buffer, p, 5).set([7, 1, 2, 0.01, 0.2]); return 5 },
    app_pauses: (_, clip, p, n) => { answers.push([clip, ...new Float64Array(memory.buffer, p, n)]); return 1 },
  }
  const workers = []
  const open = () => {
    const w = { postMessage(job) { w.job = job }, terminate() { w.ended = true } }
    workers.push(w)
    return w
  }
  const ui = { exports, handle: 1n, wake() {} }
  return { answers, workers, pauses: createCutPauses({ ui: () => ui, store: { sample: async () => audio }, open }) }
}
const audio = { rate: 8000, channels: [new Float32Array(32000)] }

test('places come back in seconds of the recording, and silence as nothing', async () => {
  const r = rig(audio)
  await r.pauses.start(3)
  const w = r.workers[0]
  w.onmessage({ data: { type: 'sound', id: w.job.id, spans: Uint32Array.of(800, 4000) } })
  assert.deepEqual(r.answers, [[3, 1.1, 1.5]])
  await r.pauses.start(4)
  r.workers[1].onmessage({ data: { type: 'sound', id: r.workers[1].job.id, spans: new Uint32Array(0) } })
  assert.deepEqual(r.answers[1], [4])
})

test('a missing recording and a failed worker are answered as failures, never as silence', async () => {
  const gone = rig(undefined)
  await gone.pauses.start(3)
  assert.deepEqual(gone.answers, [[3, -1]])
  const r = rig(audio)
  await r.pauses.start(3)
  r.workers[0].onerror()
  await r.pauses.start(3)
  r.workers[1].onmessage({ data: { type: 'sound', id: r.workers[1].job.id, spans: new Uint32Array(0), error: 'no' } })
  assert.deepEqual(r.answers, [[3, -1], [3, -1]])
  const full = { repair_new: () => 0 }
  assert.throws(() => findSound(full, { rate: 8000, left: new Float32Array(8), right: new Float32Array(0), threshold: 0.1 }))
})
