// The layers of loopers on the page's side: what the engine has no room for, and what becomes a clip of its own.
import { alloc, lend } from './wasm.js'

/** Frames of a page and its numbers, left and right in turn, as in fx/looper.blood. */
const PAGE = 1024
const WORDS = 2 * PAGE
// Pages that move in one block. A layer takes one every eight blocks, so this is ahead of it, and Undo soon has what it needs.
const MOVES = 8

/** Keeps pages of layers for the engine, in the audio thread, so that they are back within a few blocks. */
export function createLoopLayers({ x, handle }) {
  // The pages of each looper by their key.
  const kept = new Map()
  // Pages to use again, so that nothing has to be made anew while the sound runs.
  const unused = []
  const place = alloc(x, 8)
  const sound = alloc(x, 4 * WORDS)
  const asked = () => new Uint32Array(x.memory.buffer, place, 2)
  const lent = () => new Float32Array(x.memory.buffer, sound, WORDS)

  function take() {
    if (!x.bl_loop_out(handle, place, 2, sound, WORDS)) return false
    const [device, key] = asked()
    if (!kept.has(device)) kept.set(device, new Map())
    const pages = kept.get(device)
    const page = pages.get(key) ?? unused.pop() ?? new Float32Array(WORDS)
    page.set(lent())
    pages.set(key, page)
    return true
  }

  function bring() {
    if (!x.bl_loop_wants(handle, place, 2)) return false
    const [device, key] = asked()
    const page = kept.get(device)?.get(key)
    // Without it the engine forgets that layer.
    if (!page) return x.bl_loop_in(handle, device, key, 0, 0)
    lent().set(page)
    if (!x.bl_loop_in(handle, device, key, sound, WORDS)) return false
    kept.get(device).delete(key)
    unused.push(page)
    return true
  }

  return {
    /** Moves pages after a block. */
    turn() {
      for (let i = 0; i < MOVES; i++) {
        const out = take()
        if (!bring() && !out) return
      }
    },

    /** Lets go of the pages of loops that are gone. `loops` is what `bl_loops` says. */
    tidy(loops) {
      if (!kept.size) return
      const there = new Set()
      for (let i = 0; i < loops.length; i += 6) if (loops[i + 1] % 5 > 1) there.add(loops[i])
      for (const device of kept.keys()) if (!there.has(device)) kept.delete(device)
      if (!kept.size) unused.length = 0
    },

    /** How many pages are here. */
    size: () => [...kept.values()].reduce((sum, pages) => sum + pages.size, 0),

    /**
     * A few parts of a loop with its layers: `{ frames, layers, edits, half, backwards, parts }`. Each part has the page of now and those
     * from before each layer, null where that is the same. Null while there is nothing to read.
     */
    read(device, from, count) {
      const out = new Float64Array(5)
      const good = lend(x, [out], (ptr, length) => {
        const good = x.bl_loop_layers(handle, device, ptr, length)
        out.set(new Float64Array(x.memory.buffer, ptr, length))
        return good
      })
      if (!good) return null
      const [frames, layers, edits, half, backwards] = out
      const parts = []
      for (let part = from; part < Math.min(from + count, Math.ceil(frames / PAGE)); part++) {
        const pages = []
        for (let back = 0; back <= layers; back++) {
          const code = x.bl_loop_page(handle, device, back, part, sound, WORDS) >>> 0
          const page = code > 2 ? kept.get(device)?.get(code - 3) : code === 2 ? lent() : null
          if (!code || page === undefined) return null
          pages.push(page?.slice() ?? null)
        }
        parts.push(pages)
      }
      return { frames, layers, edits, half: !!half, backwards: !!backwards, parts }
    },
  }
}

/** The recording and each layer by itself, the oldest first, as lists of a left and a right channel. `parts` are all of `read`. */
export function apart({ frames, layers, half, backwards, parts }) {
  const sounds = Array.from({ length: layers + 1 }, () => [new Float32Array(frames), new Float32Array(frames)])
  parts.forEach((pages, part) => {
    let later = pages[0]
    for (let back = 0; back <= layers; back++) {
      const before = back < layers ? pages[back + 1] : null
      const last = back === layers
      // A layer that did not touch this part stays silent there.
      if (!last && !before) continue
      const [left, right] = sounds[layers - back]
      for (let i = 0, at = part * PAGE; i < PAGE && at < frames; i++, at++) {
        left[at] = later[2 * i] - (last ? 0 : before[2 * i])
        right[at] = later[2 * i + 1] - (last ? 0 : before[2 * i + 1])
      }
      if (before) later = before
    }
  })
  return half || backwards ? sounds.map((channels) => channels.map((data) => asPlayed(data, half, backwards))) : sounds
}

// The same places as `Device.read_loop` in fx/looper.blood, which plays halves of frames as Hermite curves.
function asPlayed(data, half, backwards) {
  const n = data.length
  const count = half ? 2 * n : n
  const step = half ? 1 : 2
  const out = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const place = backwards ? (4 * n - 2 - i * step) % (2 * n) : i * step
    const b = place >> 1
    out[i] = place % 2 ? (9 * (data[b] + data[(b + 1) % n]) - data[(b + n - 1) % n] - data[(b + 2) % n]) / 16 : data[b]
  }
  return out
}
