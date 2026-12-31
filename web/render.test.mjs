import assert from 'node:assert/strict'
import test from 'node:test'
import { QUAD, QUAD_OVERLAY, STRIDE } from './blood-ui/abi.js'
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
  assert(over.calls.some(([name]) => name === 'fillRect'), 'the menu is painted')
  assert.deepEqual(shown(false), [false, true, false, false])
})
