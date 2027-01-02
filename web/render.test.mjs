import assert from 'node:assert/strict'
import test from 'node:test'
import { NO_CLIP, QUAD, QUAD_OVERLAY, STRIDE, TRI, TRI, TRI_SHARP } from './blood-ui/abi.js'
import { labels, renderer } from './blood-ui/render.js'

/** Replaces a global for one test. Node 20 has no `navigator`, and no Node has a `location`. */
function set(t, name, value) {
  const own = Object.getOwnPropertyDescriptor(globalThis, name)
  t.after(() => own ? Object.defineProperty(globalThis, name, own) : delete globalThis[name])
  Object.defineProperty(globalThis, name, { configurable: true, value })
}

/** What the renderer asks the browser for at an address. There is no adapter, so it always ends with Canvas 2D. */
async function asksFor(t, search) {
  const asked = []
  set(t, 'navigator', { gpu: { requestAdapter: async () => void asked.push('adapter') } })
  set(t, 'location', { search })
  t.mock.method(console, 'warn', () => {})
  const canvas = { getContext: (kind) => asked.push(kind) }
  const [kind] = await renderer({ cloneNode: () => canvas, replaceWith() {} }, () => {})
  assert.equal(kind, 'Canvas 2D')
  return asked
}

test('the page is drawn with Canvas 2D where the browser has WebGPU too', async (t) => {
  assert.deepEqual(await asksFor(t, ''), ['2d'])
})

test('the address can ask for WebGPU', async (t) => {
  assert.deepEqual(await asksFor(t, '?gpu=1'), ['adapter', '2d'])
})

/** A canvas context that notes its calls. A letter is 5 pixels wide, or as told. */
function ink(letter = 5) {
  const calls = []
  const known = {
    canvas: { style: {} }, calls,
    measureText: (text) => ({
      width: letter * text.length,
      actualBoundingBoxLeft: -1, actualBoundingBoxAscent: 8, actualBoundingBoxRight: letter * text.length, actualBoundingBoxDescent: 2,
      fontBoundingBoxAscent: 10, fontBoundingBoxDescent: 3,
    }),
  }
  return new Proxy(known, { get: (target, name) => target[name] ?? ((...args) => { calls.push([name, ...args]) }), set: () => true })
}
const run = (text, w, more = {}) => ({ text, x: 10, y: 10, w, h: 20, bounds: [0, 0, 500, 500], radii: null, ink: 'black', face: 0, size: 11, align: 0, band: 1, ...more })

test('only a text that does not fit its box or its clip is clipped', () => {
  const clips = (r) => {
    const target = ink()
    labels(target, [r], 500, 500, 1)
    assert.equal(target.calls.filter(([name]) => name === 'fillText').length, 1)
    return target.calls.filter(([name]) => name === 'clip').length
  }
  assert.equal(clips(run('Drums', 60)), 0)
  assert(clips(run('Drums', 20)) > 0, 'wider than its box')
  assert(clips(run('Drums', 60, { bounds: [15, 0, 500, 500] })) > 0, 'reaches out of its clip')
  assert(clips(run('Drums', 60, { h: 6 })) > 0, 'higher than its box')
})

test('of a text with a mark only what stands before it is drawn, where it stands in the whole', () => {
  const target = ink()
  labels(target, [run('Paper \u0002boats', 200, { align: 1 })], 500, 500, 1)
  assert.deepEqual(target.calls.find(([name]) => name === 'rect'), ['rect', 10 + (200 - 55) / 2, 10, 25, 20])
  assert.equal(target.calls.find(([name]) => name === 'fillText')[1], 'Paper boats')
})

test('a text in a hug box as wide as Blood guesses is drawn narrower, so that its last letters stay', () => {
  const target = ink(8)
  const w = 7 * 11 / 13 * 4
  labels(target, [run('Name', w)], 500, 500, 1)
  const scale = target.calls.find(([name]) => name === 'scale')
  assert(scale && scale[1] < 1, 'narrower than the box')
  assert.equal(target.calls.find(([name]) => name === 'fillText')[1], 'Name')
})

