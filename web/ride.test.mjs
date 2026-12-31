// The worker's two measurements with the built modules: clips, and a track against the rest of the song.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { measureClip, measureSong } from './ride-worker.js'
import { instantiate } from './wasm.js'

const x = instantiate(new WebAssembly.Module(readFileSync(new URL('../dist/ride.wasm', import.meta.url))))
const wasm = readFileSync(new URL('../dist/engine.wasm', import.meta.url))
const rate = 16000
const tone = (seconds, gain) => Float32Array.from({ length: seconds * rate }, (_, i) => gain(i / rate) * Math.sin(2 * Math.PI * 997 * i / rate))

test('a clip gives a level for every 20 ms of the part that it plays', () => {
  const data = tone(4, (t) => (t < 2 ? 1 : 0.1))
  const levels = measureClip(x, { rate, channels: [data], offset: 1, dur: 2 })
  assert.equal(levels.length, 100)
  assert.ok(Math.abs(levels[30]) < 0.2, `${levels[30]}`)
  assert.ok(Math.abs(levels[80] + 20) < 0.2, `${levels[80]}`)
  assert.deepEqual(measureClip(x, { rate, channels: [data, data], offset: 1, dur: 2 }), levels)
  assert.equal(measureClip(x, { rate, channels: [data], offset: 9, dur: 2 }).length, 0)
  assert.throws(() => measureClip(x, { rate: 100, channels: [data], offset: 0, dur: 1 }))
})

test('the voice and the rest of the song are measured apart, after the faders', async () => {
  const sources = [tone(3, () => 0.5), tone(3, (t) => (t < 1.5 ? 0.05 : 0.2)), tone(3, () => 0.9)]
  // The voice at half its level, the band, and a muted track, which is part of neither.
  const plan = Float64Array.from([
    2, 120, 4, 0, 0, 0, 8, 0.01, 3, 0, 0, 0, 0, 1, 1, 3, 0, 0, 0, 0,
    7, 0.5, 0, 1, 0, 3, 8, 1, 0, 1, 0, 3, 9, 1, 0, 0, 0, 3,
    0, 1, 0, 0, 3, 1, 0, 0, 1, 1, 2, 0, 0, 3, 1, 0, 0, 1, 2, 3, 0, 0, 3, 1, 0, 0, 1,
    0, 0, 0,
  ])
  const reports = []
  const { heard, others } = await measureSong(x, {
    plan, track: 7, rate, wasm, sample: (id) => ({ rate, channels: [sources[id - 1]] }), progress: (part) => reports.push(part),
  })
  const near = (level, wanted) => assert.ok(Math.abs(level - wanted) < 0.5, `${level} is not ${wanted}`)
  assert.equal(heard.length, 150)
  near(heard[75], 20 * Math.log10(0.25))
  near(others[40], 20 * Math.log10(0.05))
  near(others[110], 20 * Math.log10(0.2))
  assert.ok(reports.every((part, i) => part >= 0 && part <= 1 && (!i || part >= reports[i - 1])))
  await assert.rejects(measureSong(x, { plan, track: 5, rate, wasm, sample: () => null, progress() {} }))
})
