// Run after `node tools/build.mjs repair`: node --test web/paint-worker.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { removed } from './clip-job.js'
import { paintClip } from './paint-worker.js'
import { contrasted, moved, readPaintView } from './paint-view.js'
import { instantiate, lend } from './wasm.js'

const module = new WebAssembly.Module(await readFile(new URL('../dist/repair.wasm', import.meta.url)))
const x = instantiate(module)
const RATE = 44100
const sine = (hz, level) => (t) => level * Math.sin(2 * Math.PI * hz * t)
const make = (seconds, ...parts) => Float32Array.from({ length: seconds * RATE }, (_, i) => parts.reduce((sum, part) => sum + part(i / RATE), 0))
const rms = (data, from, to) => Math.sqrt(data.subarray(from * RATE, to * RATE).reduce((sum, v) => sum + v * v, 0) / ((to - from) * RATE))
const run = (own, clip, steps, progress) => paintClip(own, { ...clip, rate: RATE, settings: { steps } }, progress)
const box = (from, to, low, high, gain = -1) => ({ partials: 0, gain, points: [from, low, to, low, to, high, from, high] })

const music = [sine(330, 0.2), sine(495, 0.1)]
const beep = (t) => t >= 3 && t < 4 ? sine(1500, 0.3)(t) + sine(3000, 0.1)(t) : 0

test('places count in the clip, both channels change and the rest of the recording does not', () => {
  const plain = make(6, ...music)
  const clip = { offset: 1.5, dur: 4 }
  const channels = [make(6, ...music, beep), make(6, ...music, beep)]
  const from = 1.5 * RATE
  const steps = [{ partials: -1, gain: -1, points: [2, 1510] }]
  const seen = []
  const first = run(x, { ...clip, channels: channels.map((c) => c.slice()) }, steps, (p) => seen.push(p))
  assert.equal(first.offset, 0)
  assert.equal(first.dur, 4)
  assert.ok(first.channels.length === 2 && first.channels[1].length === 4 * RATE)
  assert.equal(first.notes[0], 3) // the tone and the one above it
  assert.ok(Math.abs(first.notes[1] - 1.5) < 0.07 && Math.abs(first.notes.at(-2) - 2.5) < 0.07 && Math.abs(first.notes.at(-1) - 1500) < 3)
  assert.ok(seen.length === 1 && seen[0] > 0 && seen[0] < 1)
  for (const [c, data] of first.channels.entries()) {
    assert.deepEqual(data.subarray(0, 1.3 * RATE), channels[c].subarray(from, from + 1.3 * RATE))
    const off = removed({ rate: RATE, channels: [data] }, { channels: [plain.subarray(from, from + 4 * RATE)] })
    assert.ok(rms(off.channels[0], 1.6, 2.4) < 0.002, 'the music is as it was')
  }
  // Asking again with the way that was found gives the same audio.
  const found = { partials: first.notes[0], gain: -1, points: [...first.notes.subarray(1)] }
  const again = run(x, { ...clip, channels: channels.map((c) => c.slice()) }, [found])
  assert.equal(again.notes, undefined)
  assert.ok(rms(removed({ rate: RATE, channels: [again.channels[0]] }, first).channels[0], 0, 4) < 1e-4)
})

test('a place without a tone or without anything louder keeps the audio and says so', () => {
  const channels = () => [make(3, ...music)]
  const clip = { offset: 0, dur: 3 }
  const none = run(x, { ...clip, channels: channels() }, [{ partials: -1, gain: -1, points: [1, 5000] }])
  assert.deepEqual([...none.notes], [0])
  assert.deepEqual(none.channels, channels())
  const same = run(x, { ...clip, channels: channels() }, [box(1, 1.2, 300, 360)])
  assert.deepEqual([...same.notes], [-2])
  const huge = run(x, { offset: 0, dur: 200, channels: [new Float32Array(200 * RATE)] }, [box(0, 200, 0, 22050)])
  assert.deepEqual([...huge.notes], [-1])
  const loud = channels()[0].map((v) => v * 1e38)
  const refused = run(x, { ...clip, channels: [loud.slice()] }, [box(1, 1.2, 300, 360)])
  assert.deepEqual([...refused.notes], [-3])
  assert.deepEqual(refused.channels, [loud])
})

