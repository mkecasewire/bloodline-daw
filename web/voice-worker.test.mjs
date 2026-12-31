// Run after `node tools/build.mjs voice`: node --test web/voice-worker.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { tidyVoice } from './voice-worker.js'
import { instantiate } from './wasm.js'

const x = instantiate(new WebAssembly.Module(await readFile(new URL('../dist/voice.wasm', import.meta.url))))
const RATE = 48000
// Two seconds each: a vowel from 0 to 0.5 s and a click of the tongue at 1.2 s.
function voice(clicks) {
  const vowel = (t) => t < 0.5 ? [1, 2, 3, 4, 5, 6].reduce((sum, k) => sum + Math.sin(2 * Math.PI * 200 * k * t + k * k), 0) * 0.08 * Math.min(1, t * 50, (0.5 - t) * 50) : 0
  const click = (t) => clicks && t >= 1.2 && t < 1.204 ? 0.05 * Math.sin(2 * Math.PI * 3200 * (t - 1.2)) * Math.exp(-1500 * (t - 1.2)) : 0
  return Float32Array.from({ length: 6 * RATE }, (_, i) => vowel(i / RATE % 2) + click(i / RATE % 2))
}
const run = (data, settings) => tidyVoice(x, { channels: [data.slice(), data.slice()], rate: RATE, offset: 2, dur: 4, settings: { gains: [0, 0.5, 0], leave: [], ...settings } })
const most = (data, from, to) => data.subarray(from * RATE, to * RATE).reduce((a, v) => Math.max(a, Math.abs(v)), 0)

test('marks come in seconds of the clip, and one that is left alone keeps its sound', () => {
  const before = voice(true)
  const all = run(before)
  assert.equal(all.offset, 0)
  assert.equal(all.dur, 4)
  assert.deepEqual([all.notes[0], all.notes[1], all.notes[4], all.notes.length], [0, 2, 2, 7])
  assert.ok(Math.abs(all.notes[2] - 1.2) < 0.003 && Math.abs(all.notes[5] - 3.2) < 0.003)
  assert.ok(most(all.channels[0], 1.19, 1.21) < 0.015 && most(all.channels[1], 3.19, 3.21) < 0.015)
  assert.deepEqual(all.channels[0].slice(0, RATE), before.slice(2 * RATE, 3 * RATE))

  const one = run(before, { leave: [0] })
  assert.deepEqual(one.notes, all.notes)
  assert.deepEqual(one.channels[0].slice(RATE, 2 * RATE), before.slice(3 * RATE, 4 * RATE))
  assert.ok(most(one.channels[0], 3.19, 3.21) < 0.015)
})

test('a clip without any is refused with a reason, and so are bad settings', () => {
  assert.throws(() => run(voice(false)), /No pops, breaths or mouth clicks/)
  assert.throws(() => run(voice(true), { gains: [0, 0, NaN] }))
})
