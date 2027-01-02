// Bloodline: finds which parts of the page changed since the frame before, so that only those are painted again.
// While a song plays that is the playhead, the meters and the clock, and not every waveform.
import { pace } from './settle.js'
import { TRI, triangleBox } from './triangles.js'
import { STRIDE, QUAD, QUAD_KIND, QUAD_OVERLAY, STROKE, STROKE_KIND, TRI } from './abi.js'

// More rectangles than this are joined, and a frame that changes more of the page than this is painted whole.
const MOST_RECTS = 6
const MOST_AREA = 0.6
// How far ahead to look for where two lists agree again.
const LOOK = 64
// Looking takes time, so a frame with more separate changes, or more changed items, than this is painted whole.
const MOST_CHANGES = 300
const MOST_CHANGED = 3000
// Then the page is compared by squares of this many pixels, and is painted whole only if more of it than this differs.
const CELL = 32
const MOST_CELLS = 0.9
// In as many rectangles: each looks through the whole page once more.
const MOST_PARTS = 3
// With fewer changes than on this part of the page, the next frame is compared thing by thing again.
const FEW = 0.2
const WORDS = STRIDE.quad / 4
const STROKE_WORDS = STRIDE.stroke / 4
const TRI_WORDS = STRIDE.tri / 4

/** Calls `gone(i)` and `came(j)` for what differs between two lists. False when one of them returns false. Calls neither when
 * there is too much, as in a frame that scrolled. */
function compare(n, m, same, gone, came) {
  let i = 0, j = 0, changes = 0
  const left = [], right = []
  while (i < n && j < m) {
    if (same(i, j)) { i++; j++; continue }
    if (++changes > MOST_CHANGES) return false
    // Items changed in place, or some came or went. If the lists agree nowhere near, all of it counts as changed, so
    // that a long waveform that moved is a few changes and not one for each column.
    let a = Math.min(LOOK, n - i), b = Math.min(LOOK, m - j)
    for (let far = 1; far <= LOOK; far++) {
      if (i + far < n && j + far < m && same(i + far, j + far)) { a = b = far; break }
      if (i + far < n && same(i + far, j)) { a = far; b = 0; break }
      if (j + far < m && same(i, j + far)) { a = 0; b = far; break }
    }
    if (left.length + right.length + a + b > MOST_CHANGED) return false
    for (; a > 0; a--) left.push(i++)
    for (; b > 0; b--) right.push(j++)
  }
  if (left.length + right.length + n - i + m - j > MOST_CHANGED) return false
  while (i < n) left.push(i++)
  while (j < m) right.push(j++)
  return left.every(gone) && right.every(came)
}

const area = (r) => (r[2] - r[0]) * (r[3] - r[1])
/** How much larger the rectangle around both is than the two. */
const waste = (a, b) =>
  (Math.max(a[2], b[2]) - Math.min(a[0], b[0])) * (Math.max(a[3], b[3]) - Math.min(a[1], b[1])) - area(a) - area(b)
const joined = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]

/** A few rectangles as `[left, top, right, bottom]` in device pixels. They may cross: each is cleared before it is painted. Two become
 * one where that adds no more than `close` pixels: each has a price of its own, which is more than that of a few pixels. */
