// Bloodline: paints Blood's triangles on Canvas 2D, which the copy from Blood leaves out. Charts fill their areas with them.
//
// Each corner has a colour and an opacity of its own, and Canvas can only fill a path with one gradient. So neighbours of one
// colour whose opacity runs evenly across all of them, as in the area of a chart, become one path: then no seams show between
// them. Any others are painted one by one, each in the mean colour of its corners.
import { NO_CLIP, QUAD_OVERLAY, QUAD_OVERLAY_BAND_MASK, STRIDE } from './abi.js'

export const TRI = Object.freeze({ corners: 0, inks: 24, meta: 48 })
/** How far an opacity may lie beside the even slope. */
const NEAR = 0.006

/** Left, top, width and height of triangle `i` of a list of floats, with room for its smooth edge. */
export function triangleBox(floats, i) {
  const at = i * STRIDE.tri / 4
  const ax = floats[at], ay = floats[at + 1], bx = floats[at + 2], by = floats[at + 3], cx = floats[at + 4], cy = floats[at + 5]
  const left = Math.min(ax, bx, cx) - 1, top = Math.min(ay, by, cy) - 1
  return [left, top, Math.max(ax, bx, cx) + 1 - left, Math.max(ay, by, cy) + 1 - top]
}

/** The flags of the triangle at `off`, or -1 if its clip is not in the frame. */
export function triangleFlags(data, off, clips) {
  const clip = data.getUint32(off + TRI.meta, true)
  return clip === NO_CLIP || clip < clips ? data.getUint32(off + TRI.meta + 4, true) : -1
}

/** `[x, y, alpha]` of points to the even slope `[a, b, c]` with alpha = a x + b y + c that is closest to all, or null if one is off. */
export function slopeOf(points) {
  const n = points.length
  let mx = 0, my = 0, ma = 0
  for (const [x, y, a] of points) { mx += x / n; my += y / n; ma += a / n }
  let xx = 0, xy = 0, yy = 0, xa = 0, ya = 0
  for (const [x, y, a] of points) {
    xx += (x - mx) ** 2; xy += (x - mx) * (y - my); yy += (y - my) ** 2
    xa += (x - mx) * (a - ma); ya += (y - my) * (a - ma)
  }
  const det = xx * yy - xy * xy
  // Points on one line have no slope of their own across it.
  const [a, b] = det > 1e-6 * (xx + yy) ** 2 ? [(xa * yy - ya * xy) / det, (ya * xx - xa * xy) / det] : xx + yy > 0 ? [xa / (xx + yy), ya / (xx + yy)] : [0, 0]
  const c = ma - a * mx - b * my
  return points.every(([x, y, alpha]) => Math.abs(a * x + b * y + c - alpha) <= NEAR) ? [a, b, c] : null
}

/**
 * The outer edges of triangles that all turn the same way, as closed lines of points. What two of them share runs once in each
 * direction and is left out: it changes no pixel, and the browser takes several times as long for a path with all of them.
 */
export function outline(list) {
  const points = [], ids = new Map(), ways = []
  const idOf = (p) => {
    // In a strip a corner is mostly one of the last few.
    for (let id = points.length - 1, end = Math.max(0, id - 3); id >= end; id--) if (points[id][0] === p[0] && points[id][1] === p[1]) return id
    let column = ids.get(p[0])
    if (!column) ids.set(p[0], column = [])
    for (const id of column) if (points[id][1] === p[1]) return id
    column.push(points.length)
    ways.push([])
    return points.push(p) - 1
  }
  // From each point to where its edges go.
  const add = (a, b) => {
    const at = ways[b].indexOf(a)
    if (at < 0) ways[a].push(b)
    else ways[b].splice(at, 1)
  }
  for (const corners of list) {
    const a = idOf(corners[0]), b = idOf(corners[1]), c = idOf(corners[2])
    add(a, b); add(b, c); add(c, a)
  }
  const loops = []
  for (let start = 0; start < ways.length; start++) while (ways[start].length) {
    const loop = []
    for (let at = start; ways[at].length; at = ways[at].pop()) loop.push(points[at])
    loops.push(loop)
  }
  return loops
}

