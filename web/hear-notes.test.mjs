import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Worker as Thread } from 'node:worker_threads'
import { createHearNotes } from './hear-notes.js'

// Use the browser analysis worker and the built listen.wasm with real transfers.
const bridge = new URL('data:text/javascript,' + encodeURIComponent(`
  import { parentPort, workerData } from 'node:worker_threads'
  import { readFile } from 'node:fs/promises'
  globalThis.fetch = async () => new Response(await readFile(new URL('../dist/listen.wasm', workerData)))
  globalThis.postMessage = (data, transfers) => parentPort.postMessage(data, transfers)
  await import(workerData)
  parentPort.on('message', data => globalThis.onmessage({ data }))
`))
let workers = 0
globalThis.Worker = class extends Thread {
  constructor(url) {
    super(bridge, { workerData: url.href })
    workers++
    this.on('message', data => this.onmessage?.({ data }))
    this.on('error', error => this.onerror?.(error))
  }
  terminate() {
    workers--
    return super.terminate()
  }
}

const rate = 16000
const signal = (seconds, sample) => Float32Array.from({ length: seconds * rate }, (_, i) => sample(i / rate))
const sine = (hz, t) => Math.sin(2 * Math.PI * hz * t)

function fixture(channels, mode = 1, offset = 0, dur = channels[0].length / rate) {
  const state = { mode, progress: [], placed: [], errors: [] }
  const memory = { buffer: new ArrayBuffer(4096) }
  const exports = {
    memory,
    blood_alloc: () => 16,
    blood_free() {},
    app_hear_mode: () => state.mode,
    app_clip_source(handle, clip, ptr, length) {
      assert.equal(clip, 42)
      if (length) new Float64Array(memory.buffer, ptr, length).set([7, offset, dur, 0, 0, 1])
      return 6
    },
    app_hear_progress(handle, fraction) {
      state.progress.push(fraction)
      state.onProgress?.(fraction)
    },
    app_hear_place(handle, ptr, length) {
      state.placed.push(Array.from(new Float64Array(memory.buffer, ptr, length)))
      return 1
    },
  }
  const ui = () => ({ handle: 1n, exports, wake() {} })
  const store = { sample(id) { assert.equal(id, 7); return { channels, rate } } }
  const job = createHearNotes({ ui, store, report: text => state.errors.push(text) })
  return Object.assign(state, { store, start: () => job.start(42), stop: job.stop })
}

test('a trimmed stereo vocal keeps only the sung notes in the clip and their relative times', async () => {
  const voice = signal(2, t => {
    // The first and last tones lie outside the selected window.
    const hz = [220, 440, 330, 550][Math.floor(t * 2)]
    if (t % 0.5 < 0.1 || t % 0.5 > 0.4) return 0
    const phase = 2 * Math.PI * hz * t + 0.12 * sine(5, t)
    return 0.6 * Math.sin(phase) + 0.2 * Math.sin(2 * phase)
  })
  const channels = [voice, voice.map(x => -x)]
  const original = structuredClone(channels)
  const run = fixture(channels, 1, 0.5, 1)
  assert.equal(await run.start(), true)
  assert.deepEqual(channels, original)
  assert.deepEqual(run.errors, [])
  const [a, lenA, keyA, velA, b, lenB, keyB, velB] = run.placed[0]
  assert.equal(run.placed[0].length, 8)
  assert.deepEqual([keyA, keyB], [69, 64])
  assert.ok(Math.abs(a - 0.1) < 0.04 && Math.abs(b - 0.6) < 0.04)
  assert.ok([lenA, lenB].every(n => Math.abs(n - 0.3) < 0.06))
  assert.ok([velA, velB].every(n => Number.isInteger(n) && n > 0 && n <= 127))
  assert.equal(run.progress.at(-1), 1)
})

test('a drum loop maps all five hit classes to the kit without snapping', async () => {
  const loop = signal(1.4, t => {
    const i = Math.floor(t / 0.28)
    const at = t - 0.28 * i - 0.063
    if (at < 0) return 0
    const decay = [65, 65, 160, 20, 65][i]
    return Math.exp(-decay * at) * sine([85, 2100, 6600, 6600, 500][i], at)
  })
  const run = fixture([loop], 2)
  assert.equal(await run.start(), true)
  const hits = run.placed[0]
  assert.deepEqual(hits.filter((_, i) => i % 4 === 2), [36, 38, 42, 46, 45])
  for (let i = 0; i < 5; i++) {
    const [at, length, , velocity] = hits.slice(i * 4, i * 4 + 4)
    assert.ok(Math.abs(at - (0.063 + 0.28 * i)) < 0.01)
    assert.equal(length, 0.1)
    assert.ok(Number.isInteger(velocity) && velocity >= 1 && velocity <= 127)
  }
})

test('silence reaches the app as an empty result', async () => {
  const run = fixture([new Float32Array(rate)])
  await run.start()
  assert.deepEqual(run.placed, [[]])
  assert.deepEqual(run.errors, [])
})

test('Stop and deletion during analysis both release the worker without inserting notes', async () => {
  for (const stop of [true, false]) {
    const run = fixture([new Float32Array(4 * rate)])
    run.onProgress = n => {
      if (n >= 0.4 && n < 0.9) {
        if (stop) run.stop()
        else run.mode = 0
      }
    }
    assert.equal(await run.start(), false)
    assert.ok(run.progress.at(-1) >= 0.4 && run.progress.at(-1) < 0.9)
    assert.deepEqual(run.placed, [])
    assert.deepEqual(run.errors, [])
    assert.equal(workers, 0)
  }
})

test('a stopped read cannot overtake a new job, and a missing recording reports failure', async () => {
  const run = fixture([new Float32Array(rate)])
  let finish
  run.store.sample = () => new Promise(resolve => { finish = resolve })
  const pending = run.start()
  run.store.sample = () => undefined
  assert.equal(await run.start(), false)
  finish({ channels: [new Float32Array(rate)], rate })
  assert.equal(await pending, false)
  assert.deepEqual(run.progress, [-1])
  assert.match(run.errors[0], /missing/)
  assert.deepEqual(run.placed, [])
})

test('tablature keeps the melody and gives a sustained upward bend its own sign', async () => {
  // One synthetic tone with a two-semitone linear sweep.
  const duration = 0.4
  const slope = 220 * (2 ** (2 / 12) - 1) / duration
  const run = fixture([signal(duration, t => 0.6 * sine(220 + slope * t / 2, t))], 3)
  assert.equal(await run.start(), true)
  assert.equal(run.placed[0].length, 5)
  // A3, where the bend begins.
  assert.equal(run.placed[0][2], 57)
  assert.equal(run.placed[0][4], 1)
})
