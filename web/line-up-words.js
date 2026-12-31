// "Match the timing…": `createLineUpWords` on the page, and its worker, which compares each double with the lead with
// align.wasm and then moves its words with stretch.wasm. The comparison is kept while only "How close" changes.
import { VOICE, join, openStretch } from './stretch-loop.js'
import { clipTime } from './harmonies.js'
import { breathe, instantiate, lend, pull } from './wasm.js'
import { fetchPart, workerFault } from './late.js'

const NONE = new Float32Array(0)
/** Seconds of the blend between a word and the pause beside it, and where a pause is cut. */
const BLEND = 0.01
/** Seconds that a clip needs to begin with a sound that lay at its edge. */
const EDGE = 0.003
/** Points of the way that lie closer together than this, in seconds, are one. */
const NEAR = 0.005

/**
 * Compares a double with a lead. Both are `{ rate, channels, times }` with the part that the clip plays and pairs of a second of the
 * song and one of the clip; `room` has the limit and the free seconds before and after the double. Returns what
 * `align_words` writes, or nothing if one of them is silent.
 */
export function compareWords(x, lead, double, room) {
  const side = ({ channels: [left, right = NONE], rate, times }) => [left, right, rate, Float64Array.from(times)]
  const [left, right, rate, times] = side(lead)
  const [left2, right2, rate2, times2] = side(double)
  return lend(x, [left, right, times, left2, right2, times2, Float64Array.from(room)], (l, ln, r, rn, t, tn, l2, ln2, r2, rn2, t2, tn2, m, mn) => {
    const run = (ptr, n) => x.align_words(l, ln, r, rn, rate, t, tn, l2, ln2, r2, rn2, rate2, t2, tn2, m, mn, ptr, n)
    // It says how many numbers there are before it does the work, and 0 afterwards if one of the two is silent.
    const count = run(0, 0) >>> 0
    return count ? pull(x, Float64Array, run, count) : new Float64Array(0)
  })
}

/**
 * The way to play a double, as rows of `{ from, to, kind }`: a second of its clip, the one it goes to and what begins there (0 sung, 1 a
 * pause, 2 something else). `furthest` is how many seconds of the song the word that moves most does.
 */
export function wordsWay(x, found, amount, times) {
  const [first, last] = [times[0], times.at(-2)]
  const words = lend(x, [found], (ptr, n) => pull(x, Float64Array, (out, room) => x.align_words_way(ptr, n, amount, first, last, out, room)))
  const rows = []
  let furthest = 0
  for (let i = 0; i < words.length; i += 3) {
    const [from, to, kind] = words.subarray(i, i + 3)
    if (kind === 0) furthest = Math.max(furthest, Math.abs(to - from))
    rows.push({ from: clipTime(times, from), to: clipTime(times, to), kind })
  }
  return { rows, furthest }
}

// Adds `count` frames of `data` from `at` to `out` from `to`, blended in over the first `rise` and out over the last `fall`.
function mix(out, data, at, count, to, rise, fall) {
  out.forEach((side, s) => {
    for (let i = 0; i < count; i++) {
      const frame = to + i
      if (frame < 0 || frame >= side.length) continue
      const level = Math.min(1, rise ? (i + 0.5) / rise : 1, fall ? (count - i - 0.5) / fall : 1)
      side[frame] += level * (data[s][at + i] ?? 0)
    }
  })
}

/**
 * Plays a double along its way. What is sung is stretched with its pitch kept. A pause keeps its own speed: a longer one gets
 * silence in its middle and a shorter one loses its middle, so that no room noise is drawn out. Returns the channels, and the seconds that they
 * begin `before` the clip and end `after` it.
 */