/** What paints triangles by their places in `data`. `rgba(data, place)` reads a colour and `clipTo(slot)` sets a clip. */
export function createTrianglePainter(ctx, data, clips, rgba, clipTo) {
  // A chart repeats a few colours hundreds of times.
  const inksSeen = new Map()
  const inkAt = (place) => {
    const low = data.getUint32(place, true), high = data.getUint32(place + 4, true)
    let column = inksSeen.get(high)
    if (!column) inksSeen.set(high, column = new Map())
    let ink = column.get(low)
    if (ink === undefined) column.set(low, ink = rgba(data, place))
    return ink
  }
  const near = (a, b) => a === b || Math.abs(a[0] - b[0]) <= 2 && Math.abs(a[1] - b[1]) <= 2 && Math.abs(a[2] - b[2]) <= 2
  const read = (off) => {
    if (triangleFlags(data, off, clips) < 0) return null
    const inks = [inkAt(off + TRI.inks), inkAt(off + TRI.inks + 8), inkAt(off + TRI.inks + 16)]
    const points = inks.map((ink, k) => [data.getFloat32(off + 8 * k, true), data.getFloat32(off + 8 * k + 4, true), ink?.[3] ?? 0])
    const [[ax, ay], [bx, by], [cx, cy]] = points
    const side = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
    if (!side || !Number.isFinite(side)) return null
    const seen = inks.filter(Boolean)
    if (!seen.length) return null
    // One colour, but for the rounding of its half-size numbers.
    const same = seen.every((ink) => near(ink, seen[0]))
    const ink = same ? seen.reduce((a, b) => b[3] > a[3] ? b : a) : [0, 1, 2].map((k) => Math.round(seen.reduce((sum, one) => sum + one[k], 0) / seen.length))
    // All turn the same way, so that what two of them share is filled once.
    return { clip: data.getUint32(off + TRI.meta, true), same, ink, points: side > 0 ? points : [points[0], points[2], points[1]] }
  }
  const fill = (list, slope) => {
    const [a, b, c] = slope
    const [red, green, blue] = list[0].ink
    const css = (alpha) => `rgba(${red},${green},${blue},${Math.min(1, Math.max(0, alpha))})`
    const steep = a * a + b * b
    let from = Infinity, to = -Infinity
    for (const { points } of list) for (const [x, y] of points) { const at = a * x + b * y + c; from = Math.min(from, at); to = Math.max(to, at) }
    if (to - from > 0.002) {
      const spot = (alpha) => [a * (alpha - c) / steep, b * (alpha - c) / steep]
      const gradient = ctx.createLinearGradient(...spot(from), ...spot(to))
      gradient.addColorStop(0, css(from))
      gradient.addColorStop(1, css(to))
      ctx.fillStyle = gradient
    } else ctx.fillStyle = css(to)
    ctx.beginPath()
    for (const loop of outline(list.map(({ points }) => points))) loop.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))
    ctx.fill()
  }
  const paint = (list) => {
    ctx.save()
    if (list[0].clip === NO_CLIP || clipTo(list[0].clip) !== 'empty') {
      const slope = list[0].same ? slopeOf(list.flatMap(({ points }) => points)) : null
      if (slope) fill(list, slope)
      else for (const one of list) fill([one], slopeOf(one.points) ?? [0, 0, one.points.reduce((sum, p) => sum + p[2] / 3, 0)])
    }
    ctx.restore()
  }
  const goesOn = (a, b) => a.clip === b.clip && a.same && b.same && near(a.ink, b.ink)
  return (places) => {
    let list = []
    for (const off of places) {
      const one = read(off)
      if (!one) continue
      if (list.length && !goesOn(list[0], one)) { paint(list); list = [] }
      list.push(one)
    }
    if (list.length) paint(list)
  }
}

/** The places of a frame's triangles by band, apart for the page and what floats above it. */
export function sortTriangles(data, count, clips) {
  const layers = [0, 1].map(() => ({ count: 0, maxBand: 0, bands: [] }))
  for (let off = 0; off < count * STRIDE.tri; off += STRIDE.tri) {
    const flags = triangleFlags(data, off, clips)
    if (flags < 0) continue
    const layer = layers[flags & QUAD_OVERLAY ? 1 : 0], band = (flags & QUAD_OVERLAY_BAND_MASK) >>> 8
    ;(layer.bands[band] ??= []).push(off)
    layer.count++
    layer.maxBand = Math.max(layer.maxBand, band)
  }
  return layers
}