test('letters between two marks are bold, and the next ones follow where they end', () => {
  const drawn = (text, w = 200) => {
    const target = ink()
    labels(target, [run(text, w)], 500, 500, 1)
    return target.calls.filter(([name]) => name === 'fillText').map(([, part, x]) => [part, x])
  }
  assert.deepEqual(drawn('Add \u0005rev\u0005erb'), [['Add ', 10], ['rev', 30], ['erb', 45]])
  assert.deepEqual(drawn('\u0005Rev\u0005'), [['Rev', 10]])
  assert.deepEqual(drawn('\u0005Long\u0005er', 15), [['Long', 10]], 'nothing beside its box')
  assert.deepEqual(drawn('\u0005של\u0005ום'), [['שלום', 10]], 'joined letters stay together')
})

test('a system font that is wider than the usual one is drawn narrower, so that its last letters stay', () => {
  const draw = (letter, size) => {
    const target = ink(letter)
    labels(target, [run('Export audio', 72, { size })], 500, 500, 1)
    return target.calls.filter(([name]) => name === 'scale').map(([, x, y]) => [Math.round(x * 100) / 100, y])
  }
  assert.deepEqual(draw(5, 12), [])
  assert.deepEqual(draw(7, 13), [[0.92, 1]])
})

test('an empty canvas is taken off the page and comes back with something to show', async (t) => {
  set(t, 'location', { search: '' })
  const [back, over, baseInk, overlayInk] = [ink(), ink(), ink(), ink()]
  const canvas = (context) => ({ getContext: () => context, cloneNode: () => canvas(context), replaceWith() {} })
  const [, draw] = await renderer(canvas(back), () => {}, canvas(over))
  // Two shapes with a text between them, and perhaps a menu above the page.
  const page = (menu) => {
    const data = new DataView(new ArrayBuffer(3 * STRIDE.quad))
    for (const [i, flags] of [0, 2 << 8, QUAD_OVERLAY].entries()) {
      ;[10 * i, 0, 9, 9].forEach((v, k) => data.setFloat32(i * STRIDE.quad + QUAD.rect + 4 * k, v, true))
      data.setUint32(i * STRIDE.quad + QUAD.flags, flags, true)
    }
    const runs = [run('Drums', 60), ...(menu ? [run('Cut', 60, { overlay: true, band: 0 })] : [])]
    return { quads: new Uint8Array(data.buffer), count: menu ? 3 : 2, clips: new Uint8Array(0), clipCount: 0, strokes: new Uint8Array(0), strokeCount: 0, runs }
  }
  const shown = (menu) => {
    draw(page(menu), 500, 500, 1, { baseInk, overlayInk })
    return [back, baseInk, over, overlayInk].map(({ canvas }) => canvas.style.display !== 'none')
  }
  assert.deepEqual(shown(false), [false, true, false, false])
  over.calls.length = 0
  assert.deepEqual(shown(true), [false, true, true, true])
  assert.equal(over.calls.some(([name]) => name === 'fillRect'), true, 'the menu is painted')
  assert.deepEqual(shown(false), [false, true, false, false])
})

/** A canvas context that records property writes as well as method calls. */
function trackingInk(letter = 5) {
  const calls = []
  const sets = {}
  const target = {
    canvas: { style: {} }, calls, sets,
    createLinearGradient: (...args) => {
      calls.push(['createLinearGradient', ...args])
      return { addColorStop() {} }
    },
    measureText: (text) => ({
      width: letter * text.length,
      actualBoundingBoxLeft: -1, actualBoundingBoxAscent: 8, actualBoundingBoxRight: letter * text.length, actualBoundingBoxDescent: 2,
      fontBoundingBoxAscent: 10, fontBoundingBoxDescent: 3,
    }),
  }
  return new Proxy(target, {
    get: (own, name) => own[name] ?? ((...args) => { calls.push([name, ...args]) }),
    set: (own, name, value) => {
      sets[name] = (sets[name] ?? 0) + 1
      own[name] = value
      return true
    },
  })
}