export function createRegion(width, height, most = MOST_AREA, count = MOST_RECTS, close = 0) {
  const rects = []
  return {
    rects,
    /** False when the rectangle cannot be placed or too much of the page has changed. */
    add(x, y, w, h, scale) {
      if (!Number.isFinite(x + y + w + h)) return false
      const r = [
        Math.max(0, Math.floor(x * scale)), Math.max(0, Math.floor(y * scale)),
        Math.min(width, Math.ceil((x + w) * scale)), Math.min(height, Math.ceil((y + h) * scale)),
      ]
      if (r[2] <= r[0] || r[3] <= r[1]) return true
      // It changes nothing then, and a cloud of dots asks this hundreds of times.
      if (rects.some((one) => one[0] <= r[0] && one[1] <= r[1] && one[2] >= r[2] && one[3] >= r[3])) return true
      // Most strokes of a chart lie in what the ones before them added.
      if (rects.some((o) => o[0] <= r[0] && o[1] <= r[1] && o[2] >= r[2] && o[3] >= r[3])) return true
      // Most strokes of a chart lie in what the ones before them added.
      if (rects.some((o) => o[0] <= r[0] && o[1] <= r[1] && o[2] >= r[2] && o[3] >= r[3])) return true
      // Most strokes of a chart lie in what the ones before them added.
      if (rects.some((o) => o[0] <= r[0] && o[1] <= r[1] && o[2] >= r[2] && o[3] >= r[3])) return true
      // Most strokes of a chart lie in what the ones before them added.
      if (rects.some((o) => o[0] <= r[0] && o[1] <= r[1] && o[2] >= r[2] && o[3] >= r[3])) return true
      // Most strokes of a chart lie in what the ones before them added.
      if (rects.some((o) => o[0] <= r[0] && o[1] <= r[1] && o[2] >= r[2] && o[3] >= r[3])) return true
      // Most strokes of a chart lie in what the ones before them added.
      if (rects.some((o) => o[0] <= r[0] && o[1] <= r[1] && o[2] >= r[2] && o[3] >= r[3])) return true
      rects.push(r)
      // Joins the two that cost least while they are close or there are too many. So the playhead stays a thin line,
      // apart from the meters and from a clip that it crosses.
      for (;;) {
        let first = 0, second = 0, least = Infinity
        for (let i = 0; i < rects.length; i++) {
          for (let k = i + 1; k < rects.length; k++) {
            const more = waste(rects[i], rects[k])
            if (more < least) { least = more; first = i; second = k }
          }
        }
        if (least > close && rects.length <= count) break
        rects.push(joined(rects.splice(second, 1)[0], rects.splice(first, 1)[0]))
      }
      return rects.reduce((sum, one) => sum + area(one), 0) <= most * width * height
    },
  }
}

/** Whether a quad may paint outside its rectangle: one with a shadow, or of an unusual kind. */
function reaches(words, i) {
  const kind = words[i * WORDS + QUAD.kind / 4]
  // The blur is the lower half of the word.
  return kind === QUAD_KIND.rect ? (words[i * WORDS + QUAD.shadow / 4] & 0x7fff) !== 0 : kind !== QUAD_KIND.gradient
}

/** Left, top, right and bottom of each quad in a list, without an end where one may paint outside its rectangle. Every part of a
 * frame looks through all of them, and the quads themselves are too far apart in memory to go through thousands that often. */
function quadBoxes(words, items) {
  const floats = new Float32Array(words.buffer), boxes = new Float64Array(4 * items.length)
  for (let k = 0; k < items.length; k++) {
    const r = items[k] * WORDS + QUAD.rect / 4, out = reaches(words, items[k]) ? Infinity : 0
    boxes[4 * k] = floats[r] - out
    boxes[4 * k + 1] = floats[r + 1] - out
    boxes[4 * k + 2] = floats[r] + floats[r + 2] + out
    boxes[4 * k + 3] = floats[r + 1] + floats[r + 3] + out
  }
  return boxes
}

/** The box around a line, curve or arc, as `[x, y, w, h]`, with room for its smooth edge. It is asked for each stroke of the
 * page in each frame, so it makes no other lists. */
function strokeBox(floats, words, i) {
  const at = i * STROKE_WORDS, c = at + STROKE.ctrl / 4
  const x0 = floats[c], y0 = floats[c + 1], x1 = floats[c + 4], y1 = floats[c + 5]
  const kind = words[at + STROKE.meta / 4 + 3]
  const pad = floats[c + 6] + 1
  if (kind === STROKE_KIND.arc) return [x0 - x1 - pad, y0 - x1 - pad, 2 * (x1 + pad), 2 * (x1 + pad)]
  let left = Math.min(x0, x1), top = Math.min(y0, y1), right = Math.max(x0, x1), bottom = Math.max(y0, y1)
  if (kind !== STROKE_KIND.line) {
    const cx = floats[c + 2], cy = floats[c + 3]
    left = Math.min(left, cx); top = Math.min(top, cy); right = Math.max(right, cx); bottom = Math.max(bottom, cy)
  }
  left -= pad
  top -= pad
  return [left, top, right + pad - left, bottom + pad - top]
}

