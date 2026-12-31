// The "Clean up…" tool of a clip: `cleanClip` repairs the part of a recording that a clip plays, and its worker.
import { CHUNK, alloc, instantiate, lend } from './wasm.js'
import { fetchPart } from './late.js'

/** In the order `repair_start` numbers them, with what to say if there is nothing to repair. */
const KINDS = {
  noise: 'No steady noise was found in this clip. Drag over a place that holds only the noise, or remove hum first if there is any',
  hum: 'No mains hum was found in this clip',
  clicks: 'No clicks were found in this clip',
  pauses: 'Nothing in this clip is quiet enough. More strength also silences louder pauses',
  room: 'This clip cannot be checked for room reflections',
  clipped: 'No clipped peaks were found in this clip',
}
const STEP = 65536

/** Says that there is nothing to repair, so that the work on several clips can go on without this one. */
const nothingHere = (message) => Object.assign(Error(message), { nothing: true })

function readInfo(x, handle) {
  const ptr = alloc(x, 24)
  try {
    if (x.repair_info(handle, ptr, 3) !== 3) return null
    const [repaired, longFlat, gainDb] = new Float64Array(x.memory.buffer, ptr, 3)
    return { repaired, longFlat, gainDb }
  } finally {
    x.blood_free(ptr, 24)
  }
}

function longFlatError(longFlat) {
  const stretch = longFlat === 1 ? '1 long flat stretch was' : `${longFlat} long flat stretches were`
  return `No short clipped peaks were found. ${stretch} left alone`
}

function clipMessage({ repaired, longFlat, gainDb }) {
  const parts = [`Repaired ${repaired} clipped ${repaired === 1 ? 'peak' : 'peaks'}`]
  if (longFlat > 0) parts.push(`${longFlat} long flat ${longFlat === 1 ? 'stretch' : 'stretches'} left alone`)
  if (gainDb < 0) parts.push(`level lowered by ${Math.abs(gainDb).toFixed(1)} dB`)
  return parts.join('. ') + '.'
}

/**
 * Repairs `{ settings, rate, channels, offset, dur }`, with times in seconds. `settings` holds the `kind`, the `amount` from 0
 * to 1 and, for noise, the place to learn it from: `from` and `to` in seconds of the clip, equal to search for one. The
 * result holds only the part the clip plays and lasts as long. It is written over `channels`, so that a long recording fits.
 */
export function cleanClip(x, { settings, rate, channels, offset, dur }, progress = () => {}) {
  const { kind, amount, from, to } = settings
  const marked = kind === 'noise' && to > from
  const nothing = marked ? 'The marked place is silent. Drag over a place that holds only the noise' : KINDS[kind]
  const first = Math.round(offset * rate)
  // A frame more rather than less, without one for a rounding error.
  const last = Math.min(channels[0].length, first + Math.ceil(dur * rate - 1e-6))
  const input = channels.map((data) => data.subarray(first, last))
  const frames = last - first
  const frame = (seconds) => Math.min(frames, Math.max(0, Math.round(seconds * rate)))
  const handle = nothing && x.repair_new(rate, input.length === 2, frames)
  if (!handle) throw Error('This clip cannot be cleaned up')
  const none = new Float32Array(0)
  const ptrs = []
  try {
    for (let at = 0; at < frames; at += CHUNK) {
      const [left, right = none] = input.map((data) => data.subarray(at, at + CHUNK))
      if (!lend(x, [left, right], (l, n, r, m) => x.repair_feed(handle, l, n, r, m))) throw Error('This clip cannot be cleaned up')
    }
    if (!x.repair_start(handle, Object.keys(KINDS).indexOf(kind), amount, frame(from), frame(to))) {
      const info = kind === 'clipped' && readInfo(x, handle)
      if (info && info.repaired === 0 && info.longFlat > 0) throw nothingHere(longFlatError(info.longFlat))
      throw marked || kind === 'room' ? Error(nothing) : nothingHere(nothing)
    }
    for (let done = 0; done < 1; ) {
      done = x.repair_step(handle, STEP)
      if (done < 0) throw Error('This clip could not be cleaned up')
      progress(done)
    }
    const info = kind === 'clipped' ? readInfo(x, handle) : null
    if (info && info.repaired === 0 && info.longFlat > 0) throw nothingHere(longFlatError(info.longFlat))
    let changed = false
    for (const _ of input) ptrs.push(alloc(x, CHUNK * 4))
    for (let at = 0; at < frames; at += CHUNK) {
      const n = Math.min(CHUNK, frames - at)
      if (!x.repair_read(handle, at, ptrs[0], n, ptrs[1] ?? 0, ptrs[1] ? n : 0)) throw Error('This clip could not be cleaned up')
      for (const [c, data] of input.entries()) {
        const part = new Float32Array(x.memory.buffer, ptrs[c], n)
        changed ||= part.some((v, i) => v !== data[at + i])
        data.set(part, at)
      }
    }
    if (!changed && kind !== 'room') throw marked ? Error(nothing) : nothingHere(nothing)
    // A clip that plays the whole recording needs no other copy of it.
    const result = { channels: input.map((data) => data.byteLength === data.buffer.byteLength ? data : data.slice()), offset: 0, dur: Math.min(dur, frames / rate) }
    if (info) {
      result.info = info
      result.message = clipMessage(info)
    }
    return result
  } finally {
    for (const ptr of ptrs) x.blood_free(ptr, CHUNK * 4)
    x.repair_close(handle)
  }
}