function encodeHalf(value) {
  const f32 = new Float32Array([value])
  const u32 = new Uint32Array(f32.buffer)[0]
  const sign = (u32 >>> 16) & 0x8000
  const exp = ((u32 >>> 23) & 0xff) - 127 + 15
  const frac = (u32 >>> 13) & 0x03ff
  if (value === 0) return sign
  if (exp <= 0) return sign
  if (exp >= 31) return sign | 0x7c00
  return sign | (exp << 10) | frac
}

function makeQuad({ x = 0, y = 0, w = 20, h = 10, clip = [0, 0, 0, 0], fill = [1, 0, 0, 1], border = 0, borderInk = [1, 0, 0, 1] }) {
  const buf = new ArrayBuffer(STRIDE.quad)
  const d = new DataView(buf)
  ;[x, y, w, h].forEach((v, k) => d.setFloat32(QUAD.rect + 4 * k, v, true))
  ;[0, 1, 2, 3].forEach((k) => d.setFloat32(QUAD.clip + 4 * k, clip[k], true))
  ;[0, 1, 2, 3].forEach((k) => d.setUint16(QUAD.fill + 2 * k, encodeHalf(fill[k]), true))
  ;[0, 1, 2, 3].forEach((k) => d.setUint16(QUAD.secondInk + 2 * k, encodeHalf(borderInk[k]), true))
  d.setUint16(QUAD.border, encodeHalf(border), true)
  return new Uint8Array(buf)
}

test('consecutive text runs reuse font, alignment, baseline and fillStyle', () => {
  const target = trackingInk()
  labels(target, [
    run('One', 60, { y: 10 }),
    run('Two', 60, { y: 30 }),
    run('Three', 60, { y: 50 }),
    run('Four', 60, { y: 70, ink: 'rgba(255,0,0,1)' }),
  ], 500, 500, 1)
  assert.equal(target.calls.filter(([name]) => name === 'fillText').length, 4)
  assert.equal(target.sets.font, 1)
  assert.equal(target.sets.textAlign, 1)
  assert.equal(target.sets.textBaseline, 1)
  assert.equal(target.sets.fillStyle, 2)
})

test('empty, transparent and clipped-out text runs are skipped without changing state', () => {
  const target = trackingInk()
  labels(target, [
    run('', 60),
    run('Hidden', 60, { ink: 'rgba(0,0,0,0)' }),
    run('Clear', 60, { ink: 'transparent' }),
    run('Outside', 60, { x: 200, bounds: [0, 0, 50, 50] }),
    run('Visible', 60, { x: 10, bounds: [0, 0, 50, 50] }),
  ], 500, 500, 1)
  const drawn = target.calls.filter(([name]) => name === 'fillText').map(([, text]) => text)
  assert.deepEqual(drawn, ['Visible'])
  assert.equal(target.sets.font, 1)
  assert.equal(target.sets.fillStyle, 1)
})

test('plain quads skip clipped-out draws and transparent borders and reuse identical fillStyle', async (t) => {
  set(t, 'location', { search: '' })
  const back = trackingInk()
  const canvas = { getContext: () => back, cloneNode: () => canvas, replaceWith() {} }
  const [, draw] = await renderer(canvas, () => {})
  const parts = [
    makeQuad({ x: 200, y: 0, w: 10, h: 10, clip: [0, 0, 50, 50], fill: [1, 0, 0, 1] }),
    makeQuad({ x: 0, y: 0, w: 10, h: 10, fill: [1, 0, 0, 1], border: 1, borderInk: [1, 0, 0, 1] }),
    makeQuad({ x: 12, y: 0, w: 10, h: 10, fill: [1, 0, 0, 1], border: 1, borderInk: [0, 0, 0, 0] }),
  ]
  const quads = new Uint8Array(parts.length * STRIDE.quad)
  parts.forEach((p, i) => quads.set(p, i * STRIDE.quad))
  draw({ quads, count: parts.length, clips: new Uint8Array(0), clipCount: 0, strokes: new Uint8Array(0), strokeCount: 0, runs: [] }, 500, 500, 1)
  assert.equal(back.sets.fillStyle, 1)
  assert.equal(back.calls.filter(([name]) => name === 'fillRect').length, 6)
})