/** The box around a triangle, with a pixel of room for its smooth edge. */
function triBox(floats, i) {
  const at = i * TRI_WORDS
  const xs = [floats[at], floats[at + 2], floats[at + 4]]
  const ys = [floats[at + 1], floats[at + 3], floats[at + 5]]
  const left = Math.min(...xs) - 1, top = Math.min(...ys) - 1
  return [left, top, Math.max(...xs) + 1 - left, Math.max(...ys) + 1 - top]
}

/** The box around a triangle, as `[x, y, w, h]`, with room for its smooth edge. */
function triBox(floats, i) {
  const at = i * TRI_WORDS
  const xs = [floats[at], floats[at + 2], floats[at + 4]], ys = [floats[at + 1], floats[at + 3], floats[at + 5]]
  const left = Math.min(...xs) - 1, top = Math.min(...ys) - 1
  return [left, top, Math.max(...xs) + 1 - left, Math.max(...ys) + 1 - top]
}

/** The box around a triangle, as `[x, y, w, h]`, with a pixel of room for its smooth edge. */
function triBox(floats, i) {
  const at = i * TRI_WORDS
  const xs = [floats[at], floats[at + 2], floats[at + 4]]
  const ys = [floats[at + 1], floats[at + 3], floats[at + 5]]
  const left = Math.min(...xs) - 1, top = Math.min(...ys) - 1
  return [left, top, Math.max(...xs) + 1 - left, Math.max(...ys) + 1 - top]
}

/** The box around a triangle, as `[x, y, w, h]`, with room for its smooth edge. */
function triBox(floats, i) {
  const at = i * TRI_WORDS
  const xs = [floats[at], floats[at + 2], floats[at + 4]], ys = [floats[at + 1], floats[at + 3], floats[at + 5]]
  const left = Math.min(...xs) - 1, top = Math.min(...ys) - 1
  return [left, top, Math.max(...xs) + 1 - left, Math.max(...ys) + 1 - top]
}

const sameWords = (a, b, size) => (i, j) => {
  for (let k = 0, x = i * size, y = j * size; k < size; k++) if (a[x + k] !== b[y + k]) return false
  return true
}

const sameList = (a, b) => a === b || (!!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]))
const sameRun = (a, b) =>
  a.text === b.text && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h && a.ink === b.ink && a.face === b.face &&
  a.size === b.size && a.scaleY === b.scaleY && a.align === b.align && a.overlay === b.overlay && a.band === b.band &&
  sameList(a.bounds, b.bounds) && sameList(a.radii, b.radii)

const bytes = (view) => new Uint8Array(view?.buffer ?? new ArrayBuffer(0), view?.byteOffset ?? 0, view?.byteLength ?? 0)

/** The items of a list that are named in `wanted`, as bytes. */
function pick(words, wanted, size) {
  const kept = new Uint32Array(wanted.length * size)
  wanted.forEach((i, at) => {
    for (let k = 0; k < size; k++) kept[at * size + k] = words[i * size + k]
  })
  return bytes(kept)
}

const mix = (sum, v) => Math.imul(sum ^ v, 0x01000193)
/** A number for what a text says and how it looks. */
function runSum(r, words) {
  let sum = 0x811c9dc5
  for (const text of [r.text, r.ink]) for (let i = 0; i < text.length; i++) sum = mix(sum, text.charCodeAt(i))
  const numbers = [r.x, r.y, r.w, r.h, r.face, r.size, r.scaleY, r.align, r.band, ...(r.bounds ?? []), ...(r.radii ?? [])]
  words.set(numbers)
  const whole = new Uint32Array(words.buffer)
  for (let i = 0; i < numbers.length; i++) sum = mix(sum, whole[i])
  return sum
}