export function moveWords(module, { rate, channels }, rows) {
  const frame = (second) => Math.round(second * rate)
  const last = rows.at(-1)
  const begin = Math.min(0, frame(rows[0].to))
  const end = Math.max(channels[0].length, frame(last.to))
  // One frame more, so that a rounding error does not put the end of the clip behind it.
  const out = channels.map(() => new Float32Array(end - begin + 1))
  const add = (data, at, count, to, rise, fall) => mix(out, data, at, count, to - begin, rise, fall)
  // Neighbouring rows of one kind belong together. What stays is part of the word around it.
  const parts = []
  for (let i = 0; i < rows.length - 1; i++) {
    const pause = rows[i].kind === 1
    if (parts.at(-1)?.pause !== pause) parts.push({ pause, rows: [rows[i]] })
    parts.at(-1).rows.push(rows[i + 1])
  }
  for (const part of parts) {
    const [a, b] = [part.rows[0], part.rows.at(-1)]
    Object.assign(part, { a: frame(a.from), b: Math.min(channels[0].length, frame(b.from)), to: frame(a.to), end: frame(b.to) })
    // Half of the blend at each cut of a pause, however short it is.
    part.blend = Math.max(0, Math.min(frame(BLEND), Math.floor((part.b - part.a) / 4), Math.floor((part.end - part.to) / 4)))
  }
  parts.forEach((part, i) => {
    const { a, b, to } = part
    if (b <= a) return
    // At the ends of the clip, a word that has moved begins or ends in silence.
    const edge = (gone) => gone ? frame(EDGE) : 0
    if (part.pause) {
      const [rise, fall] = [i ? part.blend : 0, i < parts.length - 1 ? part.blend : 0]
      const [long, wanted] = [b - a, part.end - to]
      if (long === wanted) return add(channels, a, long, to, rise, fall)
      const cut = part.blend
      // The two halves meet in a blend, or go down to the silence between them.
      const half = wanted < long ? Math.min(long, Math.floor((wanted + cut) / 2)) : Math.floor(long / 2)
      const rest = wanted < long ? wanted + cut - half : long - half
      add(channels, a, half, to, rise, cut)
      return add(channels, b - rest, rest, part.end - rest, cut, fall)
    }
    // A little of the pauses on both sides goes along, for the blend.
    const [early, late] = [parts[i - 1]?.blend ?? 0, parts[i + 1]?.blend ?? 0]
    const pairs = part.rows.map(({ from, to: at }) => [Math.min(b, frame(from)) - a + early, frame(at) - to + early])
    const [count, wanted] = [b - a + early + late, pairs.at(-1)[1] + late]
    const input = channels.map((data) => data.subarray(a - early, b + late))
    let sung = input
    if (pairs.some(([from, at]) => Math.abs(at - from) > 1)) {
      const map = [[0, 0]]
      for (const pair of [...pairs, [count, wanted]]) if (pair[0] - map.at(-1)[0] >= frame(NEAR) && count - pair[0] >= frame(NEAR)) map.push(pair)
      map.push([count, wanted])
      const change = { mode: VOICE, semitones: 0, speed: 1, map: map.flatMap(([from, at]) => [from / rate, at / rate]) }
      sung = join([openStretch({ module, change, rate, sides: input.length, frames: count })(input)], input.length)
    }
    add(sung, 0, sung[0].length, to - early, early || edge(!i && to - begin > 1), late || edge(i === parts.length - 1 && end - part.end > 1))
  })
  return { rate, channels: out, before: (0 - begin) / rate, after: (end - channels[0].length) / rate }
}

/** Where a second of the clip goes on its way. Beside a word it keeps its distance to that, as the sound of a pause does in `moveWords`. */
export function placeOf(rows, second) {
  let i = Math.max(0, Math.min(rows.length - 2, rows.findLastIndex(({ from }) => from <= second)))
  let end = i + 1
  if (rows[i].kind === 1) {
    while (rows[i - 1]?.kind === 1) i--
    while (rows[end].kind === 1 && end < rows.length - 1) end++
    const [a, b] = [rows[i], rows[end]]
    const half = Math.min(b.from - a.from, b.to - a.to) / 2
    return second - a.from < b.from - second ? a.to + Math.min(half, second - a.from) : b.to - Math.min(half, b.from - second)
  }
  const [a, b] = [rows[i], rows[end]]
  return b.from > a.from ? a.to + (b.to - a.to) * (second - a.from) / (b.from - a.from) : a.to
}

