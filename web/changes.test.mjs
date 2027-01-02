import assert from 'node:assert/strict'
import test from 'node:test'
import { QUAD, QUAD_OVERLAY, STRIDE, STROKE, STROKE_KIND, TRI, NO_CLIP } from './blood-ui/abi.js'
import { createChanges } from './blood-ui/changes.js'

/** A frame of rectangles `[x, y, w, h, ink, shadow]`, texts `[x, y, w, h, text]`, strokes `[kind, numbers from the first point to half the width]` and triangles `[ax, ay, bx, by, cx, cy]`. */
function frame(quads, texts = [], strokes = [], tris = []) {
  const data = new DataView(new ArrayBuffer(quads.length * STRIDE.quad))
  quads.forEach(([x, y, w, h, ink = 1, shadow = 0], i) => {
    const at = i * STRIDE.quad
    ;[x, y, w, h].forEach((v, k) => data.setFloat32(at + QUAD.rect + 4 * k, v, true))
    data.setUint32(at + QUAD.fill, ink, true)
    data.setUint16(at + QUAD.shadow, shadow, true)
  })
  const lines = new DataView(new ArrayBuffer(strokes.length * STRIDE.stroke))
  strokes.forEach(([kind, ...numbers], i) => {
    numbers.forEach((v, k) => lines.setFloat32(i * STRIDE.stroke + STROKE.ctrl + 4 * k, v, true))
    lines.setUint32(i * STRIDE.stroke + STROKE.meta + 12, kind, true)
  })
  const faces = new DataView(new ArrayBuffer(tris.length * STRIDE.tri))
  tris.forEach(([ax, ay, bx, by, cx, cy], i) => {
    const at = i * STRIDE.tri
    ;[ax, ay, bx, by, cx, cy].forEach((v, k) => faces.setFloat32(at + TRI.a + 4 * k, v, true))
  })
  const bounds = new Float32Array(4)
  return {
    quads: new Uint8Array(data.buffer), count: quads.length, clips: new Uint8Array(0), strokes: new Uint8Array(lines.buffer), strokeCount: strokes.length,
    tris: new Uint8Array(faces.buffer), triCount: tris.length,
    runs: texts.map(([x, y, w, h, text]) => ({ x, y, w, h, text, bounds, radii: null, ink: 'black' })),
  }
}
const wave = Array.from({ length: 2000 }, (_, i) => [i / 2, 100, 1, 50])
const after = (first, second, key = 'a') => {
  const changes = createChanges()
  assert.deepEqual(changes.next(first, ['a', 'a'], 1000, 500, 1), [null, null], 'The first frame is painted whole')
  const [rects, above] = changes.next(second, [key, 'a'], 1000, 500, 1)
  assert.deepEqual(above, [], 'Nothing floats above the page')
  return rects
}

test('a moved playhead is painted where it was and where it is', () => {
  const rects = after(frame([...wave, [200, 0, 1, 500]]), frame([...wave, [203.5, 0, 1, 500]]))
  assert.deepEqual(rects, [[200, 0, 201, 500], [203, 0, 205, 500]])
})

test('an unchanged frame paints nothing', () => {
  assert.deepEqual(after(frame(wave), frame(wave)), [])
})

test('a moved triangle is painted where it was and where it is (one box)', () => {
  const tri = (x) => {
    const data = new DataView(new ArrayBuffer(STRIDE.tri))
    ;[x, 10, x + 20, 10, x, 30].forEach((v, k) => data.setFloat32(4 * k, v, true))
    return new Uint8Array(data.buffer)
  }
  const page = (x) => ({ ...frame(wave), tris: tri(x), triCount: 1 })
  const rects = after(page(40), page(50))
  assert.deepEqual(rects, [[39, 9, 71, 31]])
})