test('Canvas 2D fills two triangles of one colour that share an edge as one shape, so no seam shows', async (t) => {
  set(t, 'location', { search: '' })
  const back = trackingInk()
  const canvas = { getContext: () => back, cloneNode: () => canvas, replaceWith() {} }
  const [, draw] = await renderer(canvas, () => {})
  const tris = new Uint8Array(2 * STRIDE.tri)
  const d = new DataView(tris.buffer)
  ;[[10, 10, 40, 10, 10, 40], [40, 10, 40, 40, 10, 40]].forEach((points, i) => {
    const at = i * STRIDE.tri
    points.forEach((v, k) => d.setFloat32(at + TRI.a + 4 * k, v, true))
    for (const ink of [TRI.inkA, TRI.inkB, TRI.inkC]) [1, 0, 0, 1].forEach((v, k) => d.setUint16(at + ink + 2 * k, encodeHalf(v), true))
    d.setUint32(at + TRI.clip, NO_CLIP, true)
  })
  draw({
    quads: new Uint8Array(0), count: 0, clips: new Uint8Array(0), clipCount: 0,
    strokes: new Uint8Array(0), strokeCount: 0, tris, triCount: 2, runs: [],
  }, 500, 500, 1)
  assert.equal(back.calls.filter(([name]) => name === 'fill').length, 1)
  const path = back.calls.filter(([name]) => name === 'moveTo' || name === 'lineTo')
  assert.deepEqual(path.map(([, x, y]) => `${x} ${y}`).sort(), ['10 10', '10 40', '40 10', '40 40'])
})

test('Canvas 2D fills a triangle from its three corners', async (t) => {
  set(t, 'location', { search: '' })
  const { NO_CLIP, TRI } = await import('./blood-ui/abi.js')
  const back = trackingInk()
  const canvas = { getContext: () => back, cloneNode: () => canvas, replaceWith() {} }
  const [, draw] = await renderer(canvas, () => {})
  const tris = new Uint8Array(STRIDE.tri)
  const d = new DataView(tris.buffer)
  ;[10, 30, 30, 30, 20, 10].forEach((v, k) => d.setFloat32(TRI.a + 4 * k, v, true))
  ;[0, 0, 1, 1].forEach((v, k) => d.setUint16(TRI.inkA + 2 * k, encodeHalf(v), true))
  d.setUint32(TRI.clip, NO_CLIP, true)
  draw({ quads: new Uint8Array(0), count: 0, clips: new Uint8Array(0), clipCount: 0, strokes: new Uint8Array(0), strokeCount: 0, tris, triCount: 1, runs: [] }, 500, 500, 1)
  assert.equal(back.calls.filter(([name]) => name === 'fill').length, 1)
  // Either way around is the same triangle.
  const path = back.calls.filter(([name]) => name === 'moveTo' || name === 'lineTo')
  assert.deepEqual(path.map(([name]) => name), ['moveTo', 'lineTo', 'lineTo'])
  assert.deepEqual(path.map(([, x, y]) => `${x} ${y}`).sort(), ['10 30', '20 10', '30 30'])
})

test('a filled triangle is painted', async (t) => {
  set(t, 'location', { search: '' })
  const { NO_CLIP, TRI } = await import('./blood-ui/abi.js')
  const back = trackingInk()
  const canvas = { getContext: () => back, cloneNode: () => canvas, replaceWith() {} }
  const [, draw] = await renderer(canvas, () => {})
  const tris = new Uint8Array(STRIDE.tri)
  const d = new DataView(tris.buffer)
  d.setFloat32(TRI.a, 10, true); d.setFloat32(TRI.a + 4, 10, true)
  d.setFloat32(TRI.b, 40, true); d.setFloat32(TRI.b + 4, 10, true)
  d.setFloat32(TRI.c, 25, true); d.setFloat32(TRI.c + 4, 40, true)
  d.setUint32(TRI.clip, NO_CLIP, true)
  for (const off of [TRI.inkA, TRI.inkB, TRI.inkC]) {
    ;[0, 0, 1, 1].forEach((v, k) => d.setUint16(off + 2 * k, encodeHalf(v), true))
  }
  draw({ quads: new Uint8Array(0), count: 0, clips: new Uint8Array(0), clipCount: 0, strokes: new Uint8Array(0), strokeCount: 0, tris, triCount: 1, runs: [] }, 500, 500, 1)
  assert.equal(back.calls.filter(([name]) => name === 'fill').length, 1)
})