/** One double in time with the lead: its recording, or none if nothing moves, and what `app_words_found` takes. `points` are those of its level line. */
export function matchDouble({ align, stretch }, double, { amount, found, points = [] }) {
  const { rows, furthest } = found.length ? wordsWay(align, found, amount, double.times) : { rows: [], furthest: 0 }
  const others = []
  for (let i = 0; i < rows.length - 1; i++) {
    if (rows[i].kind !== 2) continue
    // Rows of one place follow each other.
    if (others.at(-1) === rows[i].from) others.pop()
    else others.push(rows[i].from)
    others.push(rows[i + 1].from)
  }
  // Less than a millisecond is no difference.
  if (furthest < 0.001) return { numbers: [0, 0, 0, ...points, ...others] }
  const made = moveWords(stretch, double, rows)
  const placed = points.map((second) => Math.max(0, placeOf(rows, second) + made.before))
  return { channels: made.channels, numbers: [made.before, made.after, furthest, ...placed, ...others] }
}

/**
 * The clips of a lead as one, in the order of the song. A gap becomes silence, of which only a second is kept. Where two overlap, the
 * earlier one plays to its end.
 */
export function joinLead(clips) {
  if (clips.length === 1) return clips[0]
  const { rate } = clips[0]
  const parts = []
  const times = []
  let frames = 0
  const silence = (count) => { parts.push(new Float32Array(count)); frames += count }
  for (const clip of clips) {
    const before = times.at(-2)
    let from = clip.times[0]
    let skip = 0
    if (before !== undefined && from > before + 0.001) {
      const half = Math.round(Math.min(0.5, (from - before) / 2) * rate)
      silence(half)
      if (from - before > 1) times.push(before + half / rate, frames / rate, from - half / rate, frames / rate + 0.001)
      silence(half + 1 + Math.ceil(0.001 * rate))
    } else if (before !== undefined) {
      from = before
      // The place in the clip where the one before it ends.
      const k = clip.times.findIndex((t, i) => i % 2 === 0 && t > from)
      if (k < 0) continue
      if (k) {
        const [t, at, next, there] = clip.times.slice(k - 2, k + 2)
        skip = at + (there - at) * (from - t) / (next - t)
      }
    }
    const start = frames / rate
    const [left, right = left] = clip.channels
    const first = skip * clip.rate
    const step = clip.rate / rate
    const part = Float32Array.from({ length: Math.max(1, Math.floor((left.length - first) / step)) }, (_, i) => {
      const at = first + i * step
      const k = Math.floor(at)
      const mix = (n) => ((left[n] ?? 0) + (right[n] ?? 0)) / 2
      return mix(k) + (at - k) * (mix(k + 1) - mix(k))
    })
    parts.push(part)
    frames += part.length
    if (from !== before) times.push(from, start)
    for (let i = 0; i < clip.times.length; i += 2) if (clip.times[i] > (from === before ? from + 0.0015 : from)) times.push(clip.times[i], start + clip.times[i + 1] - skip)
  }
  const all = new Float32Array(frames)
  let at = 0
  for (const part of parts) { all.set(part, at); at += part.length }
  return { rate, times, channels: [all] }
}

