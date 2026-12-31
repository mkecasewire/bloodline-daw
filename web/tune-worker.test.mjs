// Run after `node tools/build.mjs tune`: node --test web/tune-worker.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { tuneClip } from './tune-worker.js'
import { instantiate } from './wasm.js'

const module = new WebAssembly.Module(await readFile(new URL('../dist/tune.wasm', import.meta.url)))
const x = instantiate(module)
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

/** Corrects a clip as the page does it, piece by piece, and puts the result together. */
async function run({ channels, offset = 0, dur }, settings, more, wasm = x) {
  const start = Math.round(offset * RATE), frames = Math.round(dur * RATE)
  const out = channels.map(() => new Float32Array(frames))
  const result = await tuneClip(wasm, { rate: RATE, frames, dur, settings: { ...C_MAJOR, ...settings } }, {
    read: async (from, to) => channels.map((c) => c.slice(start + from, start + to)),
    write: (at, piece) => piece.forEach((part, i) => out[i].set(part, at)),
    ...more,
  })
  return { channels: out, ...result }
}
const rows = (notes) => Array.from({ length: notes.length / 4 }, (_, i) => [...notes.subarray(4 * i, 4 * i + 4)])
/** The pitches heard in a result. */
const heard = async (result) => rows((await run(result)).notes).map(([, , sung]) => sung)
const near = (got, want, by = 0.06) => {
  assert.equal(got.length, want.length, `${got}`)
  got.forEach((pitch, i) => assert.ok(Math.abs(pitch - want[i]) < by, `${got} is not ${want}`))
}

// C, E and G, all 40 hundredths flat. The clip begins half a second into the recording.
const FLAT = [[59.6, 0.8], [63.6, 0.8], [66.6, 0.8]]
const flat = sing([[50, 0.5], ...FLAT])
const clip = { channels: [flat], offset: 0.5, dur: 2.4 }

test('a line sung 40 hundredths flat comes out in tune, only the part the clip plays', async () => {
  const steps = []
  const result = await run(clip, {}, { progress: (p) => steps.push(p) })
  near(rows(result.notes).map((n) => n[2]), [59.6, 63.6, 66.6])
  assert.deepEqual(rows(result.notes).map((n) => n[3]), [60, 64, 67])
  assert.ok(result.offset === 0 && Math.abs(result.dur - 2.4) < 1e-9 && result.channels[0].length === 2.4 * RATE)
  near(await heard(result), [60, 64, 67])
  assert.ok(steps.length > 1 && steps.every((p, i) => p >= 0 && p < 1 && (!i || p >= steps[i - 1])))
})

test('a note goes where it was moved, another stays as sung, and both sides of a stereo clip move together', async () => {
  const result = await run({ ...clip, channels: [flat, flat.map((v) => v / 2)] }, { own: [0, 65, -1] })
  assert.deepEqual(rows(result.notes).map((n) => n[3]).slice(0, 2), [60, 65])
  near(await heard(result), [60, 65, 66.6])
  assert.ok(result.channels[1].every((v, i) => Math.abs(v - result.channels[0][i] / 2) < 1e-4))
})

test('half the strength goes half the way, and none changes nothing', async () => {
  near(await heard(await run(clip, { strength: 0.5 })), [59.8, 63.8, 66.8])
  near(await heard(await run(clip, { strength: 0 })), [59.6, 63.6, 66.6])
})

test('a chord, drums and silence are refused in words', async () => {
  const seconds = [0, 1, 2]
  const chord = [48, 52, 55].map((p) => sing(seconds.map(() => [p, 0.8]))).reduce((a, b) => a.map((v, i) => v + b[i]))
  let seed = 1
  const noise = () => (seed = (seed * 16807) % 2147483647) / 2147483647 * 2 - 1
  const drums = Float32Array.from({ length: 2 * RATE }, (_, i) => noise() * 0.5 * Math.exp(-(i % 12000) / 1500))
  for (const audio of [chord, drums, new Float32Array(RATE)]) {
    await assert.rejects(run({ channels: [audio], offset: 0, dur: audio.length / RATE }), /No clear single voice/)
  }
})

test('the first notes are taken back if there is no single voice in the end', async () => {
  const chord = [48, 52, 55].map((p) => sing(Array(30).fill([p, 1]))).reduce((a, b) => a.map((v, i) => v + b[i]))
  const voice = sing(Array(10).fill([60, 1]))
  const audio = new Float32Array(voice.length + chord.length)
  audio.set(voice)
  audio.set(chord, voice.length)
  const found = []
  await assert.rejects(run({ channels: [audio], dur: audio.length / RATE }, {}, { found: (notes) => found.push(notes.length) }), /No clear single voice/)
  assert.ok(found.length > 1 && found[0] > 0 && found.at(-1) === 0, `${found}`)
})

test('four minutes stay under 150 MB with their result, and the first notes come long before the end', async () => {
  // Some rests are needed for notes to be certain early; `sing` has one before each note.
  const verse = sing(Array.from({ length: 20 }, (_, i) => [59.6 + [0, 4, 7, 4][i % 4], 1]))
  const long = new Float32Array(240 * RATE)
  for (let at = 0; at < long.length; at += verse.length) long.set(verse, at)
  const own = instantiate(module)
  const found = []
  let reads = 0, first
  const result = await run({ channels: [long, long], dur: 240 }, {}, {
    read: (from, to) => (reads++, [long.slice(from, to), long.slice(from, to)]),
    found: (notes) => { found.push(notes); first ??= reads },
  }, own)
  const all = result.notes
  assert.equal(all.length, 4 * 240)
  assert.ok(found.length > 10 && found.every((notes) => notes.every((v, i) => v === all[i])))
  assert.ok(found[0].length < 4 * 20 && first < reads)
  assert.ok(own.memory.buffer.byteLength + 2 * result.channels[0].byteLength < 150 * 2 ** 20)
  near(await heard({ channels: [result.channels[0].slice(0, 3 * RATE)], dur: 3 }), [60, 64, 67])
})

test('wrong numbers and calls in the wrong order are refused', () => {
  const job = x.tune_open(RATE)
  for (const seconds of [NaN, -1, 0, Infinity]) assert.equal(x.tune_hear(job, seconds), -1)
  assert.equal(x.tune_start(job, 1, 0, 1), 0)
  assert.equal(x.tune_change(job, 0, 0, 0, 0, 0, 0, 0, 0), 0)
  assert.equal(x.tune_first(job, 0, 4095, 0, 0, 0, 0), 0)
  assert.equal(x.tune_hear(job, 1), 1)
  assert.equal(x.tune_feed(job, 0, 0, 0, 0), 0)
  assert.equal(x.tune_find(job, 0, 4095, 0, 0, 0, 0), 0)
  assert.equal(x.tune_close(job), 1)
  assert.equal(x.tune_hear(job, 1), -1)
  assert.equal(x.tune_change(job, 0, 0, 0, 0, 0, 0, 0, 0), 0)
})