test('a triangle whose wash fades with height is filled with a gradient', async (t) => {
  set(t, 'location', { search: '' })
  const { NO_CLIP, TRI } = await import('./blood-ui/abi.js')
  const back = trackingInk()
  const canvas = { getContext: () => back, cloneNode: () => canvas, replaceWith() {} }
  const [, draw] = await renderer(canvas, () => {})
  const tris = new Uint8Array(STRIDE.tri)
  const d = new DataView(tris.buffer)
  d.setFloat32(TRI.a, 10, true); d.setFloat32(TRI.a + 4, 10, true)
  d.setFloat32(TRI.b, 40, true); d.setFloat32(TRI.b + 4, 10, true)
  d.setFloat32(TRI.c, 25, true); d.setFloat32(TRI.c + 4, 40, true)
  d.setUint32(TRI.clip, NO_CLIP, true)
  ;[0, 0, 1, 0.26].forEach((v, k) => d.setUint16(TRI.inkA + 2 * k, encodeHalf(v), true))
  ;[0, 0, 1, 0.26].forEach((v, k) => d.setUint16(TRI.inkB + 2 * k, encodeHalf(v), true))
  ;[0, 0, 1, 0.02].forEach((v, k) => d.setUint16(TRI.inkC + 2 * k, encodeHalf(v), true))
  draw({ quads: new Uint8Array(0), count: 0, clips: new Uint8Array(0), clipCount: 0, strokes: new Uint8Array(0), strokeCount: 0, tris, triCount: 1, runs: [] }, 500, 500, 1)
  assert.equal(back.calls.filter(([name]) => name === 'createLinearGradient').length, 1)
  assert.equal(back.calls.filter(([name]) => name === 'fill').length, 1)
})

test('Canvas 2D draws a filled triangle', async (t) => {
  set(t, 'location', { search: '' })
  const { NO_CLIP, TRI } = await import('./blood-ui/abi.js')
  const back = trackingInk()
  const canvas = { getContext: () => back, cloneNode: () => canvas, replaceWith() {} }
  const [, draw] = await renderer(canvas, () => {})
  const tris = new Uint8Array(STRIDE.tri)
  const d = new DataView(tris.buffer)
  d.setFloat32(TRI.a, 10, true)
  d.setFloat32(TRI.a + 4, 10, true)
  d.setFloat32(TRI.b, 40, true)
  d.setFloat32(TRI.b + 4, 10, true)
  d.setFloat32(TRI.c, 25, true)
  d.setFloat32(TRI.c + 4, 40, true)
  ;[1, 0, 0, 1].forEach((v, k) => d.setUint16(TRI.inkA + 2 * k, encodeHalf(v), true))
  d.setUint32(TRI.clip, NO_CLIP, true)
  draw({ quads: new Uint8Array(0), count: 0, clips: new Uint8Array(0), clipCount: 0, strokes: new Uint8Array(0), strokeCount: 0, tris, triCount: 1, runs: [] }, 500, 500, 1)
  assert.equal(back.calls.filter(([name]) => name === 'fill').length, 1)
  assert.deepEqual(back.calls.find(([name]) => name === 'moveTo'), ['moveTo', 10, 10])
})