/**
 * Finds `[start, end, ...]` sound frame pairs in `{ rate, left, right, threshold, gap, padding }`.
 * Empty means silence. Audio that cannot be read is an error.
 */
export function findSound(x, { rate, left, right, threshold, gap = 0, padding = 0 }) {
  if (!left?.length || !(rate >= 8000 && rate <= 192000) || !(threshold >= 0 && Number.isFinite(threshold))) throw Error('This clip cannot be read')
  const frames = left.length
  const stereo = Boolean(right && right.length === frames)
  const none = new Float32Array(0)
  const handle = x.repair_new(rate, stereo, frames)
  if (!handle) throw Error('This clip cannot be read')
  let ptr = 0
  let bytes = 0
  try {
    for (let at = 0; at < frames; at += CHUNK) {
      const l = left.subarray(at, at + CHUNK)
      const r = stereo ? right.subarray(at, at + CHUNK) : none
      if (!lend(x, [l, r], (lp, ln, rp, rn) => x.repair_feed(handle, lp, ln, rp, rn))) throw Error('This clip cannot be read')
    }
    const safeGap = Math.max(0, Math.round(Number(gap) || 0)) >>> 0
    const safePad = Math.max(0, Math.round(Number(padding) || 0)) >>> 0
    const needed = x.repair_sound(handle, threshold, safeGap, safePad, 0, 0) >>> 0
    if (!needed) return new Uint32Array(0)
    bytes = needed * 4
    ptr = alloc(x, bytes)
    const count = Math.min(needed, x.repair_sound(handle, threshold, safeGap, safePad, ptr, needed) >>> 0)
    return new Uint32Array(x.memory.buffer, ptr, count).slice()
  } finally {
    if (ptr) x.blood_free(ptr, bytes)
    x.repair_close(handle)
  }
}

let cachedModule = null

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  onmessage = async ({ data }) => {
    try {
      if (!cachedModule) {
        const response = await fetchPart(new URL('./repair.wasm', import.meta.url))
        if (!response.ok) throw Error(`repair.wasm could not be loaded (${response.status})`)
        cachedModule = new WebAssembly.Module(await response.arrayBuffer())
      }
      const x = instantiate(cachedModule)
      if (data?.type === 'sound') {
        const spans = findSound(x, data)
        postMessage({ type: 'sound', id: data.id, spans }, [spans.buffer])
        return
      }
      const result = cleanClip(x, data, (progress) => postMessage({ progress }))
      postMessage(result, result.channels.map((c) => c.buffer))
    } catch (error) {
      if (data?.type === 'sound') {
        const spans = new Uint32Array(0)
        postMessage({ type: 'sound', id: data.id, spans, error: error.message }, [spans.buffer])
      } else {
        postMessage({ error: error.message, nothing: error.nothing })
      }
    }
  }
}
