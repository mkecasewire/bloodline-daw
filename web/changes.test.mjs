import assert from 'node:assert/strict'
import test from 'node:test'
import { QUAD, STRIDE } from './blood-ui/abi.js'
import { createChanges } from './blood-ui/changes.js'

/** A frame of rectangles `[x, y, w, h, ink, shadow]` and texts `[x, y, w, h, text]`. */
function frame(quads, texts = [], strokes = 0) {
  const data = new DataView(new ArrayBuffer(quads.length * STRIDE.quad))
  quads.forEach(([x, y, w, h, ink = 1, shadow = 0], i) => {
    const at = i * STRIDE.quad
    ;[x, y, w, h].forEach((v, k) => data.setFloat32(at + QUAD.rect + 4 * k, v, true))
    data.setUint32(at + QUAD.fill, ink, true)
    data.setUint16(at + QUAD.shadow, shadow, true)
  })
  const bounds = new Float32Array(4)
  return {
    quads: new Uint8Array(data.buffer), count: quads.length, clips: new Uint8Array(0), strokes: new Uint8Array(64).fill(strokes),
    runs: texts.map(([x, y, w, h, text]) => ({ x, y, w, h, text, bounds, radii: null, ink: 'black' })),
  }
}
const wave = Array.from({ length: 2000 }, (_, i) => [i / 2, 100, 1, 50])
const after = (first, second, key = 'a') => {
  const changes = createChanges()
  assert.equal(changes.next(first, 'a', 1000, 500, 1), null, 'The first frame is painted whole')
  return changes.next(second, key, 1000, 500, 1)
}

test('a moved playhead is painted where it was and where it is', () => {
  const rects = after(frame([...wave, [200, 0, 1, 500]]), frame([...wave, [203.5, 0, 1, 500]]))
  assert.deepEqual(rects, [[200, 0, 201, 500], [203, 0, 205, 500]])
})

test('an unchanged frame paints nothing', () => {
  assert.deepEqual(after(frame(wave), frame(wave)), [])
})

test('what comes or goes in the middle leaves the rest alone', () => {
  const more = [...wave.slice(0, 900), [10, 300, 5, 5], [20, 300, 5, 5], ...wave.slice(900)]
  assert.deepEqual(after(frame(wave), frame(more)), [[10, 300, 15, 305], [20, 300, 25, 305]])
  assert.deepEqual(after(frame(more), frame(wave)), [[10, 300, 15, 305], [20, 300, 25, 305]])
})

test('changed text is painted in its box', () => {
  const texts = [[0, 0, 50, 10, 'Drums'], [100, 0, 50, 10, '1.1.1']]
  assert.deepEqual(after(frame(wave, texts), frame(wave, [texts[0], [100, 0, 50, 10, '1.1.2']])), [[100, 0, 150, 10]])
})

test('rectangles are few and never overlap', () => {
  const meters = (h) => frame(Array.from({ length: 40 }, (_, i) => [900, i * 12, 5, h]))
  const rects = after(meters(4), meters(9))
  assert(rects.length <= 6)
  for (const [i, a] of rects.entries()) {
    for (const b of rects.slice(i + 1)) assert(a[0] >= b[2] || b[0] >= a[2] || a[1] >= b[3] || b[1] >= a[3])
  }
  for (let i = 0; i < 40; i++) assert(rects.some((r) => r[0] <= 900 && r[1] <= i * 12 && r[2] >= 905 && r[3] >= i * 12 + 9))
})

test('everything is painted when the rest of the page may differ', () => {
  const moved = wave.map(([x, y, w, h]) => [x + 3, y + 1, w, h])
  assert.equal(after(frame(wave), frame(moved)), null, 'scrolling')
  assert.equal(after(frame(wave), frame(wave), 'b'), null, 'another size')
  assert.equal(after(frame(wave), frame(wave, [], 1)), null, 'other lines')
  assert.equal(after(frame([[0, 0, 9, 9, 1, 0x4000]]), frame([[1, 0, 9, 9, 1, 0x4000]])), null, 'a shadow')
  assert.equal(after(frame([[0, 0, 9, 9]]), frame([[NaN, 0, 9, 9]])), null, 'not a number')
  const changes = createChanges()
  changes.next(frame(wave), 'a', 1000, 500, 1)
  changes.forget()
  assert.equal(changes.next(frame(wave), 'a', 1000, 500, 1), null, 'a canvas that was lost')
})

test('a part holds only what reaches into it', () => {
  const changes = createChanges()
  const whole = frame([[0, 0, 9, 9], [50, 0, 9, 9], [500, 0, 9, 9, 1, 0x4000]], [[0, 0, 9, 9, 'a'], [50, 0, 9, 9, 'b']])
  changes.next(whole, 'a', 1000, 500, 2)
  const part = changes.inside(whole, [100, 0, 110, 10], 2)
  assert.equal(part.count, 2)
  assert.deepEqual([...part.quads], [...whole.quads.slice(STRIDE.quad)])
  assert.deepEqual(part.runs.map((r) => r.text), ['b'])
})