test('consecutive plain line strokes reuse strokeStyle, lineWidth and lineCap', async (t) => {
  set(t, 'location', { search: '' })
  const { NO_CLIP, STROKE, STROKE_KIND } = await import('./blood-ui/abi.js')
  const back = trackingInk()
  const canvas = { getContext: () => back, cloneNode: () => canvas, replaceWith() {} }
  const [, draw] = await renderer(canvas, () => {})
  const strokes = new Uint8Array(3 * STRIDE.stroke)
  const d = new DataView(strokes.buffer)
  for (let i = 0; i < 3; i++) {
    const p = i * STRIDE.stroke
    d.setUint32(p + STROKE.meta, NO_CLIP, true)
    d.setUint32(p + STROKE.meta + 12, STROKE_KIND.line, true)
    d.setFloat32(p + STROKE.ctrl, 10, true)
    d.setFloat32(p + STROKE.ctrl + 4, 10 + i * 10, true)
    d.setFloat32(p + STROKE.endW, 50, true)
    d.setFloat32(p + STROKE.endW + 4, 10 + i * 10, true)
    d.setFloat32(p + STROKE.endW + 8, 1, true)
    d.setUint16(p + STROKE.arc + 2, encodeHalf(1), true)
    ;[1, 0, 0, 1].forEach((v, k) => d.setUint16(p + STROKE.ink + 2 * k, encodeHalf(v), true))
  }
  draw({ quads: new Uint8Array(0), count: 0, clips: new Uint8Array(0), clipCount: 0, strokes, strokeCount: 3, runs: [] }, 500, 500, 1)
  assert.equal(back.calls.filter(([name]) => name === 'stroke').length, 3)
  assert.equal(back.sets.strokeStyle, 1)
  assert.equal(back.sets.lineWidth, 1)
  assert.equal(back.sets.lineCap, 1)
})

test('dots reuse fillStyle, and only one that reaches past its clip is clipped', async (t) => {
  set(t, 'location', { search: '' })
  const { CLIP, STROKE, STROKE_KIND } = await import('./blood-ui/abi.js')
  const back = trackingInk()
  const canvas = { getContext: () => back, cloneNode: () => canvas, replaceWith() {} }
  const [, draw] = await renderer(canvas, () => {})
  const clips = new Uint8Array(STRIDE.clip)
  const c = new DataView(clips.buffer)
  c.setFloat32(CLIP.rect + 8, 100, true)
  c.setFloat32(CLIP.rect + 12, 100, true)
  const strokes = new Uint8Array(4 * STRIDE.stroke)
  const d = new DataView(strokes.buffer)
  // The last one lies over the right edge.
  ;[20, 40, 60, 99].forEach((x, i) => {
    const p = i * STRIDE.stroke
    d.setUint32(p + STROKE.meta + 12, STROKE_KIND.line, true)
    for (const at of [STROKE.ctrl, STROKE.ctrl + 8, STROKE.endW]) { d.setFloat32(p + at, x, true); d.setFloat32(p + at + 4, 20, true) }
    d.setFloat32(p + STROKE.endW + 8, 3, true)
    d.setUint16(p + STROKE.arc + 2, encodeHalf(1), true)
    ;[1, 0, 0, 1].forEach((v, k) => d.setUint16(p + STROKE.ink + 2 * k, encodeHalf(v), true))
  })
  const count = (name) => back.calls.filter(([call]) => call === name).length
  const before = count('clip')
  draw({ quads: new Uint8Array(0), count: 0, clips, clipCount: 1, strokes, strokeCount: 4, runs: [] }, 500, 500, 1)
  assert.equal(count('arc'), 4)
  assert.equal(count('clip') - before, 1)
  assert.equal(back.sets.fillStyle, 2)
})

test('font cache distinguishes closely spaced sizes in both orders', () => {
  const fonts = (sizes) => {
    const seen = []
    const target = {
      canvas: { style: {} },
      measureText: (text) => ({
        width: 5 * text.length,
        actualBoundingBoxLeft: -1, actualBoundingBoxAscent: 8, actualBoundingBoxRight: 5 * text.length, actualBoundingBoxDescent: 2,
        fontBoundingBoxAscent: 10, fontBoundingBoxDescent: 3,
      }),
    }
    const ctx = new Proxy(target, {
      get: (own, name) => own[name] ?? (() => {}),
      set: (own, name, value) => {
        if (name === 'font') seen.push(value)
        own[name] = value
        return true
      },
    })
    for (const size of sizes) labels(ctx, [run('A', 60, { size })], 500, 500, 1)
    return seen
  }
  const small = 12
  const slightlyLarger = 12 * 1.0005
  assert.deepEqual(fonts([small, slightlyLarger]), [
    '400 12px system-ui,sans-serif',
    `400 ${slightlyLarger}px system-ui,sans-serif`,
  ])
  assert.deepEqual(fonts([slightlyLarger, small]), [
    `400 ${slightlyLarger}px system-ui,sans-serif`,
    '400 12px system-ui,sans-serif',
  ])
})

