import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Worker as Thread } from 'node:worker_threads'
import { createNoteTones } from './note-tones.js'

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

function fixture(channels, offset, dur) {
  const memory = { buffer: new ArrayBuffer(1 << 20) }
  const answers = []
  const exports = {
    memory,
    blood_alloc: () => 16,
    blood_free() {},
    app_note_source(handle, clip, ptr, length) {
      if (length) new Float64Array(memory.buffer, ptr, length).set([7, offset, dur])
      return 3
    },
    app_note_tones(handle, clip, ptr, length) {
      answers.push([clip, ...new Float64Array(memory.buffer, ptr, length)])
      return 1
    },
  }
  return { answers, take: createNoteTones({ ui: () => ({ handle: 1n, exports, wake() {} }), store: { sample: () => channels && { channels, rate } } }) }
}

test('the note in the part of the clip comes back with the strength of its multiples', async () => {
  const wave = (hz, t) => 0.4 * Math.sin(2 * Math.PI * hz * t) + 0.1 * Math.sin(6 * Math.PI * hz * t)
  const { take, answers } = fixture([signal(2, (t) => wave(t < 1 ? 300 : 440, t))], 1, 1)
  assert.equal(await take(42), true)
  const [clip, hz, seconds, , , held, noise, , , count, ...levels] = answers[0]
  assert.equal(clip, 42)
  assert.ok(Math.abs(hz - 440) < 0.1 && seconds > 0.8 && held === 1 && noise < 0.05)
  const middle = levels.slice(count * 20, count * 20 + 3)
  assert.ok([0.4, 0, 0.1].every((want, i) => Math.abs(middle[i] - want) < 0.004), String(middle))
})

test('noise gives one number, and a missing recording none', async () => {
  let seed = 1
  const noise = signal(1, () => ((seed = (seed * 48271) % 2147483647) / 2147483647 - 0.5))
  for (const [channels, want] of [[[noise], [42, 2]], [undefined, [42]]]) {
    const { take, answers } = fixture(channels, 0, 1)
    await take(42)
    assert.deepEqual(answers, [want])
  }
})

test('the tone limit removes the upper partial and the comparison matches loudness', async () => {
  const { tonePreview } = await import('./note-tones.js')
  const { measureAudio } = await import('./wav.js')
  const original = signal(1, t => 0.04 * Math.sin(440 * Math.PI * t))
  const rows = [220, 1, 0, 0, 1, 0, 0, 0, 2, 1, 0.5, 1, 0.5]
  const [one, both, source] = [1, 2, 129].map(n => tonePreview(rows, original, rate, n))
  const loud = x => measureAudio({ blocks: [[x, x]] }, rate).lufs
  const upper = x => x.reduce((sum, v, i) => sum + v * Math.sin(880 * Math.PI * i / rate), 0)
  assert.ok(Math.abs(upper(one)) < Math.abs(upper(both)) / 100)
  assert.ok(Math.abs(loud(both) - loud(source)) < 0.2)
})