test('the exports refuse numbers that make no sense', () => {
  const audio = make(1, ...music)
  const paint = (rate, points, partials, gain) => lend(x, [audio, Float64Array.from(points)], (l, n, p, m) => x.repair_paint(l, n, 0, 0, rate, p, m, partials, gain))
  const good = [100, 200, 900, 200, 900, 400]
  assert.equal(paint(RATE, good, 0, 0.5), 0)
  for (const bad of [[0, good, 0, 0.5], [RATE, good.slice(1), 0, 0.5], [RATE, [], 0, 0.5], [RATE, good, NaN, 0.5], [RATE, good, 2 ** 40, 0.5], [RATE, good, -1, 0.5], [RATE, good, 0, NaN], [RATE, good, 0, 2],
    [RATE, [100, 200, 900, 200, 1e12, 400], 0, 0.5], [RATE, [100, 200, NaN, 200, 900, 400], 0, 0.5]]) assert.equal(paint(...bad), 1)
  assert.equal(lend(x, [audio, new Float64Array(1003)], (l, n, o, m) => x.repair_tone(l, n, 0, 0, RATE, NaN, 440, o, m)), 0)
  assert.equal(lend(x, [audio, new Float64Array(10)], (l, n, o, m) => x.repair_tone(l, n, 0, 0, RATE, 9, 330, o, m)), 0)
})

test('in ten minutes of stereo only the part around the shape is worked on', () => {
  const second = make(1, ...music)
  const channels = [0, 1].map(() => {
    const data = new Float32Array(600 * RATE)
    for (let s = 0; s < 600; s++) data.set(second, s * RATE)
    return data
  })
  const own = instantiate(module)
  const result = run(own, { channels, offset: 0, dur: 600 }, [box(300, 300.2, 400, 600, 0.1)])
  assert.equal(result.channels[1].length, 600 * RATE)
  assert.ok(own.memory.buffer.byteLength < 40 * 2 ** 20)
  assert.ok(result.channels[0][300.1 * RATE] !== second[0.1 * RATE] && result.channels[0][299 * RATE + 7] === second[7])
})

test('the numbers for the picture are read as a view and lines, and an old picture lands where it belongs', () => {
  assert.equal(readPaintView(new Float64Array(0)), null)
  const view = readPaintView(Float64Array.from([1, 2, 0, 9, 10, 20, 300, 200, 0, 9, 20, 20000, 2, 25, 14, 7, 8, 0, 1, 2, 1, 2, 3, 4, 1, 0, 1, 5, 6]))
  assert.equal(view.steps, 2)
  assert.deepEqual(view.lines.map((l) => [l.kind, l.form, [...l.points]]), [[0, 1, [1, 2, 3, 4]], [1, 0, [5, 6]]])
  assert.deepEqual([view.contrast, view.brush], [25, { radius: 14, x: 7, y: 8 }])
  const old = { from: 0, span: 10, low: 100, high: 10000 }
  assert.deepEqual(moved(old, old, 200, 100), [0, 0, 200, 100])
  const [left, top, wide, tall] = moved(old, { from: 5, span: 5, low: 100, high: 1000 }, 200, 100)
  assert.ok(left === -200 && wide === 400 && Math.abs(top + 100) < 1e-9 && Math.abs(tall - 200) < 1e-9)
})

test('louder is lighter at every contrast, in grey too, and more contrast sets the middle further apart', () => {
  const light = (word) => 0.2126 * (word & 255) + 0.7152 * (word >> 8 & 255) + 0.0722 * (word >> 16 & 255)
  for (const contrast of [0, 50, 100]) {
    const grey = [...contrasted(contrast)].map(light)
    assert.ok(grey.every((v, i) => !i || v >= grey[i - 1]) && grey[255] - grey[0] > (contrast < 50 ? 70 : 200))
  }
  const apart = (contrast) => light(contrasted(contrast)[150]) - light(contrasted(contrast)[106])
  assert.ok(apart(100) > 2 * apart(0))
})

test('painted boxes take out what they cover and nothing between them', () => {
  const plain = make(3, ...music)
  const clip = { offset: 0, dur: 3 }
  const boxes = { partials: -2, gain: 0, points: [1, 300, 2, 360, 1, 1000, 1.5, 1100, 1.5, 1000, 2, 1100] }
  const { channels: [made], notes } = run(x, { ...clip, channels: [plain.slice()] }, [boxes])
  assert.equal(notes, undefined)
  const left = removed({ rate: RATE, channels: [plain] }, { channels: [made] }).channels[0]
  assert.ok(Math.abs(rms(left, 1.2, 1.8) - 0.2 / Math.SQRT2) < 0.01, 'only the lower tone went')
  assert.deepEqual(made.subarray(0, 0.9 * RATE), plain.subarray(0, 0.9 * RATE))
})