test('a triangle of a canvas is filled on Canvas 2D', async (t) => {
  set(t, 'location', { search: '' })
  const [back, over, baseInk, overlayInk] = [ink(), ink(), ink(), ink()]
  const canvas = (context) => ({ getContext: () => context, cloneNode: () => canvas(context), replaceWith() {} })
  const [, draw] = await renderer(canvas(back), () => {}, canvas(over))
  const data = new DataView(new ArrayBuffer(STRIDE.tri))
  ;[10, 10, 30, 10, 20, 28].forEach((v, k) => data.setFloat32(TRI.a + 4 * k, v, true))
  for (const off of [TRI.inkA, TRI.inkB, TRI.inkC]) {
    data.setUint16(off, 0x3c00, true)
    data.setUint16(off + 2, 0x3c00, true)
    data.setUint16(off + 4, 0x3c00, true)
    data.setUint16(off + 6, 0x3c00, true)
  }
  data.setUint32(TRI.clip, NO_CLIP, true)
  draw({
    quads: new Uint8Array(0), count: 0, clips: new Uint8Array(0), clipCount: 0,
    strokes: new Uint8Array(0), strokeCount: 0, tris: new Uint8Array(data.buffer), triCount: 1, runs: [],
  }, 500, 500, 1, { baseInk, overlayInk })
  assert.equal([back, baseInk].some((ink) => ink.calls.some(([name]) => name === 'fill')), true, 'the triangle is painted')
})

test('a triangle of a canvas is filled on Canvas 2D', async (t) => {
  set(t, 'location', { search: '' })
  const [back, over, baseInk, overlayInk] = [ink(), ink(), ink(), ink()]
  const canvas = (context) => ({ getContext: () => context, cloneNode: () => canvas(context), replaceWith() {} })
  const [, draw] = await renderer(canvas(back), () => {}, canvas(over))
  const data = new DataView(new ArrayBuffer(STRIDE.tri))
  ;[10, 10, 30, 10, 20, 28].forEach((v, k) => data.setFloat32(TRI.a + 4 * k, v, true))
  for (const off of [TRI.inkA, TRI.inkB, TRI.inkC]) {
    data.setUint16(off, 0x3c00, true)
    data.setUint16(off + 2, 0x3c00, true)
    data.setUint16(off + 4, 0x3c00, true)
    data.setUint16(off + 6, 0x3c00, true)
  }
  data.setUint32(TRI.meta, NO_CLIP, true)
  draw({
    quads: new Uint8Array(0), count: 0, clips: new Uint8Array(0), clipCount: 0,
    strokes: new Uint8Array(0), strokeCount: 0, tris: new Uint8Array(data.buffer), triCount: 1, runs: [],
  }, 500, 500, 1, { baseInk, overlayInk })
  assert.equal([back, baseInk].some((ink) => ink.calls.some(([name]) => name === 'fill')), true, 'the triangle is painted')
})

test('a triangle of a canvas is filled on Canvas 2D', async (t) => {
  set(t, 'location', { search: '' })
  const [back, over, baseInk, overlayInk] = [ink(), ink(), ink(), ink()]
  const canvas = (context) => ({ getContext: () => context, cloneNode: () => canvas(context), replaceWith() {} })
  const [, draw] = await renderer(canvas(back), () => {}, canvas(over))
  const data = new DataView(new ArrayBuffer(STRIDE.tri))
  ;[10, 10, 30, 10, 20, 28].forEach((v, k) => data.setFloat32(TRI.a + 4 * k, v, true))
  for (const off of [TRI.inkA, TRI.inkB, TRI.inkC]) {
    data.setUint16(off, 0x3c00, true)
    data.setUint16(off + 2, 0x3c00, true)
    data.setUint16(off + 4, 0x3c00, true)
    data.setUint16(off + 6, 0x3c00, true)
  }
  data.setUint32(TRI.meta, NO_CLIP, true)
  draw({
    quads: new Uint8Array(0), count: 0, clips: new Uint8Array(0), clipCount: 0,
    strokes: new Uint8Array(0), strokeCount: 0, tris: new Uint8Array(data.buffer), triCount: 1, runs: [],
  }, 500, 500, 1, { baseInk, overlayInk })
  assert.equal([back, baseInk].some((ink) => ink.calls.some(([name]) => name === 'fill')), true, 'the triangle is painted')
})

