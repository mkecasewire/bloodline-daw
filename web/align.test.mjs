import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { lineUpPair } from './align-worker.js'
import { instantiate, lend } from './wasm.js'

const x = instantiate(await WebAssembly.compile(await readFile(new URL('../dist/align.wasm', import.meta.url))))
const rate = 48000

// Deterministic pseudo-random signal with broadband energy so alignment has a sharp unique peak.
function seededNoise(seed, length) {
  let s = seed >>> 0
  const out = new Float32Array(length)
  for (let i = 0; i < length; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    out[i] = (s / 0x80000000 - 1) * 0.5
  }
  return out
}

// Returns a copy of `signal` shifted later (positive `shift`) or earlier (negative `shift`) by exact frames.
function shifted(signal, shift, gain = 1) {
  const out = new Float32Array(signal.length)
  for (let i = 0; i < signal.length; i++) {
    const src = i + shift
    if (src >= 0 && src < signal.length) out[i] = signal[src] * gain
  }
  return out
}

test('copies shifted by positive and negative frame counts land to the exact frame', () => {
  const source = seededNoise(101, 4 * rate)
  for (const shift of [1234, -2345, 7777, -1]) {
    const copy = shifted(source, shift)
    const match = lineUpPair(x, { rate, channels: [source] }, { rate, channels: [copy] })
    assert.equal(match.ok, true)
    assert.equal(match.flipped, false)
    assert.ok(match.confidence > 0.5, `expected high confidence, got ${match.confidence}`)
    assert.equal(Math.round(match.offsetS * rate), shift)
  }
})

test('unrelated recordings are refused', () => {
  const a = seededNoise(1, 3 * rate)
  const b = seededNoise(9999, 3 * rate)
  assert.deepEqual(lineUpPair(x, { rate, channels: [a] }, { rate, channels: [b] }), { ok: false })

  const c = seededNoise(12345, 4 * rate)
  const d = seededNoise(67890, 3 * rate)
  assert.deepEqual(lineUpPair(x, { rate, channels: [c] }, { rate, channels: [d] }), { ok: false })

  // Steady tones share nothing but being steady.
  const env = (i, n) => 0.5 - 0.5 * Math.cos((2 * Math.PI * Math.min(i, n - 1 - i)) / Math.min(n / 2, 0.25 * rate))
  const toneA = Float32Array.from({ length: 3 * rate }, (_, i) => (i < 0.25 * rate || i > 2.75 * rate ? env(i, 3 * rate) : 1) * 0.4 * Math.sin((2 * Math.PI * 220 * i) / rate))
  const toneB = Float32Array.from({ length: 4 * rate }, (_, i) => (i < 0.25 * rate || i > 3.75 * rate ? env(i, 4 * rate) : 1) * 0.4 * Math.sin((2 * Math.PI * 330 * i) / rate))
  assert.equal(lineUpPair(x, { rate, channels: [toneA] }, { rate, channels: [toneB] }).ok, false)
})

test('a loop that fits in several places says so', () => {
  const round = seededNoise(5, rate)
  const loop = Float32Array.from({ length: 5 * rate }, (_, i) => round[i % rate])
  assert.deepEqual(lineUpPair(x, { rate, channels: [loop] }, { rate, channels: [loop.slice(rate / 2, 2.5 * rate)] }), { ok: false, several: true })
})

test('three clips align to the first on the exact frame', () => {
  const first = seededNoise(42, 4 * rate)
  const secondShift = 3500
  const thirdShift = -1820
  const second = shifted(first, secondShift)
  const third = shifted(first, thirdShift)

  const m2 = lineUpPair(x, { rate, channels: [first] }, { rate, channels: [second] })
  const m3 = lineUpPair(x, { rate, channels: [first] }, { rate, channels: [third] })

  assert.equal(m2.ok, true)
  assert.equal(m3.ok, true)
  // Moving clip 2 and clip 3 by their offsets puts both starts on frame 0 relative to clip 1.
  assert.equal(Math.round(m2.offsetS * rate) - secondShift, 0)
  assert.equal(Math.round(m3.offsetS * rate) - thirdShift, 0)
})

test('opposite-polarity shifted copy reports flipped and exact frame offset', () => {
  const ref = seededNoise(7, 4 * rate)
  const shift = 4321
  const inverted = shifted(ref, shift, -1)
  const match = lineUpPair(x, { rate, channels: [ref] }, { rate, channels: [inverted] })
  assert.equal(match.ok, true)
  assert.equal(match.flipped, true)
  assert.equal(Math.round(match.offsetS * rate), shift)
})

test('mismatched sample rate is rejected cleanly', () => {
  const a = seededNoise(3, 2 * rate)
  assert.deepEqual(lineUpPair(x, { rate: 48000, channels: [a] }, { rate: 44100, channels: [a] }), { ok: false, reason: 'rate' })
})

test('bad, empty, mismatched buffers and short out never trap', () => {
  const ok = seededNoise(11, rate)
  const empty = new Float32Array(0)
  const short = new Float32Array(100)
  const badOut = new Float64Array(3)
  const goodOut = new Float64Array(4)

  const call = (l, r, sl, sr, fs, out) =>
    lend(x, [l, r, sl, sr, out], (lp, ll, rp, rl, slp, sll, srp, srl, op, ol) =>
      x.align_line_up(lp, ll, rp, rl, slp, sll, srp, srl, fs, op, ol))

  assert.equal(call(ok, empty, ok, empty, rate, badOut), 0)
  assert.equal(call(ok, empty, ok, empty, rate, new Float64Array(0)), 0)
  assert.equal(call(empty, empty, ok, empty, rate, goodOut), 0)
  assert.equal(call(ok, empty, empty, empty, rate, goodOut), 0)
  assert.equal(call(ok, short, ok, empty, rate, goodOut), 0)
  assert.equal(call(ok, empty, ok, short, rate, goodOut), 0)
  assert.equal(call(ok, empty, ok, empty, NaN, goodOut), 0)
  assert.equal(call(ok, empty, ok, empty, Infinity, goodOut), 0)
  assert.equal(call(ok, empty, ok, empty, 100, goodOut), 0)
  assert.equal(call(ok, empty, ok, empty, 400000, goodOut), 0)

  assert.deepEqual(lineUpPair(x, { rate, channels: [empty] }, { rate, channels: [ok] }), { ok: false })
  assert.deepEqual(lineUpPair(x, { rate, channels: [ok, short] }, { rate, channels: [ok] }), { ok: false })
})
