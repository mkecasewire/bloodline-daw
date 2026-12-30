// Run after `node tools/build.mjs lab`: node --test web/lab.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Worker as Thread } from 'node:worker_threads'
import { makePart, PARTS, renderPart, styleNames } from './lab.js'
import { instantiate } from './wasm.js'

const wasm = await readFile(new URL('../dist/lab.wasm', import.meta.url))
const x = instantiate(new WebAssembly.Module(wasm))

function make(settings) {
  const work = renderPart(x, settings)
  let step
  while (!(step = work.next()).done);
  return step.value
}

/** The largest value and the largest step between neighbours, and the step from the end back to the start. */
function measure(data) {
  let peak = 0
  let step = 0
  for (let i = 0; i < data.length; i++) {
    if (!Number.isFinite(data[i])) return { peak: NaN }
    peak = Math.max(peak, Math.abs(data[i]))
    if (i) step = Math.max(step, Math.abs(data[i] - data[i - 1]))
  }
  return { peak, step, seam: Math.abs(data[0] - data.at(-1)) }
}

/** A browser's `Worker` made of a Node thread. */
class WebWorker {
  static running = 0
  constructor(url) {
    WebWorker.running++
    const code = `const { parentPort } = require('node:worker_threads')
      globalThis.postMessage = (data, transfer) => parentPort.postMessage(data, transfer)
      globalThis.onmessage = null
      const ready = import(${JSON.stringify(url.href)})
      parentPort.on('message', async (data) => { await ready; globalThis.onmessage({ data }) })`
    this.thread = new Thread(code, { eval: true })
    this.thread.on('message', (data) => this.onmessage({ data }))
    this.thread.on('error', (error) => this.onerror(error))
  }
  postMessage(data) { this.thread.postMessage(data) }
  terminate() {
    WebWorker.running--
    this.thread.terminate()
  }
}
globalThis.Worker = WebWorker

test('every style and part is heard, finite, below full scale and joins without a click', () => {
  const styles = styleNames(x)
  assert.equal(styles.length, 13)
  for (const style of styles.keys()) {
    for (const part of PARTS) {
      const made = make({ part, style, bars: 2, rate: 22050, seed: style })
      assert.equal(made.name, `${styles[style]} ${part}`)
      for (const data of made.channels) {
        const { peak, step, seam } = measure(data)
        assert.ok(peak > 0.02 && peak < 0.9, `${made.name}: peak ${peak}`)
        assert.ok(seam <= step, `${made.name}: ${seam} at the seam, ${step} elsewhere`)
      }
    }
  }
})

test('the same seed gives the same audio and another seed does not', () => {
  for (const part of PARTS) {
    const [a, b, c] = [7, 7, 8].map((seed) => make({ part, seed, bars: 2 }).channels)
    assert.deepEqual(a, b)
    assert.notDeepEqual(a, c)
  }
})

test('a variation changes each part, and 0 is the first version', () => {
  for (const part of PARTS) {
    const [first, same, other] = [{}, { variation: 0 }, { variation: 9 }].map((more) => make({ part, seed: 7, bars: 2, ...more }).channels)
    assert.deepEqual(first, same)
    assert.notDeepEqual(first, other)
  }
})

test('the length is that of the bars, to the frame', () => {
  for (const rate of [44100, 48000]) {
    for (const bpm of [90, 123.45, 174]) {
      // Four quarter notes a bar, and three and a half in "Seven-step".
      for (const [style, beats] of [[0, 8], [12, 7]]) {
        const { channels } = make({ style, bars: 2, bpm, rate })
        assert.deepEqual(channels.map((data) => data.length), Array(2).fill(Math.round((beats * 60 / bpm) * rate)))
      }
    }
  }
})

test('what rings past the end is heard at the start', () => {
  const note = { start: 1.5, length: 0.5, pitch: 60, velocity: 1 }
  // The pad fades for two seconds. Only its tail can sound before its first note.
  const { channels: [data], name } = make({ notes: [note], beats: 2, preset: 3, name: 'Pad' })
  assert.equal(name, 'Pad')
  assert.equal(data.length, 48000)
  assert.ok(measure(data.subarray(0, 4800)).peak > 0.001)
  const { step, seam } = measure(data)
  assert.ok(seam <= step)
})

