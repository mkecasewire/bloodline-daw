import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { createFindParts } from './find-parts.js'
import { listener } from './sections-worker.js'
import { instantiate } from './wasm.js'

const RATE = 22050
const BAR = 2

// Eight bars of each letter at 120 beats a minute, with noise. Every letter has its own chords, brightness, level and drums.
function song(letters) {
  const kinds = {
    A: { chords: [[220, 261.6, 329.6], [174.6, 220, 261.6]], gain: 0.05, tones: 2, drums: 0.25 },
    B: { chords: [[261.6, 329.6, 392], [196, 246.9, 293.7]], gain: 0.1, tones: 7, drums: 0.5 },
    C: { chords: [[293.7, 349.2, 440], [246.9, 311.1, 370]], gain: 0.12, tones: 1, drums: 0.08 },
  }
  let seed = 1
  const noise = () => (seed = (seed * 48271) % 2147483647) / 1073741823.5 - 1
  const make = (width) => Float32Array.from({ length: letters.length * 8 * BAR * RATE }, (_, i) => {
    const t = i / RATE
    const { chords, gain, tones, drums } = kinds[letters[Math.floor(t / (8 * BAR))]]
    let x = 0.02 * noise()
    for (const hz of chords[Math.floor(t / BAR) % 2]) for (let n = 1; n <= tones; n++) x += width * gain / n * Math.sin(2 * Math.PI * hz * n * t)
    const beat = Math.floor(t * 2) % 2
    const s = t % 0.5
    return x + drums * (beat ? noise() * Math.exp(-s / 0.04) : Math.sin(2 * Math.PI * 60 * s) * Math.exp(-s / 0.08))
  })
  return [make(1), make(0.8)]
}

const x = instantiate(await WebAssembly.compile(await readFile(new URL('../dist/sections.wasm', import.meta.url))))

function parts(channels, bars = []) {
  const job = listener(x, RATE)
  for (let at = 0; at < channels[0].length; at += 100_000) job.feed(channels.map((c) => c.subarray(at, at + 100_000)))
  const words = Array.from(job.finish(bars))
  return Array.from({ length: words.length / 4 }, (_, i) => words.slice(4 * i, 4 * i + 4))
}

test('the built module finds A B A B C B, and nothing in silence', () => {
  const found = parts(song('ABABCB'))
  assert.deepEqual(found.map((p) => p[1]), [0, 1, 0, 1, 2, 1])
  found.forEach(([start], i) => assert.ok(Math.abs(start - i * 8 * BAR) < BAR, `${start}`))
  assert.deepEqual(parts([new Float32Array(60 * RATE)], Array.from({ length: 31 }, (_, i) => 2 * i)), [])
})

// A stand-in for app.wasm and the worker.
function rig(audio, wanted = 1) {
  const memory = new WebAssembly.Memory({ initial: 2 })
  const answers = []
  const reports = []
  const workers = []
  const exports = {
    memory,
    blood_alloc: () => 1024,
    blood_free() {},
    app_parts_job: (_, clip, p, n) => { if (n >= 5) new Float64Array(memory.buffer, p, 5).set([7, 1, 2, 0, 1.5]); return 5 },
    app_parts_found: (_, clip, progress, p, n) => { answers.push([clip, progress, ...new Float64Array(memory.buffer, p, n)]); return wanted },
  }
  const open = () => {
    const w = { sent: [], postMessage(data) { w.sent.push(data) }, terminate() { w.ended = true } }
    workers.push(w)
    return w
  }
  const find = createFindParts({ ui: () => ({ exports, handle: 1n, wake() {} }), store: { sample: async () => audio }, report: (text) => reports.push(text), open })
  return { answers, reports, workers, find }
}
const audio = { rate: 8000, channels: [Float32Array.from({ length: 32000 }, (_, i) => i)] }

test('the worker gets only the range of the clip, then the bars, and its parts go to the app', async () => {
  const r = rig(audio)
  await r.find.start(3)
  const [w] = r.workers
  assert.deepEqual(w.sent, [{ rate: 8000 }])
  w.onmessage({ data: { next: true } })
  const [piece] = w.sent[1].channels
  assert.deepEqual([piece.length, piece[0]], [16000, 8000])
  w.onmessage({ data: { next: true } })
  assert.deepEqual(w.sent[2], { bars: [0, 1.5] })
  w.onmessage({ data: { rows: [0, 0, 1, -9] } })
  assert.deepEqual(r.answers, [[3, 0], [3, 0.9], [3, 1, 0, 0, 1, -9]])
  assert.ok(w.ended)
})

test('a stopped search says nothing, and a failure is told once', async () => {
  const r = rig(audio)
  await r.find.start(3)
  r.find.stop()
  r.workers[0].onmessage({ data: { rows: [] } })
  assert.ok(r.workers[0].ended && !r.answers.length)
  await r.find.start(4)
  r.workers[1].onmessage({ data: { error: 'broken' } })
  r.workers[1].onmessage({ data: { error: 'broken' } })
  assert.deepEqual([r.answers, r.reports], [[[4, -1]], ['broken']])
  const missing = rig(undefined)
  await missing.find.start(5)
  assert.deepEqual(missing.answers, [[5, -1]])
  assert.equal(missing.reports.length, 1)
})
