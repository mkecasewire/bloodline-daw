// Run after `node tools/build.mjs`: node --test web/line-up-words.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { compareWords, createLineUpWords, joinLead, matchDouble, moveWords } from './line-up-words.js'
import { instantiate } from './wasm.js'

const module = async (name) => new WebAssembly.Module(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url)))
const tools = { align: instantiate(await module('align')), stretch: await module('stretch') }
const RATE = 16000
const VOWELS = [[800, 1200, 2500], [300, 2300, 3000], [320, 800, 2300], [500, 1900, 2500], [500, 900, 2400]]
const PHRASE = [[0, 220], [1, 247], [2, 262], [0, 294], [3, 247], [4, 220], [1, 262], [0, 247]]

function throws(seed) {
  let state = seed * 7919 + 104729
  return () => (state = (state * 48271 + 11) % 2147483647) / 2147483647
}

/** A made-up phrase: at each second of `starts` a vowel of a quarter of a second, over the hiss of a room. */
function sing(starts, seconds, { phrase = PHRASE, throat = 1, room = 0.001, seed = 1 } = {}) {
  const roll = throws(seed)
  const out = Float32Array.from({ length: seconds * RATE }, () => room * (2 * roll() - 1))
  starts.forEach((start, n) => {
    const [vowel, hz] = phrase[n]
    for (let h = 1; h * hz < 5000; h++) {
      const level = VOWELS[vowel].reduce((sum, f, k) => sum + [1, 0.6, 0.3][k] / (1 + ((h * hz - f * throat) / (0.12 * f * throat + 40)) ** 2), 0.01)
      for (let i = 0; i < 0.25 * RATE; i++) {
        const t = i / RATE
        out[Math.round(start * RATE) + i] += 0.1 * level / Math.sqrt(h) * Math.min(1, t / 0.01, (0.25 - t) / 0.03) * Math.sin(2 * Math.PI * h * hz * t + h)
      }
    }
  })
  return out
}
const clip = (data, start) => ({ rate: RATE, channels: [data], times: [start, 0, start + data.length / RATE, data.length / RATE] })
/** Where each sound begins, in seconds. */
function begins(data) {
  const out = []
  let quiet = 1
  for (let i = 0; i < data.length; i += 16) {
    const loud = data.subarray(i, i + 160).some((x) => Math.abs(x) > 0.04)
    if (loud && quiet > 0.03) out.push(i / RATE)
    quiet = loud ? 0 : quiet + 16 / RATE
  }
  return out
}
const sung = [0.3, 0.7, 1.1, 1.8, 2.2, 2.6, 3.3, 3.7]
const loose = [0.36, 0.74, 1.05, 1.88, 2.31, 2.6, 3.22, 3.75]
const room = [0.3, 0, 0]
const match = (lead, double, amount = 1) => matchDouble(tools, double, { amount, found: compareWords(tools.align, lead, double, room) })

test('a phrase with moved syllables sounds within 15 ms of the lead, at its own pitch, and the recording stays as it is', () => {
  const lead = clip(sing(sung, 4.3), 20)
  const double = clip(sing(loose, 4.3, { throat: 1.08, seed: 2 }), 20)
  const kept = double.channels[0].slice()
  const { channels, numbers } = match(lead, double)
  assert.deepEqual(double.channels[0], kept)
  const [wanted, was, now] = [lead, double, { channels }].map((x) => begins(x.channels[0]))
  assert.equal(was.length, 8)
  assert.equal(now.length, 8)
  now.forEach((at, i) => assert.ok(Math.abs(at - wanted[i]) < 0.015, `sound ${i} is at ${at}, not ${wanted[i]}`))
  assert.ok(numbers[2] > 0.08 && numbers[2] < 0.13)
  assert.deepEqual([...numbers.slice(0, 2), ...numbers.slice(3)], [0, 0])
  // Half as close: halfway.
  begins(match(lead, double, 0.5).channels[0]).forEach((at, i) => assert.ok(Math.abs(at - (wanted[i] + was[i]) / 2) < 0.015))
  // The first vowel still repeats 220 times a second.
  const from = Math.round((now[0] + 0.08) * RATE)
  const like = (lag) => { let sum = 0; for (let i = 0; i < 1600; i++) sum += channels[0][from + i] * channels[0][from + i + lag]; return sum }
  const best = Array.from({ length: 60 }, (_, i) => i + 50).reduce((a, b) => like(b) > like(a) ? b : a)
  assert.ok(Math.abs(RATE / best - 220) < 4)
})

test('another phrase, and a double in time already, are left alone', () => {
  const lead = clip(sing(sung, 4.3), 20)
  const other = [[2, 330], [3, 196], [1, 349], [2, 175], [1, 392], [3, 165], [4, 311], [2, 208]]
  const wrong = match(lead, clip(sing(loose.map((t, i) => t + 0.05 * (i % 3)), 4.3, { phrase: other, throat: 1.1, seed: 5 }), 20))
  assert.equal(wrong.channels, undefined)
  assert.ok(wrong.numbers.length > 3)
  // Two words at the end that are others are two places, and stay where they are.
  const mixed = clip(sing(loose, 4.3, { phrase: PHRASE.map(([v, hz], i) => i < 6 ? [v, hz] : [(v + 2) % 5, 175]), seed: 2 }), 20)
  const part = match(lead, mixed)
  assert.equal(part.numbers.length, 7)
  assert.ok(Math.abs(part.numbers[3] - 3.22) < 0.05 && Math.abs(part.numbers[5] - 3.75) < 0.05)
  assert.deepEqual(part.channels[0].subarray(3.3 * RATE, 3.4 * RATE), mixed.channels[0].subarray(3.3 * RATE, 3.4 * RATE))
  const same = match(lead, clip(sing(sung, 4.3, { seed: 3 }), 20))
  assert.equal(same.channels, undefined)
  assert.equal(match(lead, clip(new Float32Array(4 * RATE), 20)).channels, undefined)
})

