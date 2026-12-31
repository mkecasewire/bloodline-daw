import assert from 'node:assert/strict'
import { test } from 'node:test'
import { paintStrip, renderTile, spectrogram } from './spectrogram.js'

function setup(bytes = 4096) {
  const messages = []
  const worker = {
    postMessage(data) { messages.push(data) },
    terminate() { this.ended = true },
    answer(pixels = new Uint8ClampedArray(16 * 16 * 4)) { this.onmessage({ data: { pixels } }) },
  }
  const view = spectrogram({ worker, width: 16, bytes, rate: 48000, samples: new Float32Array(100) })
  const painted = []
  const show = (first, end, scale = 0) => {
    view.show({ first, end, step: 100, rows: 16, scale }, (x) => painted.push(x))
  }
  assert.equal(messages.shift().type, 'open')
  return { messages, worker, painted, show, view }
}

test('centre first, then neighbours, with the same tiles reused on a pan', () => {
  const { messages, worker, painted, show, view } = setup()
  show(16, 64)
  assert.equal(messages[0].first, 32)
  worker.answer()
  worker.answer()
  worker.answer()
  assert.deepEqual(painted, [32, 16, 48])
  show(32, 80)
  assert.deepEqual(painted.slice(3), [32, 48])
  assert.equal(messages.length, 4)
  assert.equal(messages[3].first, 64)
  worker.answer()
  view.close()
  assert.ok(worker.ended)
  assert.equal(view.cachedBytes(), 0)
})

test('superseded worker responses never paint or evict a wanted tile', () => {
  const { messages, worker, painted, show, view } = setup()
  show(0, 48)
  show(16, 32, 2)
  show(128, 144)
  assert.deepEqual(messages.map((m) => m.type), ['tile', 'cancel'])
  worker.answer()
  assert.deepEqual(painted, [])
  assert.equal(view.cachedBytes(), 0)
  assert.equal(messages[2].first, 128)
  worker.answer()
  assert.deepEqual(painted, [128])
})

test('a scroll stops analysis between strips', async () => {
  let cancelled = false
  const reads = []
  const pixels = await renderTile({ width: 64, rows: 4, step: 1, first: 128 }, (start, count) => {
    reads.push([start, count])
    return new Float32Array(count * 4)
  }, () => cancelled, () => { cancelled = true })
  assert.equal(pixels, null)
  assert.deepEqual(reads, [[128, 16]])
})

test('the cache stays bounded over 10000 random scrolls and evicts the least recently used', () => {
  const { messages, worker, painted, show, view } = setup(3072)
  show(0, 48)
  for (let i = 0; i < 3; i++) worker.answer()
  show(16, 32)
  show(48, 64)
  worker.answer()
  show(16, 32)
  assert.equal(messages.length, 4)
  let seed = 2
  for (let i = 0; i < 10000; i++) {
    seed = seed * 16807 % 2147483647
    const x = seed % 50000
    const n = painted.length
    show(x, x + 16, i % 3)
    while (painted.length - n < (x % 16 === 0 ? 1 : 2)) worker.answer()
    assert.ok(view.cachedBytes() <= 3072)
  }
  const tiny = setup(128)
  tiny.show(0, 16)
  tiny.worker.answer()
  assert.equal(tiny.view.cachedBytes(), 0)
})

test('tiles join exactly and the colours darken monotonically in every channel', async () => {
  const read = (first, count) => Float32Array.from({ length: count * 8 },
    (_, i) => -96 + (first + i % count + Math.floor(i / count) * 32) * 96 / 255)
  const whole = new Uint8ClampedArray(32 * 8 * 4)
  paintStrip(whole, 32, 0, read(0, 32), 32, 8)
  const joined = await renderTile({ first: 0, width: 32, rows: 8, step: 30000 }, read, () => false, () => {})
  assert.deepEqual(joined, whole)
  for (let c = 0; c < 3; c++) {
    let previous = 255
    for (let row = 7; row >= 0; row--) for (let x = 0; x < 32; x++) {
      const value = joined[(row * 32 + x) * 4 + c]
      assert.ok(value <= previous)
      previous = value
    }
  }
})

test('paintStrip matches between aligned fast path and unaligned fallback and clamps extreme values', () => {
  const levels = Float32Array.from([-150, -96, -48, 0, 12, Number.NaN, -Infinity, Infinity])
  const aligned = new Uint8ClampedArray(4 * 2 * 4)
  const backing = new Uint8ClampedArray(4 * 2 * 4 + 1)
  const unaligned = backing.subarray(1)
  paintStrip(aligned, 4, 0, levels, 4, 2)
  paintStrip(unaligned, 4, 0, levels, 4, 2)
  assert.deepEqual(aligned, unaligned)
  // Extreme low and NaN map to the same quietest colour; extreme high maps to the loudest.
  assert.deepEqual(aligned.slice(16, 20), aligned.slice(20, 24))
  assert.deepEqual(aligned.slice(4, 8), aligned.slice(8, 12))
  assert.deepEqual(aligned.slice(12, 16), aligned.slice(28, 32))
})
