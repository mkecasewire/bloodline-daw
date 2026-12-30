import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Worker as Thread } from 'node:worker_threads'
import { createClipPitch } from './clip-pitch.js'

// The browser's analysis worker with the built listen.wasm, as in hear-notes.test.mjs.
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

const rate = 16000
const signal = (seconds, sample) => Float32Array.from({ length: seconds * rate }, (_, i) => sample(i / rate))
const sine = (hz, t) => 0.5 * Math.sin(2 * Math.PI * hz * t)

function fixture(channels, offset, dur) {
  const memory = { buffer: new ArrayBuffer(4096) }
  const answers = []
  const exports = {
    memory,
    blood_alloc: () => 16,
    blood_free() {},
    app_clip_source(handle, clip, ptr, length) {
      if (length) new Float64Array(memory.buffer, ptr, length).set([7, offset, dur, 0, 0, 1])
      return 6
    },
    app_clip_pitch(handle, clip, ptr, length) {
      answers.push([clip, ...new Float64Array(memory.buffer, ptr, length)])
      return 1
    },
  }
  const find = createClipPitch({ ui: () => ({ handle: 1n, exports, wake() {} }), store: { sample: () => channels && { channels, rate } } })
  return { find, answers }
}

test('the pitch comes from the part of the recording that the clip uses', async () => {
  // 446 Hz is 23 cents above A4.
  const { find, answers } = fixture([signal(3, (t) => sine(t < 1 ? 220 : t < 2 ? 446 : 330, t))], 1, 1)
  assert.equal(await find(42), true)
  const [clip, length, pitch, cents] = answers[0]
  assert.deepEqual([answers[0].length, clip, pitch], [4, 42, 69])
  assert.ok(length > 0.9 && Math.abs(cents - 23.4) < 3)
})

test('noise and a missing recording have no pitch', async () => {
  let seed = 1
  const noise = signal(1, () => ((seed = (seed * 48271) % 2147483647) / 2147483647 - 0.5))
  for (const channels of [[noise], undefined]) {
    const { find, answers } = fixture(channels, 0, 1)
    await find(42)
    assert.deepEqual(answers, [[42]])
  }
})

test('a second request takes the place of the first', async () => {
  const { find, answers } = fixture([signal(2, (t) => sine(440, t))], 0, 2)
  const first = find(1)
  assert.equal(await find(2), true)
  assert.equal(await first, false)
  assert.equal(answers.length, 1)
  assert.deepEqual([answers[0][0], answers[0][2]], [2, 69])
})
