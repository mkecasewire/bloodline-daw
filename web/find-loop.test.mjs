import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Worker as Thread } from 'node:worker_threads'
import { createFindLoop } from './find-loop.js'
import { loops } from './listen.js'

// The browser's analysis worker with the built listen.wasm, as in clip-pitch.test.mjs.
const bridge = new URL('data:text/javascript,' + encodeURIComponent(`
  import { parentPort, workerData } from 'node:worker_threads'
  import { readFile } from 'node:fs/promises'
  globalThis.fetch = async () => new Response(await readFile(new URL('../dist/listen.wasm', workerData)))
  globalThis.postMessage = (data, transfers) => parentPort.postMessage(data, transfers)
  await import(workerData)
  parentPort.on('message', data => globalThis.onmessage({ data }))
`))
globalThis.Worker = class extends Thread {
  constructor(url) {
    super(bridge, { workerData: url.href })
    this.on('message', (data) => this.onmessage?.({ data }))
    this.on('error', (error) => this.onerror?.(error))
  }
}

const rate = 48000
const signal = (seconds, sample) => Float32Array.from({ length: seconds * rate }, (_, i) => sample(i / rate))
const tone = (hz) => (t) => 0.4 * Math.sin(2 * Math.PI * hz * t) + 0.2 * Math.sin(4 * Math.PI * hz * t)

function fixture(channels, start, end) {
  const memory = { buffer: new ArrayBuffer(4096) }
  const answers = []
  const exports = {
    memory,
    blood_alloc: () => 16,
    blood_free() {},
    app_loop_source(handle, device, ptr, length) {
      if (length) new Float64Array(memory.buffer, ptr, length).set([7, start, end])
      return 3
    },
    app_loop_found(handle, device, ptr, length) {
      answers.push([device, ...new Float64Array(memory.buffer, ptr, length)])
      return 1
    },
  }
  const find = createFindLoop({ ui: () => ({ handle: 1n, exports, wake() {} }), store: { sample: () => channels && { channels, rate } } })
  return { find, answers }
}

test('loops lie between start and end of the sampler, as parts of the whole recording', async () => {
  const { find, answers } = fixture([signal(4, tone(221.3))], 0.25, 0.75)
  assert.equal(await find(42), true)
  const [device, ...rows] = answers[0]
  assert.deepEqual([device, rows.length], [42, 20])
  for (let i = 0; i < rows.length; i += 4) {
    const [from, to, blend, score] = rows.slice(i, i + 4)
    assert.ok(from >= 0.25 && from < to && to <= 0.75 && blend >= 0 && blend < 0.15 && score > 0.8)
    // Whole waves, to half a frame.
    const waves = (to - from) * 4 * 221.3
    assert.ok(Math.abs(waves - Math.round(waves)) < 0.01)
  }
})

test('a drum has no loop, and a missing recording is a failure', async () => {
  const drum = fixture([signal(1, (t) => Math.exp(-14 * t) * Math.sin(2 * Math.PI * 60 * t))], 0, 1)
  await drum.find(3)
  assert.deepEqual(drum.answers, [[3]])
  const gone = fixture(undefined, 0, 1)
  await gone.find(3)
  assert.deepEqual(gone.answers, [[3, -1]])
})

test('the start and the pitch come with the loops', async () => {
  const held = signal(2, (t) => (t < 0.5 ? 0 : tone(446)(t)))
  const found = await loops({ rate, channels: [held, held] })
  assert.ok(Math.abs(found.start - rate / 2) < 50 && found.loops.length === 5)
  assert.ok(found.pitch.key === 69 && Math.abs(found.pitch.cents - 23.4) < 1)
  assert.deepEqual(await loops({ rate, channels: [new Float32Array(100)] }), { start: 0, pitch: null, loops: [] })
})