test('a moved triangle is painted where it was and where it is (any boxes)', () => {
  const tri = (x) => {
    const data = new DataView(new ArrayBuffer(STRIDE.tri))
    data.setFloat32(TRI.a, x, true); data.setFloat32(TRI.a + 4, 10, true)
    data.setFloat32(TRI.b, x + 20, true); data.setFloat32(TRI.b + 4, 10, true)
    data.setFloat32(TRI.c, x + 10, true); data.setFloat32(TRI.c + 4, 30, true)
    data.setUint32(TRI.clip, NO_CLIP, true)
    return { ...frame(wave), tris: new Uint8Array(data.buffer), triCount: 1 }
  }
  const rects = after(tri(40), tri(50))
  assert(rects.some((r) => r[0] <= 40 && r[2] >= 60), JSON.stringify(rects))
  assert(rects.some((r) => r[0] <= 50 && r[2] >= 70), JSON.stringify(rects))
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

test('many changes are painted in few rectangles', () => {
  const meters = (h) => frame(Array.from({ length: 40 }, (_, i) => [900, i * 12, 5, h]))
  const rects = after(meters(4), meters(9))
  assert(rects.length <= 6)
  for (let i = 0; i < 40; i++) assert(rects.some((r) => r[0] <= 900 && r[1] <= i * 12 && r[2] >= 905 && r[3] >= i * 12 + 9))
})

test('a playhead stays apart from many meters', () => {
  const playing = (x, h) => frame([...Array.from({ length: 40 }, (_, i) => [900, i * 12, 5, h]), [x, 0, 1, 500]])
  const rects = after(playing(200, 4), playing(202, 9))
  assert(rects.every((r) => r[2] <= 203 || r[0] === 900), JSON.stringify(rects))
})

test('a playhead stays thin where it crosses a clip that changed', () => {
  const rects = after(frame([[0, 200, 900, 50], [300, 0, 1, 500]]), frame([[0, 200, 901, 50], [302, 0, 1, 500]]))
  assert.deepEqual(rects, [[300, 0, 301, 500], [0, 200, 901, 250], [302, 0, 303, 500]])
})

test('places close together are one rectangle if asked, and far ones are not', () => {
  const changes = createChanges(undefined, 2000)
  changes.next(frame([[300, 0, 1, 100], [700, 0, 5, 5]]), ['a', 'a'], 1000, 500, 1)
  const [rects] = changes.next(frame([[310, 0, 1, 100], [700, 0, 5, 6]]), ['a', 'a'], 1000, 500, 1)
  assert.deepEqual(rects, [[300, 0, 311, 100], [700, 0, 705, 6]])
})

test('a long waveform that moved is painted in its own place', () => {
  const page = (x) => frame([...wave, ...Array.from({ length: 700 }, (_, i) => [x + i / 2, 200, 0.5, 20 + i % 30]), ...wave])
  const rects = after(page(100), page(110))
  assert(rects.every((r) => r[0] >= 100 && r[1] === 200 && r[2] <= 460 && r[3] <= 250), JSON.stringify(rects))
  assert.equal(rects.reduce((sum, r) => sum + r[2] - r[0], 0), 360)
})

test('a changed triangle is painted in the box around it', () => {
  const page = (x) => {
    const whole = frame(wave)
    const data = new DataView(new ArrayBuffer(STRIDE.tri))
    ;[x, 20, x + 10, 20, x + 5, 30].forEach((v, k) => data.setFloat32(TRI.a + 4 * k, v, true))
    whole.tris = new Uint8Array(data.buffer)
    whole.triCount = 1
    return whole
  }
  assert.deepEqual(after(page(10), page(14)), [[9, 19, 25, 31]])
})

test('a moved triangle is painted where it was and where it is (two boxes)', () => {
  const rects = after(frame(wave, [], [], [[10, 20, 18, 20, 14, 28]]), frame(wave, [], [], [[30, 20, 38, 20, 34, 28]]))
  assert.deepEqual(rects, [[9, 19, 19, 29], [29, 19, 39, 29]])
})

test('a moved triangle is painted where it was and where it is', () => {
  const dotted = (x) => {
    const whole = frame(wave)
    const data = new DataView(new ArrayBuffer(STRIDE.tri))
    data.setFloat32(0, x, true)
    data.setFloat32(4, 40, true)
    data.setFloat32(8, x + 6, true)
    data.setFloat32(12, 46, true)
    data.setFloat32(16, x - 4, true)
    data.setFloat32(20, 46, true)
    return { ...whole, tris: new Uint8Array(data.buffer), triCount: 1 }
  }
  const rects = after(dotted(20), dotted(28))
  assert(rects.length > 0 && rects.every(([left, top, right, bottom]) => left >= 16 && top >= 40 && right <= 34 && bottom <= 46), JSON.stringify(rects))
  assert(rects.some(([left, top, right, bottom]) => left <= 16 && top <= 40 && right >= 26 && bottom >= 46))
  assert(rects.some(([left, top, right, bottom]) => left <= 24 && top <= 40 && right >= 34 && bottom >= 46))
})

test('a changed line, curve or arc is painted in the box around it', () => {
  const { line, bezier, arc } = STROKE_KIND
  const still = [line, 500, 400, 0, 0, 510, 410, 1]
  const drawn = (...stroke) => after(frame(wave, [], [still]), frame(wave, [], [still, stroke]))
  assert.deepEqual(drawn(line, 10, 20, 0, 0, 30, 25, 1), [[8, 18, 32, 27]], 'the middle point of a line means nothing')
  assert.deepEqual(drawn(bezier, 10, 20, 20, 60, 30, 25, 1), [[8, 18, 32, 62]])
  assert.deepEqual(drawn(arc, 50, 50, 0, 3, 10, 0, 2), [[37, 37, 63, 63]])
})

test('everything is painted when the rest of the page may differ', () => {
  const page = (by) => frame(Array.from({ length: 2000 }, (_, i) => [i / 2 + by, 10 + by, 1, 480, i]))
  assert.equal(after(page(0), page(3)), null, 'everything scrolls')
  assert.equal(after(frame(wave), frame(wave), 'b'), null, 'another size')
  assert.equal(after(frame(wave, [], [[STROKE_KIND.line, 0, 0, 0, 0, NaN, 9, 1]]), frame(wave)), null, 'a line that is nowhere')
  assert.equal(after(frame([[0, 0, 9, 9, 1, 0x4000]]), frame([[1, 0, 9, 9, 1, 0x4000]])), null, 'a shadow')
  assert.equal(after(frame([[0, 0, 9, 9]]), frame([[NaN, 0, 9, 9]])), null, 'not a number')
  const changes = createChanges()
  changes.next(frame(wave), ['a', 'a'], 1000, 500, 1)
  changes.forget()
  assert.deepEqual(changes.next(frame(wave), ['a', 'a'], 1000, 500, 1), [null, null], 'a canvas that was lost')
})

test('what stands beside a view that scrolls is not painted', () => {
  const still = Array.from({ length: 400 }, (_, i) => [i % 200, 5 * Math.floor(i / 200), 1, 4])
  const heads = Array.from({ length: 90 }, (_, i) => [900, 100 + 4 * i, 90, 3])
  const page = (by) => frame([[0, 0, 1000, 500], ...still, ...Array.from({ length: 1600 }, (_, i) => [200 + (i * 7 + by) % 650, 101 + i % 350, 6, 3]), ...heads],
    [[20, 200, 60, 12, 'File'], [300 + by, 200, 60, 12, 'Clip']])
  const changes = createChanges(() => 0)
  const next = (by) => changes.next(page(by), ['a', 'a'], 1000, 500, 1)[0]
  next(0)
  assert.equal(next(5), null, 'one big change is painted whole')
  const rects = next(10)
  assert(rects.length > 0 && rects.every(([left, top, right, bottom]) => left >= 192 && top >= 96 && right <= 896 && bottom <= 480), JSON.stringify(rects))
})

test('a change right after a frame that was painted whole again is seen', () => {
  const changes = createChanges()
  const box = (x) => frame([[x, 0, 9, 9]])
  for (const x of [0, 20]) changes.next(box(x), ['a', 'a'], 1000, 500, 1)
  // A picture has arrived.
  changes.forget()
  changes.next(box(20), ['a', 'a'], 1000, 500, 1)
  assert.deepEqual(changes.next(box(40), ['a', 'a'], 1000, 500, 1)[0], [[20, 0, 29, 9], [40, 0, 49, 9]])
})

test('a part holds only what reaches into it', () => {
  const changes = createChanges()
  const whole = frame([[0, 0, 9, 9], [50, 0, 9, 9], [500, 0, 9, 9, 1, 0x4000]], [[0, 0, 9, 9, 'a'], [50, 0, 9, 9, 'b']],
    [[STROKE_KIND.line, 0, 0, 0, 0, 9, 9, 1], [STROKE_KIND.line, 45, 5, 0, 0, 60, 5, 1]])
  changes.next(whole, ['a', 'a'], 1000, 500, 2)
  const part = changes.inside(whole, 0, [100, 0, 110, 10], 2)
  assert.equal(part.count, 2)
  assert.deepEqual([...part.quads], [...whole.quads.slice(STRIDE.quad)])
  assert.deepEqual(part.runs.map((r) => r.text), ['b'])
  assert.equal(part.strokeCount, 1)
  assert.deepEqual([...part.strokes], [...whole.strokes.slice(STRIDE.stroke)])
})

test('the page and what floats above it are compared apart', () => {
  const page = (x, menu) => {
    const whole = frame([[x, 0, 9, 9], [100, 0, menu, 9]], [[x, 0, 9, 9, 'page'], [100, 0, menu, 9, 'menu']])
    new DataView(whole.quads.buffer).setUint32(STRIDE.quad + QUAD.flags, QUAD_OVERLAY, true)
    whole.runs[1].overlay = true
    return whole
  }
  const changes = createChanges()
  const next = (x, menu, keys = ['a', 'a']) => changes.next(page(x, menu), keys, 1000, 500, 1)
  next(0, 9)
  assert.deepEqual(next(20, 9), [[[0, 0, 9, 9], [20, 0, 29, 9]], []])
  assert.deepEqual(next(20, 12), [[], [[100, 0, 112, 9]]])
  assert.deepEqual(next(20, 12, ['a', 'b']), [[], null], 'a menu that opens leaves the page alone')
  const whole = page(20, 12)
  assert.deepEqual(changes.inside(whole, 1, [0, 0, 500, 9], 1).runs.map((r) => r.text), ['menu'])
  assert.equal(changes.inside(whole, 0, [0, 0, 500, 9], 1).count, 1)
})

test('a changed triangle is painted in the box around it, also far away', () => {
  const face = (x, y) => {
    const data = new DataView(new ArrayBuffer(STRIDE.tri))
    ;[x, y, x + 20, y, x + 10, y + 16].forEach((v, k) => data.setFloat32(4 * k, v, true))
    return new Uint8Array(data.buffer)
  }
  const page = (x, y) => {
    const f = frame(wave)
    f.tris = face(x, y)
    f.triCount = 1
    return f
  }
  assert.deepEqual(after(page(10, 20), page(40, 20)), [[9, 19, 31, 37], [39, 19, 61, 37]])
  const changes = createChanges()
  changes.next(page(10, 20), ['a', 'a'], 1000, 500, 1)
  changes.next(page(40, 20), ['a', 'a'], 1000, 500, 1)
  assert.equal(changes.inside(page(40, 20), 0, [9, 19, 31, 37], 1).triCount, 0)
  assert.equal(changes.inside(page(40, 20), 0, [39, 19, 61, 37], 1).triCount, 1)
})

test('a shape that moves after a picture has loaded is painted where it was and where it is', () => {
  const changes = createChanges()
  const at = (y) => changes.next(frame([[10, y, 5, 5]]), ['a', 'a'], 1000, 500, 1)
  at(0)
  at(0)
  changes.forget()
  assert.deepEqual(at(0), [null, null])
  assert.deepEqual(at(100), [[[10, 0, 15, 5], [10, 100, 15, 105]], []])
})