/** Makes the doubles that the panel asks for. A new request or `stop` drops the one before. */
export function createLineUpWords({ ui, store, importSample, report }) {
  let current
  // The worker with the clips it holds, kept while the panel is open.
  let open

  function stop() {
    current = undefined
    open?.worker.terminate()
    open = undefined
  }

  function tell(progress, ids = []) {
    const { exports: x, handle, wake } = ui()
    const taken = lend(x, [Uint32Array.from(ids)], (ptr, n) => x.app_words(handle, progress, ptr, n))
    wake()
    return !!taken
  }

  function fail(job, error) {
    if (job !== current) return
    stop()
    tell(-1)
    report(error.message)
  }

  async function read({ clip, times }) {
    const { exports: x, handle } = ui()
    const [sample, offset, dur] = pull(x, Float64Array, (ptr, n) => x.app_clip_source(handle, clip, ptr, n))
    const audio = sample && await store.sample(sample)
    if (!audio) throw Error('The recording for one of the clips is missing.')
    const from = Math.round(offset * audio.rate)
    // A frame more rather than less, without one for a rounding error.
    return { rate: audio.rate, times, channels: audio.channels.map((data) => data.slice(from, from + Math.ceil(dur * audio.rate - 1e-6))) }
  }

  async function openClips(job, { lead, doubles }) {
    // The clips do not change while the panel is open, but another may lead.
    const key = JSON.stringify([lead, doubles])
    if (open?.key === key) return
    open?.worker.terminate()
    open = undefined
    const clips = await Promise.all([...lead, ...doubles].map(read))
    if (job !== current) return
    clips.unshift(joinLead(clips.splice(0, lead.length)))
    const worker = new Worker(new URL(import.meta.url), { type: 'module' })
    open = { key, worker, rates: clips.slice(1).map(({ rate }) => rate) }
    worker.onerror = (event) => current && fail(current, Error(workerFault(event)))
    worker.onmessage = ({ data }) => {
      const now = current
      if (now?.id !== data.id) return
      if (data.error) fail(now, Error(data.error))
      else if (data.made) place(now, data.made).catch((error) => fail(now, error))
      else tell(0.95 * data.progress)
    }
    worker.postMessage({ clips }, clips.flatMap(({ channels }) => channels.map((data) => data.buffer)))
  }

  async function place(job, made) {
    const { exports: x, handle } = ui()
    const { rates } = open
    const ids = []
    let taken = false
    try {
      for (const [i, { channels }] of made.entries()) {
        ids.push(channels ? await importSample(job.request.doubles[i].name, { rate: rates[i], channels }) : 0)
        if (job !== current) return
      }
      taken = made.every(({ numbers }, i) => lend(x, [Float64Array.from(numbers)], (ptr, n) => x.app_words_found(handle, i, ptr, n))) && tell(1, ids)
      if (taken) made.forEach(({ channels }, i) => channels && store.putSample(ids[i], { rate: rates[i], channels }))
    } finally {
      if (!taken) for (const id of ids) if (id) x.app_import_cancel(handle, id)
    }
  }

  async function start() {
    const { exports: x, handle } = ui()
    const bytes = pull(x, Uint8Array, (ptr, n) => x.app_words_request(handle, ptr, n))
    if (!bytes.length) return stop()
    const request = JSON.parse(new TextDecoder().decode(bytes))
    const job = current = { id: (current?.id ?? 0) + 1, request }
    try {
      await openClips(job, request)
      if (job !== current) return
      const { limit, amount, doubles } = request
      open.worker.postMessage({ id: job.id, limit, amount, rooms: doubles.map(({ before, after }) => [limit, before, after]), points: doubles.map(({ points }) => points) })
    } catch (error) {
      fail(job, error)
    }
  }

  return { start, stop }
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  const module = async (name) => {
    const response = await fetchPart(new URL(`./${name}.wasm`, import.meta.url))
    if (!response.ok) throw Error(`${name}.wasm could not be loaded (${response.status}).`)
    return new WebAssembly.Module(await response.arrayBuffer())
  }
  let clips
  let tools
  let latest
  let before
  // What was found with one limit.
  let known

  async function make({ id, limit, amount, rooms, points }) {
    tools ??= { align: instantiate(await module('align')), stretch: await module('stretch') }
    if (known?.limit !== limit) known = { limit, found: [] }
    const [lead, ...doubles] = clips
    const made = []
    for (const [i, double] of doubles.entries()) {
      // Lets a newer request in.
      await breathe()
      if (id !== latest) return
      known.found[i] ??= compareWords(tools.align, lead, double, rooms[i])
      postMessage({ id, progress: (i + 0.5) / doubles.length })
      made.push(matchDouble(tools, double, { amount, found: known.found[i], points: points[i] }))
      postMessage({ id, progress: (i + 1) / doubles.length })
    }
    postMessage({ id, made }, made.flatMap(({ channels = [] }) => channels.map((data) => data.buffer)))
  }

  onmessage = ({ data }) => {
    if (data.clips) {
      clips = data.clips
      return
    }
    latest = data.id
    // One after another, because a later one uses what an earlier one has found.
    before = Promise.resolve(before).then(() => make(data)).catch((error) => postMessage({ id: data.id, error: error.message }))
  }
}