// Unison, one voice, the sub, the pitch envelope the LFOs and the pressure of the Synth, at rest.
const REST = [1, 15, 0.5, 0, 0, 0, 0, 0, 0, 0.2, 0, 0.3, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]

test('notes play with a list of settings, and a key pressed again starts over', () => {
  const sine = [3, 3, 0, 0, 0.5, 0, 20000, 0, 0, 0.001, 0.005, 1, 0.005, 0.001, 0.005, 1, 0.005, 5, 0, 0, 0, 0, 0.5, ...REST]
  const notes = [{ start: 0, length: 4, pitch: 69, velocity: 1 }, { start: 1, length: 1, pitch: 69, velocity: 1 }]
  const { channels: [data] } = make({ notes, sound: sine, beats: 4 })
  const crossings = (from, to) => data.subarray(from, to).filter((v, i, part) => i && part[i - 1] < 0 && v >= 0).length
  assert.ok(Math.abs(crossings(0, 24000) - 220) <= 1)
  assert.ok(measure(data.subarray(24000, 47000)).peak > 0.1)
  // The second press ends at beat 2, although the first was to last until beat 4.
  assert.ok(measure(data.subarray(52000, 90000)).peak < 0.001)
})

test('bad input is refused', () => {
  const bad = [
    { part: 'flute' }, { mode: 'lydian' }, { style: 13 }, { tonic: 12 }, { bars: 0 }, { bars: 17 }, { bars: 1.5 },
    { density: 101 }, { complexity: 101 }, { seed: -1 }, { seed: NaN }, { variation: 0.5 }, { bpm: 0 }, { bpm: 401 }, { bpm: NaN },
    { rate: 0 }, { rate: 1e9 }, { rate: NaN }, { bars: 16, bpm: 20, rate: 192000 },
  ]
  const note = { start: 0, length: 1, pitch: 60, velocity: 1 }
  for (const wrong of [{ start: -1 }, { start: 4 }, { length: 0 }, { length: NaN }, { pitch: 128 }, { pitch: NaN }, { velocity: 2 }]) {
    bad.push({ notes: [{ ...note, ...wrong }], beats: 4 })
  }
  for (const wrong of [{ beats: 0 }, { beats: Infinity }, { preset: 18 }, { sound: [1] }, { sound: Array(47).fill(1e9) }]) {
    bad.push({ notes: [note], beats: 4, ...wrong })
  }
  for (const settings of bad) assert.throws(() => make(settings), Error, JSON.stringify(settings))
  assert.equal(x.lab_run(99n, 1), -1)
  assert.equal(x.lab_read(99n, 0, 0, 0, 0), 0)
  assert.equal(x.lab_close(99n), 0)
  // It still works after all of that: nothing trapped.
  assert.equal(make({ bars: 1 }).channels.length, 2)
})

test('a worker makes the part, reports progress and says what is wrong', async () => {
  const seen = []
  const made = await makePart({ part: 'bass', bars: 2 }, { wasm, onProgress: (done) => seen.push(done) })
  assert.deepEqual(made, make({ part: 'bass', bars: 2 }))
  assert.ok(seen.length > 2 && seen.every((done, i) => i === 0 || done >= seen[i - 1]))
  assert.equal(seen.at(-1), 1)
  await assert.rejects(makePart({ bars: 99 }, { wasm }), /out of range/)
  assert.equal(WebWorker.running, 0)
})

test('stopping ends the work', async () => {
  const control = new AbortController()
  const long = { part: 'chords', bars: 16, bpm: 30 }
  await assert.rejects(makePart(long, { wasm, signal: control.signal, onProgress: () => control.abort() }), { name: 'AbortError' })
  await assert.rejects(makePart(long, { wasm, signal: control.signal }), { name: 'AbortError' })
  assert.equal(WebWorker.running, 0)
})