/** For each square of the page a number made from everything in it, in order, or null when something has no clear place. */
function cells(frame, layer, columns, rows, scale) {
  const { quads, strokes, tris, runs, tris } = frame
  const sums = new Int32Array(columns * rows)
  const add = (sum, x, y, w, h) => {
    if (!Number.isFinite(x + y + w + h)) return false
    // One pixel more on each side, for smooth edges and rounding.
    const left = Math.max(0, Math.floor((x * scale - 1) / CELL)), right = Math.min(columns - 1, Math.floor(((x + w) * scale + 1) / CELL))
    const top = Math.max(0, Math.floor((y * scale - 1) / CELL)), bottom = Math.min(rows - 1, Math.floor(((y + h) * scale + 1) / CELL))
    for (let row = top; row <= bottom; row++) for (let at = row * columns + left; at <= row * columns + right; at++) sums[at] = mix(sums[at], sum) + 1
    return true
  }
  const sumOf = (words, at, size) => {
    let sum = 0x811c9dc5
    for (let k = 0; k < size; k++) sum = mix(sum, words[at + k])
    return sum
  }
  const floats = new Float32Array(quads.buffer), lines = new Float32Array(strokes.buffer)
  const corners = frame.tris ? new Float32Array(frame.tris.buffer) : null
  const corners = tris ? new Float32Array(tris.buffer) : null
  const faces = new Float32Array(tris.buffer)
  for (const i of frame.quadsOf[layer]) {
    const at = i * WORDS, r = at + QUAD.rect / 4
    // What reaches out of its box is painted with every part, so all of the page depends on it.
    const placed = reaches(quads, i) ? add(sumOf(quads, at, WORDS), 0, 0, columns * CELL, rows * CELL)
      : add(sumOf(quads, at, WORDS), floats[r], floats[r + 1], floats[r + 2], floats[r + 3])
    if (!placed) return null
  }
  for (const i of frame.strokesOf[layer]) if (!add(sumOf(strokes, i * STROKE_WORDS, STROKE_WORDS), ...strokeBox(lines, strokes, i))) return null
  const corners = tris ? new Float32Array(tris.buffer) : new Float32Array(0)
  for (const i of frame.trisOf?.[layer] ?? []) if (!add(sumOf(tris, i * TRI_WORDS, TRI_WORDS), ...triBox(corners, i))) return null
  if (corners) for (const i of frame.trisOf[layer]) if (!add(sumOf(frame.tris, i * TRI_WORDS, TRI_WORDS), ...triBox(corners, i))) return null
  if (tris && frame.trisOf) for (const i of frame.trisOf[layer]) if (!add(sumOf(tris, i * TRI_WORDS, TRI_WORDS), ...triBox(corners, i))) return null
  const corners = new Float32Array(tris.buffer)
  for (const i of frame.trisOf[layer]) if (!add(sumOf(tris, i * TRI_WORDS, TRI_WORDS), ...triangleBox(corners, i))) return null
  const corners = new Float32Array(tris.buffer)
  for (const i of frame.trisOf[layer]) if (!add(sumOf(tris, i * TRI_WORDS, TRI_WORDS), ...triangleBox(corners, i))) return null
  for (const i of frame.trisOf[layer]) if (!add(sumOf(tris, i * TRI_WORDS, TRI_WORDS), ...triBox(faces, i))) return null
  const corners = new Float32Array(tris.buffer)
  for (const i of frame.trisOf[layer]) if (!add(sumOf(tris, i * TRI_WORDS, TRI_WORDS), ...triangleBox(corners, i))) return null
  const corners = new Float32Array(tris.buffer)
  for (const i of frame.trisOf[layer]) if (!add(sumOf(tris, i * TRI_WORDS, TRI_WORDS), ...triangleBox(corners, i))) return null
  const corners = new Float32Array(tris.buffer)
  for (const i of frame.trisOf[layer]) if (!add(sumOf(tris, i * TRI_WORDS, TRI_WORDS), ...triangleBox(corners, i))) return null
  const corners = new Float32Array(tris.buffer)
  for (const i of frame.trisOf[layer]) if (!add(sumOf(tris, i * TRI_WORDS, TRI_WORDS), ...triangleBox(corners, i))) return null
  const words = new Float32Array(17)
  for (const i of frame.runsOf[layer]) if (!add(runSum(runs[i], words), runs[i].x, runs[i].y, runs[i].w, runs[i].h)) return null
  return sums
}

