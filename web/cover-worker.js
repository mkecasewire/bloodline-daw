// The "Cover a word…" tool of a clip: `coverClip` lays silence, a tone or something else over places, and its worker.
import { alloc, instantiate, lend } from './wasm.js'
import { fetchPart } from './late.js'

const NONE = new Float32Array(0)
const MUSIC = 4
// What the dull version needs to hear before a place, and the splitting on both sides of it, in seconds.
const BEFORE = 0.25
const AROUND = 8
const REFUSED = 'This place could not be covered'

/**
 * Covers `settings.places` in the part of a recording that `offset` and `dur` give, in seconds. Each place has `from` and `to` in
 * seconds of that part, `way` as in `edits_cover`, and `fresh` if its borders are still to be moved to quiet places. The result
 * holds only that part. `notes` has the borders of all places, for `app_cover_found`. `listen` is only needed for the music alone.
 */
export function coverClip(edits, listen, { settings, rate, channels, offset, dur }, progress = () => {}) {
  const { places } = settings
  const first = Math.round(offset * rate)
  const last = Math.min(channels[0].length, first + Math.ceil(dur * rate - 1e-6))
  const made = channels.map((data) => data.slice(first, last))
  const within = (frame) => Math.min(last, Math.max(first, frame))
  const notes = []
  for (const [i, { from, to, way, fresh }] of places.entries()) {
    let [start, end] = [from, to].map((t) => within(first + Math.round(t * rate)))
    if (fresh) [start, end] = quiet(edits, rate, channels.map((data) => data.subarray(first, last)), start - first, end - first).map((x) => x + first)
    notes.push((start - first) / rate, (end - first) / rate)
    const low = Math.max(0, start - Math.round((way === MUSIC ? AROUND : BEFORE) * rate))
    const high = way === MUSIC ? Math.min(channels[0].length, end + Math.round(AROUND * rate)) : end
    const heard = channels.map((data) => data.subarray(low, high))
    const source = way === MUSIC ? withoutVoice(listen, rate, heard, (p) => progress((i + p) / (places.length + 1))) : heard
    cover(edits, way, rate, source.map((data) => data.subarray(0, end - low)), start - low, made, start - first)
    progress((i + 1) / (places.length + 1))
  }
  return { channels: made, offset: 0, dur: Math.min(dur, (last - first) / rate), notes: Float64Array.from(notes) }
}

function quiet(x, rate, [left, right = NONE], from, to) {
  // Only what lies near is read.
  const low = Math.max(0, from - rate)
  const near = [left, right].map((data) => data.subarray(low, to + rate))
  const out = alloc(x, 16)
  try {
    if (!lend(x, near, (l, n, r, m) => x.edits_quiet(rate, l, n, r, m, from - low, to - low, out, 2))) throw Error(REFUSED)
    return Array.from(new Float64Array(x.memory.buffer, out, 2), (v) => v + low)
  } finally {
    x.blood_free(out, 16)
  }
}

// The place begins at frame `from` of `source`, ends with it, and lies at `at` in `made`.
function cover(x, way, rate, source, from, made, at) {
  const count = source[0].length - from
  // Before the place `made` may begin later than the source, and only the place itself is taken back.
  const now = source.map((data, c) => {
    const whole = data.slice()
    whole.set(made[c].subarray(at, at + count), from)
    return whole
  })
  const [left, right = NONE] = source
  const [outLeft, outRight = NONE] = now
  lend(x, [left, right, outLeft, outRight], (l, n, r, m, a, an, b, bn) => {
    if (!x.edits_cover(way, rate, l, n, r, m, from, from + count, a, an, b, bn)) throw Error(REFUSED)
    for (const [c, data] of made.entries()) data.set(new Float32Array(x.memory.buffer, (c ? b : a) + from * 4, count), at)
  })
}

/**
 * The music under a voice that a stereo mix has in its middle: its sides, and of the middle only the bass. Taking the middle out
 * twice leaves less of the voice. The voice part of "Drums, bass, voice, rest" would leave most of it in the rest.
 */
export function withoutVoice(x, rate, channels, progress = () => {}) {
  if (channels.length !== 2) throw Error('The music alone needs a stereo recording with the voice in its middle')
  const bass = split(x, 3, 1, rate, channels, (p) => progress(0.5 * p))
  const once = split(x, 1, 1, rate, channels, (p) => progress(0.5 + 0.25 * p))
  const sides = split(x, 1, 1, rate, once, (p) => progress(0.75 + 0.25 * p))
  return sides.map((data) => data.map((v, i) => v + (bass[0][i] + bass[1][i]) / 2))
}

// One part of what `parts_open` makes of a stereo recording.
function split(x, method, part, rate, channels, progress) {
  const frames = channels[0].length
  const failed = () => Error('The voice could not be split from this recording')
  const handle = x.parts_open(method, rate, 2, frames)
  if (!handle) throw failed()
  const result = channels.map(() => new Float32Array(frames))
  try {
    for (let at = 0; at < frames;) {
      const start = x.parts_start(handle)
      const input = channels.map((data) => data.subarray(start, start + x.parts_length(handle)))
      const count = lend(x, input, (...args) => x.parts_feed(handle, ...args))
      if (!count || at + count > frames) throw failed()
      const ptr = alloc(x, count * 4)
      try {
        for (const [c, data] of result.entries()) {
          if (!x.parts_read(handle, part, c, ptr, count)) throw failed()
          data.set(new Float32Array(x.memory.buffer, ptr, count), at)
        }
      } finally {
        x.blood_free(ptr, count * 4)
      }
      at += count
      progress(at / frames)
    }
  } finally {
    x.parts_close(handle)
  }
  return result
}

async function load(name) {
  const response = await fetchPart(new URL(`./${name}.wasm`, import.meta.url))
  if (!response.ok) throw Error(`${name}.wasm could not be loaded (${response.status})`)
  return instantiate(new WebAssembly.Module(await response.arrayBuffer()))
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  onmessage = async ({ data }) => {
    try {
      const listen = data.settings.places.some(({ way }) => way === MUSIC) ? await load('listen') : null
      const result = coverClip(await load('edits'), listen, data, (progress) => postMessage({ progress }))
      postMessage(result, result.channels.map((c) => c.buffer))
    } catch (error) {
      postMessage({ error: error.message })
    }
  }
}