test('a triangle of a canvas is filled on Canvas 2D', async (t) => {
  set(t, 'location', { search: '' })
  const [back, over, baseInk, overlayInk] = [ink(), ink(), ink(), ink()]
  const canvas = (context) => ({ getContext: () => context, cloneNode: () => canvas(context), replaceWith() {} })
  const [, draw] = await renderer(canvas(back), () => {}, canvas(over))
  const data = new DataView(new ArrayBuffer(STRIDE.tri))
  ;[10, 10, 30, 10, 20, 28].forEach((v, k) => data.setFloat32(TRI.a + 4 * k, v, true))
  for (const off of [TRI.inkA, TRI.inkB, TRI.inkC]) {
    data.setUint16(off, 0x3c00, true)
    data.setUint16(off + 2, 0x3c00, true)
    data.setUint16(off + 4, 0x3c00, true)
    data.setUint16(off + 6, 0x3c00, true)
  }
  data.setUint32(TRI.meta, NO_CLIP, true)
  draw({
    quads: new Uint8Array(0), count: 0, clips: new Uint8Array(0), clipCount: 0,
    strokes: new Uint8Array(0), strokeCount: 0, tris: new Uint8Array(data.buffer), triCount: 1, runs: [],
  }, 500, 500, 1, { baseInk, overlayInk })
  assert.equal([back, baseInk].some((ink) => ink.calls.some(([name]) => name === 'fill')), true, 'the triangle is painted')
})

test('a pale mesh has no lines at its inner edges, and its fade runs on from one triangle to the next', async (t) => {
  set(t, 'location', { search: '' })
  const fades = []
  const fade = (...at) => { fades.push(at.map(Math.round)); return { addColorStop() {} } }
  const pen = () => new Proxy(ink(), { get: (target, name) => name === 'createLinearGradient' ? fade : target[name] })
  const [back, over, baseInk, overlayInk] = [pen(), pen(), pen(), pen()]
  const canvas = (context) => ({ getContext: () => context, cloneNode: () => canvas(context), replaceWith() {} })
  const [, draw] = await renderer(canvas(back), () => {}, canvas(over))
  const data = new DataView(new ArrayBuffer(2 * STRIDE.tri))
  // A square in two triangles, half opaque at the top and clear at the bottom.
  const [top, clear] = [0x3800, 0]
  ;[[10, 10, 30, 10, 30, 40, [top, top, clear]], [10, 10, 30, 40, 10, 40, [top, clear, clear]]].forEach((tri, i) => {
    const at = i * STRIDE.tri
    tri.slice(0, 6).forEach((v, k) => data.setFloat32(at + TRI.a + 4 * k, v, true))
    ;[TRI.inkA, TRI.inkB, TRI.inkC].forEach((off, k) => data.setUint16(at + off + 6, tri[6][k], true))
    data.setUint32(at + TRI.meta, NO_CLIP, true)
    data.setUint32(at + TRI.meta + 4, TRI_SHARP, true)
  })
  draw({
    quads: new Uint8Array(0), count: 0, clips: new Uint8Array(0), clipCount: 0,
    strokes: new Uint8Array(0), strokeCount: 0, tris: new Uint8Array(data.buffer), triCount: 2, runs: [],
  }, 500, 500, 1, { baseInk, overlayInk })
  const calls = [back, baseInk].flatMap((ink) => ink.calls.map(([name]) => name))
  assert.equal(calls.filter((name) => name === 'fill').length, 2)
  assert.equal(calls.includes('stroke'), false)
  assert.deepEqual(fades.map(([, from, , to]) => [from, to]), [[40, 10], [40, 10]])
  assert.ok(fades.every(([left, , right]) => left === right), 'straight up')
})