test('a longer pause gets silence and a shorter one loses its middle, without the hiss being drawn out', () => {
  const data = new Float32Array(3 * RATE).map((_, i) => i < RATE || i >= 2 * RATE ? 0.5 * Math.sin(i / 10) : 0.01)
  const rows = (later) => [[0, 0, 0], [1, 1, 1], [2, 2 + later, 0], [3, 3 + later, 1]].map(([from, to, kind]) => ({ from, to, kind }))
  const longer = moveWords(tools.stretch, clip(data, 0), rows(0.5))
  assert.deepEqual([longer.before, longer.after], [0, 0.5])
  const [out] = longer.channels
  assert.equal(out.length, 3.5 * RATE + 1)
  assert.deepEqual([1.2, 1.6, 1.9, 2.3].map((t) => +out[t * RATE].toFixed(4)), [0.01, 0, 0, 0.01])
  // The words only move, so that they are the same to the last bit.
  assert.deepEqual(out.subarray(2.6 * RATE, 3.4 * RATE), data.subarray(2.1 * RATE, 2.9 * RATE))
  const [short] = moveWords(tools.stretch, clip(data, 0), rows(-0.6)).channels
  assert.ok(short.subarray(1.02 * RATE, 1.38 * RATE).every((x) => Math.abs(x - 0.01) < 1e-6))
  assert.deepEqual(short.subarray(1.5 * RATE, 2.3 * RATE), data.subarray(2.1 * RATE, 2.9 * RATE))
})

test('a first word that comes earlier begins before the clip', () => {
  const double = sing(loose, 4.3, { seed: 2 }).slice(0.34 * RATE)
  const { channels, numbers } = matchDouble(tools, clip(double, 20.34), {
    amount: 1, found: compareWords(tools.align, clip(sing(sung, 4.3), 20), clip(double, 20.34), [0.3, 0.3, 0.3]),
  })
  assert.ok(numbers[0] > 0.03 && numbers[0] < 0.08)
  assert.ok(Math.abs(begins(channels[0])[1] - numbers[0] + 0.34 - 0.7) < 0.015)
})

test('a lead that is cut into clips leads as the whole one does, with what overlaps or is missing between them', () => {
  const data = sing(sung, 4.3)
  const double = clip(sing(loose, 4.3, { throat: 1.08, seed: 2 }), 20)
  const piece = (from, to) => ({ rate: RATE, channels: [data.slice(from * RATE, to * RATE)], times: [20 + from, 0, 20 + to, to - from] })
  // The first two overlap, and between the last two only a pause is gone.
  const lead = joinLead([piece(0, 1.5), piece(1.4, 2.95), piece(3.1, 4.3)])
  assert.ok(lead.times.every((x, i) => i < 2 || x > lead.times[i - 2]))
  const now = begins(match(lead, double).channels[0])
  assert.equal(now.length, 8)
  now.forEach((at, i) => assert.ok(Math.abs(at - sung[i]) < 0.015, `sound ${i} is at ${at}, not ${sung[i]}`))
  // Of a long rest only a second of silence is kept.
  const far = joinLead([piece(0, 1.5), { ...piece(1.5, 4.3), times: [81.5, 0, 84.3, 2.8] }])
  assert.ok(far.channels[0].length < 5.4 * RATE && far.times.at(-2) === 84.3)
})

test('the points of a level line go along with their words', () => {
  const double = clip(sing(loose, 4.3, { throat: 1.08, seed: 2 }), 20)
  const found = compareWords(tools.align, clip(sing(sung, 4.3), 20), double, room)
  // Just before the fourth and the fifth word, and in the middle of the seventh.
  const { numbers } = matchDouble(tools, double, { amount: 1, found, points: [1.87, 2.3, 3.34] })
  numbers.slice(3).forEach((at, i) => assert.ok(Math.abs(at - [1.79, 2.19, 3.42][i]) < 0.015, `point ${i} is at ${at}`))
  assert.deepEqual(matchDouble(tools, double, { amount: 0, found, points: [1.87] }).numbers, [0, 0, 0, 1.87])
})

test('a recording that is gone fails in words, and a stopped request says nothing', async () => {
  const told = []
  const part = { clip: 7, times: [0, 0, 1, 1] }
  const text = new TextEncoder().encode(JSON.stringify({ lead: [part], doubles: [{ ...part, points: [], before: 0, after: 0, name: '' }], limit: 0.2, amount: 1 }))
  const { align } = tools
  const write = (Type, words) => (ptr, space) => {
    if (space >= words.length) new Type(align.memory.buffer, ptr, words.length).set(words)
    return words.length
  }
  const app = {
    memory: align.memory, blood_alloc: align.blood_alloc, blood_free: align.blood_free,
    app_words_request: (h, ...out) => write(Uint8Array, text)(...out),
    app_clip_source: (h, id, ...out) => write(Float64Array, [1, 0, 1])(...out),
    app_words: (h, progress) => { told.push(progress); return 1 },
  }
  let found = []
  const words = createLineUpWords({
    ui: () => ({ exports: app, handle: 1, wake() {} }), report: (message) => told.push(message),
    store: { sample: () => new Promise((resolve) => found.push(resolve)) },
  })
  const first = words.start()
  found.forEach((resolve) => resolve())
  await first
  assert.deepEqual(told, [-1, 'The recording for one of the clips is missing.'])
  found = []
  const second = words.start()
  words.stop()
  found.forEach((resolve) => resolve())
  await second
  assert.equal(told.length, 2)
})
