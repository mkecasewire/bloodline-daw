import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { findBeats, straightenClip } from './beats-worker.js'
import { instantiate } from './wasm.js'

const load = async (name) => instantiate(await WebAssembly.compile(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url))))
const x = await load('beats')
const engine = await load('engine')
const rate = 44100

// Clicks at these seconds, the first of every four an octave higher and louder.
function clicks(times, seconds) {
  const out = new Float32Array(Math.round(seconds * rate))
  times.forEach((time, k) => {
    const from = Math.round(time * rate)
    for (let i = 0; i < 0.03 * rate && from + i < out.length; i++) {
      out[from + i] += (k % 4 ? 0.5 : 0.9) * Math.exp(-i / (0.004 * rate)) * Math.sin(2 * Math.PI * (k % 4 ? 1000 : 2000) * i / rate)
    }
  })
  return out
}

// Where each click begins: the first sample over a tenth of the peak after 0.1 s of less.
function starts(data) {
  const found = []
  let last = -rate
  data.forEach((v, i) => {
    if (Math.abs(v) < 0.1) return
    if (i - last > 0.1 * rate) found.push(i / rate)
    last = i
  })
  return found
}

// 120 to 127.2 beats a minute over a minute: 6% faster at the end.
function faster() {
  const times = []
  for (let t = 0.7; t < 59.5; t += 60 / (120 * (1 + 0.06 * t / 60))) times.push(t)
  return times
}

test('a click track that speeds up by 6% is straight to within 5 ms afterwards', () => {
  const times = faster()
  // The clip plays from 1 s into a longer recording.
  const data = new Float32Array(61.5 * rate)
  data.set(clicks(times, 60), rate)
  const clip = { rate, channels: [data], offset: 1, dur: 60 }
  const words = findBeats(x, { rate, bar: 4, channels: [data.subarray(rate, 61 * rate)] })
  assert.equal(words[0], 4)
  // One more before the first click and one after the last go on in the silence.
  assert.ok(Math.abs(words[1] - times.length) <= 2, `${words[1]} of ${times.length} beats`)
  for (const bpm of [123, 100]) {
    const result = straightenClip(x, engine, { ...clip, settings: { bpm, beats: Array.from(words) } })
    assert.equal(result.channels.length, 1)
    const made = starts(result.channels[0])
    assert.equal(made.length, times.length)
    // Against the grid that fits best, over all of the clicks.
    const late = made.map((t, i) => t - i * 60 / bpm)
    const middle = (Math.max(...late) + Math.min(...late)) / 2
    const worst = Math.max(...late.map((t) => Math.abs(t - middle)))
    assert.ok(worst < 0.005, `${(worst * 1000).toFixed(2)} ms at ${bpm}`)
  }
})

test('music without a beat has none, and the map refuses nonsense', () => {
  const chord = Float32Array.from({ length: 12 * rate }, (_, i) =>
    0.2 * (Math.sin(2 * Math.PI * 220 * i / rate) + Math.sin(2 * Math.PI * 277.2 * i / rate)) * Math.min(1, i / rate))
  const words = findBeats(x, { rate, bar: 0, channels: [chord, chord] })
  assert.equal(words[1], 0)
  const clip = { rate, channels: [chord], offset: 0, dur: 12 }
  for (const beats of [Array.from(words), [4, 2, 1], [4, 2, 1, 2, 0, 1, 2, NaN]]) {
    assert.throws(() => straightenClip(x, engine, { ...clip, settings: { bpm: 120, beats } }), /cannot be made even/)
  }
  assert.throws(() => findBeats(x, { rate: 100, bar: 0, channels: [chord] }), /cannot be searched/)
})
