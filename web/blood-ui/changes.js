// Bloodline: finds which parts of the page changed since the frame before, so that only those are painted again.
// While a song plays that is the playhead, the meters and the clock, and not every waveform.
import { STRIDE, QUAD, QUAD_KIND } from './abi.js'

// More rectangles than this are joined, and a frame that changes more of the page than this is painted whole.
const MOST_RECTS = 6
const MOST_AREA = 0.6
// How far ahead to look for where two lists agree again.
const LOOK = 64
// Looking takes time, so a frame with more separate changes than this is painted whole.
const MOST_CHANGES = 300
const WORDS = STRIDE.quad / 4

/** Calls `gone(i)` and `came(j)` for what differs between two lists. False when one of them returns false or there is too much. */
function compare(n, m, same, gone, came) {
  let i = 0, j = 0, changes = 0
  while (i < n && j < m) {
    if (same(i, j)) { i++; j++; continue }
    if (++changes > MOST_CHANGES) return false
    // Items changed in place, or some came or went.
    let a = 1, b = 1
    for (let far = 1; far <= LOOK; far++) {
      if (i + far < n && j + far < m && same(i + far, j + far)) { a = b = far; break }
      if (i + far < n && same(i + far, j)) { a = far; b = 0; break }
      if (j + far < m && same(i, j + far)) { a = 0; b = far; break }
    }
    for (; a > 0; a--) if (!gone(i++)) return false
    for (; b > 0; b--) if (!came(j++)) return false
  }
  while (i < n) if (!gone(i++)) return false
  while (j < m) if (!came(j++)) return false
  return true
}

const area = (r) => (r[2] - r[0]) * (r[3] - r[1])
const joined = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]

/** Rectangles as `[left, top, right, bottom]` in device pixels that never overlap. */
export function createRegion(width, height) {
  const rects = []
  return {
    rects,
    /** False when the rectangle cannot be placed or too much of the page has changed. */
    add(x, y, w, h, scale) {
      if (!Number.isFinite(x + y + w + h)) return false
      let r = [
        Math.max(0, Math.floor(x * scale)), Math.max(0, Math.floor(y * scale)),
        Math.min(width, Math.ceil((x + w) * scale)), Math.min(height, Math.ceil((y + h) * scale)),
      ]
      if (r[2] <= r[0] || r[3] <= r[1]) return true
      for (;;) {
        // Joins what overlaps, and the pair that costs least while there are too many.
        const at = rects.findIndex((o) => r[0] < o[2] && o[0] < r[2] && r[1] < o[3] && o[1] < r[3])
        if (at >= 0) r = joined(r, rects.splice(at, 1)[0])
        else if (rects.length < MOST_RECTS) break
        else {
          let best = 0, least = Infinity
          rects.forEach((o, i) => {
            const more = area(joined(r, o)) - area(r) - area(o)
            if (more < least) { least = more; best = i }
          })
          r = joined(r, rects.splice(best, 1)[0])
        }
      }
      rects.push(r)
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

const sameList = (a, b) => a === b || (!!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]))
const sameRun = (a, b) =>
  a.text === b.text && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h && a.ink === b.ink && a.face === b.face &&
  a.size === b.size && a.scaleY === b.scaleY && a.align === b.align && a.overlay === b.overlay && a.band === b.band &&
  sameList(a.bounds, b.bounds) && sameList(a.radii, b.radii)

const bytes = (view) => new Uint8Array(view?.buffer ?? new ArrayBuffer(0), view?.byteOffset ?? 0, view?.byteLength ?? 0)

/** Remembers the frame before. */
export function createChanges() {
  let last = null
  let spare = new Uint32Array(0)
  return {
    /** The next frame is painted whole. */
    forget() { last = null },
    /**
     * The rectangles in which `frame` differs from the frame before, in device pixels, or null to paint all of it.
     * `key` names everything else that changes the picture.
     */
    next(frame, key, width, height, scale) {
      const before = last
      const { count } = frame
      const size = count * WORDS
      // The frame lies in memory that the next step writes over, so it is copied, into the array of two frames ago.
      const quads = spare.length >= size ? spare : new Uint32Array(size * 2)
      bytes(quads).set(bytes(frame.quads).subarray(0, size * 4))
      const rest = [bytes(frame.clips).slice(), bytes(frame.strokes).slice()]
      last = { key, count, quads, rest, runs: frame.runs }
      if (!before) return null
      spare = before.quads
      if (before.key !== key || !before.rest.every((old, i) => sameList(old, rest[i]))) return null

      const region = createRegion(width, height)
      const quad = (words) => {
        const floats = new Float32Array(words.buffer)
        return (i) => {
          if (reaches(words, i)) return false
          const r = i * WORDS + QUAD.rect / 4
          return region.add(floats[r], floats[r + 1], floats[r + 2], floats[r + 3], scale)
        }
      }
      const old = before.quads
      const sameQuad = (i, j) => {
        for (let k = 0, a = i * WORDS, b = j * WORDS; k < WORDS; k++) if (old[a + k] !== quads[b + k]) return false
        return true
      }
      if (!compare(before.count, count, sameQuad, quad(old), quad(quads))) return null
      const run = (runs) => (i) => region.add(runs[i].x, runs[i].y, runs[i].w, runs[i].h, scale)
      const sameText = (i, j) => sameRun(before.runs[i], frame.runs[j])
      if (!compare(before.runs.length, frame.runs.length, sameText, run(before.runs), run(frame.runs))) return null
      return region.rects
    },
    /** The last frame with only the quads and text runs that touch `rect`. */
    inside(frame, rect, scale) {
      const [left, top, right, bottom] = rect.map((v) => v / scale)
      const { quads, count } = last
      const floats = new Float32Array(quads.buffer)
      const some = []
      for (let i = 0; i < count; i++) {
        const r = i * WORDS + QUAD.rect / 4
        const x = floats[r], y = floats[r + 1]
        if ((x < right && y < bottom && x + floats[r + 2] > left && y + floats[r + 3] > top) || reaches(quads, i)) some.push(i)
      }
      const kept = new Uint32Array(some.length * WORDS)
      some.forEach((i, at) => {
        for (let k = 0; k < WORDS; k++) kept[at * WORDS + k] = quads[i * WORDS + k]
      })
      const runs = frame.runs.filter((r) => r.x < right && r.y < bottom && r.x + r.w > left && r.y + r.h > top)
      return { ...frame, quads: new Uint8Array(kept.buffer), count: some.length, runs }
    },
  }
}