/** The rectangles around the squares that differ, or null if that is nearly the whole page. */
function changedCells(before, now, layer, width, height, scale) {
  const columns = Math.ceil(width / CELL), rows = Math.ceil(height / CELL)
  // A page that scrolls on is compared in every frame, so the numbers of this one serve for the next one too.
  const of = (frame) => frame.cells[layer] ??= cells(frame, layer, columns, rows, scale)
  const a = of(before), b = of(now)
  if (!a || !b) return null
  const region = createRegion(width, height, MOST_CELLS, MOST_PARTS)
  // Rows with the same squares next to each other make one rectangle.
  let open = []
  for (let row = 0; row <= rows; row++) {
    const spans = []
    for (let x = 0; row < rows && x < columns; x++) {
      if (a[row * columns + x] === b[row * columns + x]) continue
      const from = x
      while (x < columns && a[row * columns + x] !== b[row * columns + x]) x++
      spans.push([from, x])
    }
    const next = []
    for (const [from, to] of spans) next.push(open.find((o) => o.from === from && o.to === to) ?? { from, to, top: row })
    for (const o of open) {
      if (!next.includes(o) && !region.add(o.from * CELL, o.top * CELL, (o.to - o.from) * CELL, (row - o.top) * CELL, 1)) return null
    }
    open = next
  }
  return region.rects
}

/** The places in a list of the items of the page, and of those that float above it. */
function sorted(count, floats) {
  const layers = [[], []]
  for (let i = 0; i < count; i++) layers[floats(i) ? 1 : 0].push(i)
  return layers
}

/** Remembers the frame before. The page and what floats above it have canvases of their own, so each is compared with itself:
 * moving through an open menu leaves the page below it alone. Layer 0 is the page and 1 what floats above it. `close` is that of `createRegion`. */
