// Bloodline: finds which parts of the page changed since the frame before, so that only those are painted again.
// While a song plays that is the playhead, the meters and the clock, and not every waveform.
import { STRIDE, QUAD, QUAD_KIND, QUAD_OVERLAY, STROKE, STROKE_KIND } from './abi.js'

// More rectangles than this are joined, and a frame that changes more of the page than this is painted whole.
const MOST_RECTS = 6
const MOST_AREA = 0.6
// How far ahead to look for where two lists agree again.
const LOOK = 64
// Looking takes time, so a frame with more separate changes, or more changed items, than this is painted whole.
const MOST_CHANGES = 300
const MOST_CHANGED = 3000
const WORDS = STRIDE.quad / 4
const STROKE_WORDS = STRIDE.stroke / 4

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

/** A few rectangles as `[left, top, right, bottom]` in device pixels. They may cross: each is cleared before it is painted. */
export function createRegion(width, height) {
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
      rects.push(r)
      // Joins the two that cost least while that is free or there are too many. So the playhead stays a thin line,
      // apart from the meters and from a clip that it crosses.
      for (;;) {
        let first = 0, second = 0, least = Infinity
        for (let i = 0; i < rects.length; i++) {
          for (let k = i + 1; k < rects.length; k++) {
            const more = waste(rects[i], rects[k])
            if (more < least) { least = more; first = i; second = k }
          }
        }
        if (least > 0 && rects.length <= MOST_RECTS) break
        rects.push(joined(rects.splice(second, 1)[0], rects.splice(first, 1)[0]))
      }
      return rects.reduce((sum, one) => sum + area(one), 0) <= MOST_AREA * width * height
    },
  }
}

/** Whether a quad may paint outside its rectangle: one with a shadow, or of an unusual kind. */
function reaches(words, i) {
  const kind = words[i * WORDS + QUAD.kind / 4]
  // The blur is the lower half of the word.
  return kind === QUAD_KIND.rect ? (words[i * WORDS + QUAD.shadow / 4] & 0x7fff) !== 0 : kind !== QUAD_KIND.gradient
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

/** The places in a list of the items of the page, and of those that float above it. */
function sorted(count, floats) {
  const layers = [[], []]
  for (let i = 0; i < count; i++) layers[floats(i) ? 1 : 0].push(i)
  return layers
}

/** Remembers the frame before. The page and what floats above it have canvases of their own, so each is compared with itself:
 * moving through an open menu leaves the page below it alone. Layer 0 is the page and 1 what floats above it. */
export function createChanges() {
  let last = null
  let spare = new Uint32Array(0)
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
      const { strokeCount = 0 } = frame
      const strokes = new Uint32Array(strokeCount * STROKE_WORDS)
      bytes(strokes).set(bytes(frame.strokes).subarray(0, 4 * strokes.length))
      last = {
        keys, quads, clips, strokes, runs,
        quadsOf: sorted(count, (i) => quads[i * WORDS + QUAD.flags / 4] & QUAD_OVERLAY),
        strokesOf: sorted(strokeCount, (i) => strokes[i * STROKE_WORDS + STROKE.meta / 4 + 2] & QUAD_OVERLAY),
        runsOf: sorted(runs.length, (i) => runs[i].overlay),
      }
      // Never the array that `last` holds now: after `forget` it would be written over, and the next change would not be seen.
      spare = before?.quads ?? new Uint32Array(0)
      if (!before) return [null, null]
      if (!sameList(before.clips, clips)) return [null, null]
      return [0, 1].map((layer) => {
        if (before.keys[layer] !== keys[layer]) return null
        const region = createRegion(width, height)
        const quad = (words, items) => {
          const floats = new Float32Array(words.buffer)
          return (at) => {
            const i = items[at], r = i * WORDS + QUAD.rect / 4
            return !reaches(words, i) && region.add(floats[r], floats[r + 1], floats[r + 2], floats[r + 3], scale)
          }
        }
        const stroke = (words, items) => {
          const floats = new Float32Array(words.buffer)
          return (at) => region.add(...strokeBox(floats, words, items[at]), scale)
        }
        const run = (list, items) => (at) => {
          const { x, y, w, h } = list[items[at]]
          return region.add(x, y, w, h, scale)
        }
        const differ = (name, same, box) => {
          const was = before[name + 'Of'][layer], is = last[name + 'Of'][layer]
          return compare(was.length, is.length, (i, j) => same(was[i], is[j]), box(before[name], was), box(last[name], is))
        }
        return differ('quads', sameWords(before.quads, quads, WORDS), quad) &&
          differ('strokes', sameWords(before.strokes, strokes, STROKE_WORDS), stroke) &&
          differ('runs', (i, j) => sameRun(before.runs[i], runs[j]), run) ? region.rects : null
      })
    },
    /** The last frame with only the quads, strokes and text runs of a layer that touch `rect`. */
    inside(frame, layer, rect, scale) {
      const [left, top, right, bottom] = rect.map((v) => v / scale)
      const touches = (x, y, w, h) => x < right && y < bottom && x + w > left && y + h > top
      const { quads, strokes, runs } = last
      const floats = new Float32Array(quads.buffer)
      const some = last.quadsOf[layer].filter((i) => {
        const r = i * WORDS + QUAD.rect / 4
        return touches(floats[r], floats[r + 1], floats[r + 2], floats[r + 3]) || reaches(quads, i)
      })
      const lines = new Float32Array(strokes.buffer)
      const drawn = last.strokesOf[layer].filter((i) => touches(...strokeBox(lines, strokes, i)))
      return {
        ...frame, runs: last.runsOf[layer].map((i) => runs[i]).filter((r) => touches(r.x, r.y, r.w, r.h)),
        quads: pick(quads, some, WORDS), count: some.length, strokes: pick(strokes, drawn, STROKE_WORDS), strokeCount: drawn.length,
      }
    },
  }
}
