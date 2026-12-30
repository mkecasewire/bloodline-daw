// Run after `node tools/build.mjs tune`: node --test web/tune-worker.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { tuneClip } from './tune-worker.js'
import { instantiate } from './wasm.js'

const x = instantiate(new WebAssembly.Module(await readFile(new URL('../dist/tune.wasm', import.meta.url))))
const RATE = 48000
const C_MAJOR = { root: 0, steps: 0b101010110101, strength: 1, glide: 0.03, vibrato: 1, own: [] }

/** A voice-like tone that sings `[pitch, seconds]` one after the other, with a short breath in front of each. */
function sing(line, level = 0.2) {
  const out = new Float32Array(line.reduce((n, [, seconds]) => n + Math.round(seconds * RATE), 0))
  let at = 0
  for (const [pitch, seconds] of line) {
    const n = Math.round(seconds * RATE)
    const step = 2 * Math.PI * 440 * 2 ** ((pitch - 69) / 12) / RATE
    for (let i = 4800; i < n; i++) {
      const edge = Math.min(1, (i - 4800) / 480, (n - i) / 480)
      for (let k = 1; k <= 6; k++) out[at + i] += edge * level / k * Math.sin(k * step * i)
    }
    at += n
  }
  return out
}

const run = (clip, settings, progress) => tuneClip(x, { rate: RATE, ...clip, settings: { ...C_MAJOR, ...settings } }, progress)
const rows = (notes) => Array.from({ length: notes.length / 4 }, (_, i) => [...notes.subarray(4 * i, 4 * i + 4)])
/** The pitches heard in a result. */
const heard = (result) => rows(run(result).notes).map(([, , sung]) => sung)
const near = (got, want, by = 0.06) => {
  assert.equal(got.length, want.length, `${got}`)
  got.forEach((pitch, i) => assert.ok(Math.abs(pitch - want[i]) < by, `${got} is not ${want}`))
}

// C, E and G, all 40 hundredths flat. The clip begins half a second into the recording.
const FLAT = [[59.6, 0.8], [63.6, 0.8], [66.6, 0.8]]
const flat = sing([[50, 0.5], ...FLAT])
const clip = { channels: [flat], offset: 0.5, dur: 2.4 }

test('a line sung 40 hundredths flat comes out in tune, only the part the clip plays', () => {
  const steps = []
  const result = run(clip, {}, (p) => steps.push(p))
  near(rows(result.notes).map((n) => n[2]), [59.6, 63.6, 66.6])
  assert.deepEqual(rows(result.notes).map((n) => n[3]), [60, 64, 67])
  assert.ok(result.offset === 0 && Math.abs(result.dur - 2.4) < 1e-9 && result.channels[0].length === 2.4 * RATE)
  near(heard(result), [60, 64, 67])
  assert.ok(steps.length > 1 && steps.every((p, i) => p >= 0 && p < 1 && (!i || p >= steps[i - 1])))
})

test('a note goes where it was moved, another stays as sung, and both sides of a stereo clip move together', () => {
  const result = run({ ...clip, channels: [flat, flat.map((v) => v / 2)] }, { own: [0, 65, -1] })
  assert.deepEqual(rows(result.notes).map((n) => n[3]).slice(0, 2), [60, 65])
  near(heard(result), [60, 65, 66.6])
  assert.ok(result.channels[1].every((v, i) => Math.abs(v - result.channels[0][i] / 2) < 1e-4))
})

test('half the strength goes half the way, and none changes nothing', () => {
  near(heard(run(clip, { strength: 0.5 })), [59.8, 63.8, 66.8])
  near(heard(run(clip, { strength: 0 })), [59.6, 63.6, 66.6])
})

test('a chord, drums and silence are refused in words', () => {
  const seconds = [0, 1, 2]
  const chord = [48, 52, 55].map((p) => sing(seconds.map(() => [p, 0.8]))).reduce((a, b) => a.map((v, i) => v + b[i]))
  let seed = 1
  const noise = () => (seed = (seed * 16807) % 2147483647) / 2147483647 * 2 - 1
  const drums = Float32Array.from({ length: 2 * RATE }, (_, i) => noise() * 0.5 * Math.exp(-(i % 12000) / 1500))
  for (const audio of [chord, drums, new Float32Array(RATE)]) {
    assert.throws(() => run({ channels: [audio], offset: 0, dur: audio.length / RATE }), /No clear single voice/)
  }
})