export function createChanges(now = () => performance.now(), close = 0) {
  let last = null
  let spare = new Uint32Array(0)
  // Whether the frame before of each layer had too many changes to look at one by one. Then the next one is not tried either.
  const many = [false, false]
  // Canvas rounds smooth edges a little differently in a part, so all is painted once more when the page is still. That is before
  // the elements of the page settle, which always brings one more frame.
  const paces = [pace(now, 2), pace(now, 2)], rough = [false, false]
  return {
    /** The next frame is painted whole. The spare array goes too, or the next two frames would share it and seem equal. */
    forget() { last = null; spare = new Uint32Array(0) },
    /**
     * For each layer the rectangles in which `frame` differs from the frame before, in device pixels, or null to paint all of it.
     * `keys` name for each layer everything else that changes its picture.
     */
    next(frame, keys, width, height, scale) {
      const before = last
      const { count, runs } = frame
      const size = count * WORDS
      // The frame lies in memory that the next step writes over, so it is copied, into the array of two frames ago.
      const quads = spare.length >= size ? spare : new Uint32Array(size * 2)
      bytes(quads).set(bytes(frame.quads).subarray(0, size * 4))
      const clips = bytes(frame.clips).slice()
      const { strokeCount = 0, triCount = 0 } = frame
      const strokes = new Uint32Array(strokeCount * STROKE_WORDS)
      bytes(strokes).set(bytes(frame.strokes).subarray(0, 4 * strokes.length))
      const tris = new Uint32Array(triCount * TRI_WORDS)
      if (frame.tris) bytes(tris).set(bytes(frame.tris).subarray(0, 4 * tris.length))
      const tris = new Uint32Array(triCount * TRI_WORDS)
      bytes(tris).set(bytes(frame.tris).subarray(0, 4 * tris.length))
      const tris = new Uint32Array(triCount * TRI_WORDS)
      bytes(tris).set(bytes(frame.tris).subarray(0, 4 * tris.length))
      const { triCount = 0 } = frame
      const tris = new Uint32Array(triCount * TRI_WORDS)
      bytes(tris).set(bytes(frame.tris).subarray(0, 4 * tris.length))
      const { triCount = 0 } = frame
      const tris = new Uint32Array(triCount * TRI_WORDS)
      bytes(tris).set(bytes(frame.tris).subarray(0, 4 * tris.length))
      const triCount = frame.triCount ?? 0
      const tris = new Uint32Array(triCount * TRI_WORDS)
      bytes(tris).set(bytes(frame.tris).subarray(0, 4 * tris.length))
      const { triCount = 0 } = frame
      const tris = new Uint32Array(triCount * TRI_WORDS)
      bytes(tris).set(bytes(frame.tris).subarray(0, 4 * tris.length))
      const { triCount = 0 } = frame
      const tris = new Uint32Array(triCount * TRI_WORDS)
      bytes(tris).set(bytes(frame.tris).subarray(0, 4 * tris.length))
      const { triCount = 0 } = frame
      const tris = new Uint32Array(triCount * TRI_WORDS)
      bytes(tris).set(bytes(frame.tris).subarray(0, 4 * tris.length))
      const { triCount = 0 } = frame
      const tris = new Uint32Array(triCount * TRI_WORDS)
      bytes(tris).set(bytes(frame.tris).subarray(0, 4 * tris.length))
      last = {
        keys, quads, clips, strokes, tris, runs, cells: [null, null], boxes: [null, null], lineBoxes: [null, null], triBoxes: [null, null],
        quadsOf: sorted(count, (i) => quads[i * WORDS + QUAD.flags / 4] & QUAD_OVERLAY),
        trisOf: sorted(triCount, (i) => tris[i * TRI_WORDS + TRI.meta / 4 + 1] & QUAD_OVERLAY),
        strokesOf: sorted(strokeCount, (i) => strokes[i * STROKE_WORDS + STROKE.meta / 4 + 2] & QUAD_OVERLAY),
        trisOf: sorted(triCount, (i) => tris[i * TRI_WORDS + TRI.meta / 4 + 1] & QUAD_OVERLAY),
        trisOf: sorted(triCount, (i) => tris[i * TRI_WORDS + TRI.flags / 4] & QUAD_OVERLAY),
        trisOf: sorted(triCount, (i) => tris[i * TRI_WORDS + TRI.meta / 4 + 1] & QUAD_OVERLAY),
        trisOf: sorted(triCount, (i) => tris[i * TRI_WORDS + TRI.meta / 4 + 1] & QUAD_OVERLAY),
        trisOf: sorted(triCount, (i) => tris[i * TRI_WORDS + TRI.meta / 4 + 1] & QUAD_OVERLAY),
        trisOf: sorted(triCount, (i) => tris[i * TRI_WORDS + TRI.meta / 4 + 1] & QUAD_OVERLAY),
        trisOf: sorted(triCount, (i) => tris[i * TRI_WORDS + TRI.meta / 4 + 1] & QUAD_OVERLAY),
        trisOf: sorted(triCount, (i) => tris[i * TRI_WORDS + TRI.meta / 4 + 1] & QUAD_OVERLAY),
        trisOf: sorted(triCount, (i) => tris[i * TRI_WORDS + TRI.meta / 4 + 1] & QUAD_OVERLAY),
        runsOf: sorted(runs.length, (i) => runs[i].overlay),
      }
      // Never the array that `last` holds now: after `forget` it would be written over, and the next change would not be seen.
      spare = before?.quads ?? new Uint32Array(0)
      if (!before) return [null, null]
      if (!sameList(before.clips, clips)) return [null, null]
      return [0, 1].map((layer) => {
        if (before.keys[layer] !== keys[layer]) return null
        const region = createRegion(width, height, MOST_AREA, MOST_RECTS, close)
        const quad = (words, items) => {
          const floats = new Float32Array(words.buffer)
          return (at) => {
            const i = items[at], r = i * WORDS + QUAD.rect / 4
            return !reaches(words, i) && region.add(floats[r], floats[r + 1], floats[r + 2], floats[r + 3], scale)
          }
        }
        const tri = (words, items) => {
          const floats = new Float32Array(words.buffer)
          return (at) => region.add(...triBox(floats, items[at]), scale)
        }
        const stroke = (words, items) => {
          const floats = new Float32Array(words.buffer)
          return (at) => region.add(...strokeBox(floats, words, items[at]), scale)
        }
        const tri = (words, items) => {
          const floats = new Float32Array(words.buffer)
          return (at) => region.add(...triBox(floats, items[at]), scale)
        }
        const triangle = (words, items) => {
          const floats = new Float32Array(words.buffer)
          return (at) => region.add(...triangleBox(floats, items[at]), scale)
        }
        const triangle = (words, items) => {
          const floats = new Float32Array(words.buffer)
          return (at) => region.add(...triangleBox(floats, items[at]), scale)
        }
        const face = (words, items) => {
          const floats = new Float32Array(words.buffer)
          return (at) => region.add(...triBox(floats, items[at]), scale)
        }
        const triangle = (words, items) => {
          const floats = new Float32Array(words.buffer)
          return (at) => region.add(...triangleBox(floats, items[at]), scale)
        }
        const triangle = (words, items) => {
          const floats = new Float32Array(words.buffer)
          return (at) => region.add(...triangleBox(floats, items[at]), scale)
        }
        const triangle = (words, items) => {
          const floats = new Float32Array(words.buffer)
          return (at) => region.add(...triangleBox(floats, items[at]), scale)
        }
        const triangle = (words, items) => {
          const floats = new Float32Array(words.buffer)
          return (at) => region.add(...triangleBox(floats, items[at]), scale)
        }
        const run = (list, items) => (at) => {
          const { x, y, w, h } = list[items[at]]
          return region.add(x, y, w, h, scale)
        }
        const differ = (name, same, box) => {
          const was = before[name + 'Of'][layer], is = last[name + 'Of'][layer]
          return compare(was.length, is.length, (i, j) => same(was[i], is[j]), box(before[name], was), box(last[name], is))
        }
        const squares = () => {
          const goesOn = paces[layer].moving()
          paces[layer].moved()
          // One big change by itself is painted whole.
          if (!goesOn) {
            many[layer] = false
            return null
          }
          const rects = changedCells(before, last, layer, width, height, scale)
          many[layer] = !rects || rects.reduce((sum, one) => sum + area(one), 0) > FEW * width * height
          rough[layer] = !!rects
          return rects
        }
        if (rough[layer] && !paces[layer].moving()) {
          many[layer] = rough[layer] = false
          return null
        }
        if (many[layer]) return squares()
        return differ('quads', sameWords(before.quads, quads, WORDS), quad) &&
          differ('tris', sameWords(before.tris, tris, TRI_WORDS), tri) &&
          differ('strokes', sameWords(before.strokes, strokes, STROKE_WORDS), stroke) &&
          differ('tris', sameWords(before.tris, tris, TRI_WORDS), tri) &&
          differ('tris', sameWords(before.tris, tris, TRI_WORDS), triangle) &&
          differ('tris', sameWords(before.tris, tris, TRI_WORDS), triangle) &&
          differ('tris', sameWords(before.tris, tris, TRI_WORDS), face) &&
          differ('tris', sameWords(before.tris, tris, TRI_WORDS), triangle) &&
          differ('tris', sameWords(before.tris, tris, TRI_WORDS), triangle) &&
          differ('tris', sameWords(before.tris, tris, TRI_WORDS), triangle) &&
          differ('tris', sameWords(before.tris, tris, TRI_WORDS), triangle) &&
          differ('runs', (i, j) => sameRun(before.runs[i], runs[j]), run) ? region.rects : squares()
      })
    },
    /** The last frame with only the quads, strokes, triangles and text runs of a layer that touch `rect`. */
    inside(frame, layer, rect, scale) {
      const [left, top, right, bottom] = rect.map((v) => v / scale)
      const touches = (x, y, w, h) => x < right && y < bottom && x + w > left && y + h > top
      const { quads, strokes, tris, runs, tris } = last
      const items = last.quadsOf[layer], boxes = last.boxes[layer] ??= quadBoxes(quads, items), some = []
      for (let k = 0, at = 0; k < items.length; k++, at += 4) {
        if (boxes[at] < right && boxes[at + 1] < bottom && boxes[at + 2] > left && boxes[at + 3] > top) some.push(items[k])
      }
      const corners = new Float32Array(tris.buffer)
      const filled = last.trisOf[layer].filter((i) => touches(...triBox(corners, i)))
      const lines = new Float32Array(strokes.buffer)
      const hit = (boxes) => (_, k) => { const [x, y, w, h] = boxes[k]; return touches(x, y, w, h) }
      const drawn = last.strokesOf[layer].filter(hit(last.lineBoxes[layer] ??= last.strokesOf[layer].map((i) => strokeBox(lines, strokes, i))))
      const corners = new Float32Array(tris.buffer)
      const filled = last.trisOf[layer].filter(hit(last.triBoxes[layer] ??= last.trisOf[layer].map((i) => triangleBox(corners, i))))
      const corners = new Float32Array(tris.buffer)
      const faces = last.trisOf[layer].filter(hit(last.lineBoxes[layer] ??= last.strokesOf[layer].map((i) => triBox(corners, i)))
      const corners = new Float32Array(tris.buffer)
      const filled = last.trisOf[layer].filter(hit(last.lineBoxes[layer] ??= last.strokesOf[layer].map((i) => triBox(corners, i))))
      const corners = new Float32Array(tris.buffer)
      const filled = last.trisOf[layer].filter(hit(last.triBoxes[layer] ??= last.trisOf[layer].map((i) => triangleBox(corners, i))))
      const faces = new Float32Array(tris.buffer)
      const filled = last.trisOf[layer].filter(hit(last.lineBoxes[layer] ??= last.strokesOf[layer].map((i) => triBox(faces, i))))
      const corners = new Float32Array(tris.buffer)
      const filled = last.trisOf[layer].filter(hit(last.triBoxes[layer] ??= last.trisOf[layer].map((i) => triangleBox(corners, i)))))
      const corners = new Float32Array(tris.buffer)
      const filled = last.trisOf[layer].filter(hit(last.triBoxes[layer] ??= last.trisOf[layer].map((i) => triangleBox(corners, i)))))
      const corners = new Float32Array(tris.buffer)
      const filled = last.trisOf[layer].filter(hit(last.triBoxes[layer] ??= last.trisOf[layer].map((i) => triangleBox(corners, i))))
      return {
        ...frame, tris: pick(tris, filled, TRI_WORDS), triCount: filled.length, runs: last.runsOf[layer].map((i) => runs[i]).filter((r) => touches(r.x, r.y, r.w, r.h)),
        quads: pick(quads, some, WORDS), count: some.length, tris: pick(tris, filled, TRI_WORDS), triCount: filled.length,
        strokes: pick(strokes, drawn, STROKE_WORDS), strokeCount: drawn.length,
        tris: pick(tris, faces, TRI_WORDS), triCount: faces.length,
        tris: pick(tris, filled, TRI_WORDS), triCount: filled.length,
        tris: pick(tris, filled, TRI_WORDS), triCount: filled.length,
      }
    },
  }
}
