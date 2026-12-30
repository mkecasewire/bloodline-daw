// Run after `node tools/build.mjs edits`: node --test web/edits-worker.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { editClip } from './edits-worker.js'
import { instantiate } from './wasm.js'

const x = instantiate(new WebAssembly.Module(await readFile(new URL('../dist/edits.wasm', import.meta.url))))
const RATE = 48000
const wave = (frames, level, hz) => Float32Array.from({ length: frames }, (_, i) => level * Math.sin((i + 0.5) * 2 * Math.PI * hz / RATE))
const run = (edit, clip, settings) => editClip(x, { rate: RATE, ...clip, settings: { edit, ...settings } })
const peak = (channels) => Math.max(...channels.map((c) => c.reduce((high, v) => Math.max(high, Math.abs(v)), 0)))

// A clip that plays from 0.25 s to 0.75 s of a one-second recording.
const stereo = { channels: [wave(RATE, 0.25, 440), wave(RATE, 0.1, 300)], offset: 0.25, dur: 0.5 }
const mono = { channels: [stereo.channels[0]], offset: 0.25, dur: 0.5 }

test('reversing twice gives the first sound back, in stereo, in mono and between frames', () => {
  for (const clip of [stereo, mono, { ...stereo, offset: 0.2500071, dur: 0.4999903 }]) {
    const from = Math.round(clip.offset * RATE)
    const once = run('Reverse', clip)
    const part = clip.channels.map((c) => c.slice(from, from + once.channels[0].length))
    assert.ok(Math.abs(once.dur - clip.dur) < 1 / RATE && once.offset === 0)
    assert.deepEqual(once.channels, part.map((c) => c.slice().reverse()))
    const twice = run('Reverse', once)
    assert.deepEqual(twice, { channels: part, offset: 0, dur: once.dur })
  }
})

test('normalises to a peak and to a loudness', () => {
  assert.ok(Math.abs(20 * Math.log10(peak(run('Normalise', stereo, { target: -6 }).channels)) + 6) < 0.001)
  const loud = run('Normalise', { channels: [wave(RATE, 0.05, 997)], offset: 0, dur: 1 }, { loudness: true, target: -20 })
  // A mono sine at 997 Hz measures its level in dBFS less 3.01.
  assert.ok(Math.abs(20 * Math.log10(peak(loud.channels)) + 20 - 3.01) < 0.1)
})

test('mono, swapped sides and a removed offset', () => {
  const [left, right] = stereo.channels.map((c) => c.slice(RATE / 4, RATE * 3 / 4))
  assert.deepEqual(run('Swap left and right', stereo).channels, [right, left])
  const [middle, ...none] = run('Make mono', stereo).channels
  assert.equal(none.length, 0)
  assert.ok(middle.every((v, i) => Math.abs(v - (left[i] + right[i]) / 2) < 1e-6))
  const shifted = { ...stereo, channels: stereo.channels.map((c) => c.map((v) => v + 0.2)) }
  for (const c of run('Remove offset', shifted).channels) assert.ok(Math.abs(c.reduce((a, b) => a + b) / c.length) < 1e-6)
})

test('finds the silence at the ends within what the clip plays, and keeps the recording', () => {
  const channels = [new Float32Array(RATE), new Float32Array(RATE)]
  channels[1].fill(0.5, 0.4 * RATE, 0.6 * RATE)
  const { channels: same, offset, dur } = run('Remove silence', { channels, offset: 0.25, dur: 0.5 })
  assert.equal(same, channels)
  assert.ok(Math.abs(offset - 0.395) < 1e-9 && Math.abs(dur - 0.21) < 1e-9)
  assert.throws(() => run('Remove silence', { channels, offset: 0.45, dur: 0.1 }), /no silence/)
})

test('says why nothing can be done', () => {
  const silent = { channels: [new Float32Array(RATE)], offset: 0, dur: 1 }
  assert.throws(() => run('Remove silence', silent), /silent/)
  assert.throws(() => run('Normalise', silent, { target: -1 }), /silent/)
  assert.throws(() => run('Normalise', silent, { loudness: true, target: -14 }), /too quiet/)
  assert.throws(() => run('Swap left and right', mono), /mono/)
  assert.throws(() => run('Make mono', mono), /already mono/)
  assert.deepEqual(run('Reverse', silent).channels, silent.channels)
})
