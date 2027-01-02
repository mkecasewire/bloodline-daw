import assert from 'node:assert/strict'
import test from 'node:test'
import { NO_CLIP, QUAD_OVERLAY, STRIDE } from './blood-ui/abi.js'
import { createChanges } from './blood-ui/changes.js'
import { TRI, createTrianglePainter, outline, slopeOf, sortTriangles } from './blood-ui/triangles.js'

// Numbers of half size for the opacities used here.
const HALF = { 0: 0, 0.25: 0x3400, 0.5: 0x3800, 1: 0x3c00 }
/** Triangles `[ax, ay, bx, by, cx, cy, [alpha, alpha, alpha], flags]`, all black. */
function triangles(list) {
  const data = new DataView(new ArrayBuffer(list.length * STRIDE.tri))
  list.forEach(([ax, ay, bx, by, cx, cy, alphas, flags = 0], i) => {
    const off = i * STRIDE.tri
    ;[ax, ay, bx, by, cx, cy].forEach((v, k) => data.setFloat32(off + 4 * k, v, true))
    alphas.forEach((a, k) => data.setUint16(off + TRI.inks + 8 * k + 6, HALF[a], true))
    data.setUint32(off + TRI.meta, NO_CLIP, true)
    data.setUint32(off + TRI.meta + 4, flags, true)
  })
  return data
}
const rgba = (data, off) => {
  const alpha = Number(Object.keys(HALF).find((a) => HALF[a] === data.getUint16(off + 6, true)))
  return alpha ? [0, 0, 0, alpha] : null
}
/** Paints them all and returns the fills: how many triangles each path has, which way they turn, and the stops. */
function painted(data) {
  const fills = []
  let paths = []
  const ctx = {
    save() {}, restore() {}, beginPath() { paths = [] }, moveTo(x, y) { paths.push([[x, y]]) }, lineTo(x, y) { paths.at(-1).push([x, y]) }, closePath() {},
    createLinearGradient: (...line) => ({ line, stops: [], addColorStop(at, css) { this.stops.push(css) } }),
    fill() { fills.push({ paths, style: ctx.fillStyle }) },
  }
  const places = Array.from({ length: data.byteLength / STRIDE.tri }, (_, i) => i * STRIDE.tri)
  createTrianglePainter(ctx, data, 0, rgba, () => 'box')(places)
  return fills
}

test('the area of a chart is one path that fades downwards, so that no seams show', () => {
  // Two slices, strongest at the top, and one triangle that turns the other way.
  const fills = painted(triangles([
    [0, 0, 10, 0, 10, 100, [0.5, 0.5, 0]], [0, 0, 0, 100, 10, 100, [0.5, 0, 0]],
    [10, 0, 20, 50, 20, 100, [0.5, 0.25, 0]], [10, 0, 20, 100, 10, 100, [0.5, 0, 0]],
  ]))
  assert.equal(fills.length, 1)
  // Only the outline is left, with no edge inside it.
  assert.deepEqual(fills[0].paths.map((path) => path.map(String).sort()), [['0,0', '0,100', '10,0', '10,100', '20,100', '20,50']])
  const { line, stops } = fills[0].style
  assert(Math.abs(line[1] - 100) < 0.5 && Math.abs(line[3]) < 0.5 && Math.abs(line[0] - line[2]) < 0.5, line.join())
  const alphas = stops.map((css) => Number(css.slice(5, -1).split(',')[3]))
  assert(Math.abs(alphas[0]) < 0.001 && Math.abs(alphas[1] - 0.5) < 0.001, stops.join())
})

test('the outline of triangles covers the same places as all of them', () => {
  // A square with a hole, two that only touch at a corner, and one that lies over another.
  const square = (x, y, w, h) => [[[x, y], [x + w, y], [x + w, y + h]], [[x, y], [x + w, y + h], [x, y + h]]]
  const list = [...square(0, 0, 30, 10), ...square(0, 10, 10, 10), ...square(20, 10, 10, 10), ...square(0, 20, 30, 10), ...square(30, 30, 9, 9), ...square(5, 5, 9, 9)]
  const winding = (loops, x, y) => loops.reduce((sum, loop) => sum + loop.reduce((n, [ax, ay], i) => {
    const [bx, by] = loop[(i + 1) % loop.length]
    return (ay <= y) === (by <= y) || ax + (y - ay) / (by - ay) * (bx - ax) < x ? n : n + (by > ay ? 1 : -1)
  }, 0), 0)
  const lines = outline(list)
  assert(lines.flat().length < list.flat().length)
  for (let x = -0.713; x < 41; x += 1.307) for (let y = -0.6; y < 41; y += 1.7) assert.equal(winding(lines, x, y), winding(list, x, y), `${x}, ${y}`)
})

test('corners without an even slope are painted each on its own, and one of a single tone is plain', () => {
  const fan = painted(triangles([[50, 50, 0, 0, 100, 0, [1, 0, 0]], [50, 50, 100, 0, 100, 100, [1, 0, 0]], [50, 50, 100, 100, 0, 100, [1, 0, 0]]]))
  assert.equal(fan.length, 3)
  assert.equal(painted(triangles([[0, 0, 9, 0, 9, 9, [0.5, 0.5, 0.5]]]))[0].style, 'rgba(0,0,0,0.5)')
  assert.equal(slopeOf([[0, 0, 0], [1, 0, 1], [2, 0, 0]]), null)
})

test('they are sorted by band, apart for the page and what floats above it', () => {
  const data = triangles([[0, 0, 9, 0, 9, 9, [1, 1, 1], 0x200], [0, 0, 9, 0, 9, 9, [1, 1, 1]], [0, 0, 9, 0, 9, 9, [1, 1, 1], QUAD_OVERLAY]])
  const [page, above] = sortTriangles(data, 3, 0)
  assert.deepEqual([page.count, page.maxBand, page.bands[0], page.bands[2]], [2, 2, [STRIDE.tri], [0]])
  assert.deepEqual([above.count, above.bands[0]], [1, [2 * STRIDE.tri]])
})

test('only where a triangle changed is painted again, and a part holds only those that reach into it', () => {
  const changes = createChanges()
  const at = (y) => ({
    quads: new Uint8Array(0), count: 0, clips: new Uint8Array(0), strokes: new Uint8Array(0), strokeCount: 0, runs: [],
    tris: new Uint8Array(triangles([[11, y, 20, y, 20, 29, [1, 1, 1]], [200, 0, 220, 0, 220, 20, [1, 1, 1]]]).buffer), triCount: 2,
  })
  changes.next(at(21), ['a', 'a'], 1000, 500, 1)
  assert.deepEqual(changes.next(at(21), ['a', 'a'], 1000, 500, 1), [[], []])
  assert.deepEqual(changes.next(at(11), ['a', 'a'], 1000, 500, 1), [[[10, 10, 21, 30]], []])
  const part = changes.inside(at(11), 0, [10, 10, 21, 30], 1)
  assert.equal(part.triCount, 1)
  assert.equal(part.tris.byteLength, STRIDE.tri)
})
