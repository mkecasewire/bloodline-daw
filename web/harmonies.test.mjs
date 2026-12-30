// Run after `node tools/build.mjs`: node --test web/harmonies.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { clipTime, createHarmonies, hearVoice, singVoice, songChords } from './harmonies.js'
import { instantiate } from './wasm.js'

const file = (name) => readFile(new URL(`../dist/${name}.wasm`, import.meta.url))
const x = instantiate(new WebAssembly.Module(await file('tune')))
const RATE = 24000
const C_MAJOR = { root: 0, scale: 0b101010110101, higher: 0 }

const hz = (pitch) => 440 * 2 ** ((pitch - 69) / 12)
function tones(pitches, seconds, level = 0.1) {
  return Float32Array.from({ length: seconds * RATE }, (_, i) => {
    let sum = 0
    for (const pitch of pitches) for (let k = 1; k <= 6; k++) sum += level / k * Math.sin(2 * Math.PI * k * hz(pitch) * i / RATE)
    return sum * Math.min(1, i / 480, (seconds * RATE - i) / 480)
  })
}
// How strong a frequency is in the middle of a sound.
function strength(data, pitch) {
  let [re, im] = [0, 0]
  const from = data.length / 4
  for (let i = from; i < 3 * from; i++) {
    const w = 1 - Math.cos(2 * Math.PI * (i - from) / (2 * from))
    re += w * data[i] * Math.cos(2 * Math.PI * hz(pitch) * i / RATE)
    im += w * data[i] * Math.sin(2 * Math.PI * hz(pitch) * i / RATE)
  }
  return Math.hypot(re, im) / from
}

test('a voice sings a third above, or the note of the chord under it, also for a stereo clip', () => {
  const sung = tones([60], 1.5)
  for (const channels of [[sung], [sung, sung]]) {
    const job = hearVoice(x, RATE, channels)
    const plain = singVoice(x, job, channels, { ...C_MAJOR, steps: [2] }, [], 0)
    assert.equal(plain.length, sung.length)
    assert.ok(strength(plain, 64) > 5 * strength(plain, 65) && strength(plain, 64) > 5 * strength(plain, 60))
    const chord = singVoice(x, job, channels, { ...C_MAJOR, steps: [2] }, [[0, 1.5, 5, 0]], 0)
    assert.ok(strength(chord, 65) > 5 * strength(chord, 64))
    x.tune_close(job)
  }
  assert.equal(hearVoice(x, RATE, [new Float32Array(RATE)]), 0)
  assert.throws(() => hearVoice(x, 100, [sung]), /cannot be read/)
})

test('chords are found in the song around the clip', async () => {
  const listen = instantiate(new WebAssembly.Module(await file('listen')))
  // C major for four seconds, then F major. The clip begins at second 2.
  const chords = new Float32Array(8 * RATE)
  chords.set(tones([48, 60, 64, 67], 4, 0.05))
  chords.set(tones([53, 60, 65, 69], 4, 0.05), 4 * RATE)
  const plan = Float64Array.from([
    2, 120, 4, 0, 0, 0, 8, 1, 1, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0,
    1, 1, 0, 1, 0, 1, 0, 1, 0, 0, 8, 1, 0, 0, 1, 0,
  ])
  const rows = await songChords(listen, await file('engine'), { plan, rate: RATE, from: 2, to: 8 }, async () => ({ rate: RATE, channels: [chords] }))
  const at = (second) => rows.find(([from, to]) => from <= second && to > second)?.slice(2)
  assert.deepEqual([at(3), at(6)], [[0, 0], [5, 0]])
})

test('seconds of the song become seconds of a clip that is stretched', () => {
  const times = [4, 0, 5, 1.2, 6, 1.8]
  assert.deepEqual([4, 4.5, 5.5, 6, 7].map((t) => +clipTime(times, t).toFixed(6)), [0, 0.6, 1.5, 1.8, 2.4])
})

test('a recording that is gone fails in words, and a stopped request says nothing', async () => {
  const told = []
  const text = new TextEncoder().encode(JSON.stringify({ clip: 7, chords: false, times: [0, 0, 1, 1] }))
  const write = (Type, words) => (ptr, room) => {
    if (room >= words.length) new Type(x.memory.buffer, ptr, words.length).set(words)
    return words.length
  }
  const app = {
    memory: x.memory, blood_alloc: x.blood_alloc, blood_free: x.blood_free,
    app_harmony_request: (h, ...out) => write(Uint8Array, text)(...out),
    app_clip_source: (h, clip, ...out) => write(Float64Array, [1, 0, 1])(...out),
    app_harmony: (h, clip, progress) => { told.push([clip, progress]); return 1 },
  }
  let found
  const harmonies = createHarmonies({
    ui: () => ({ exports: app, handle: 1, wake() {} }), report: (words) => told.push(words),
    store: { sample: () => new Promise((resolve) => { found = resolve }) },
  })
  const first = harmonies.start()
  found()
  await first
  assert.deepEqual(told, [[7, -1], 'The recording of this clip is missing.'])
  const second = harmonies.start()
  harmonies.stop()
  found()
  await second
  assert.equal(told.length, 2)
})
