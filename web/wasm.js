// Calling Blood's WebAssembly modules: memory, slices and the plan layout. Runs on every thread and in Node.
import { familiesIn, joinFamilies } from './families.js'

/** Frames per chunk when audio is copied to a module. */
export const CHUNK = 16384

const TRACK_WORDS = 6
const DEVICE_WORDS = 6
const SEND_WORDS = 4
const CLIP_WORDS = 9
const NOTE_WORDS = 4
const LANE_WORDS = 4
const POINT_WORDS = 2
// What a lane moves, by its first word: those of the launcher's cells, where 8 is the line over a cell and those above are what automation in a cell moves, and
// those whose times count from the start of a note.
const isCellLane = (what) => what === 4 || what === 7 || what >= 8
const NOTE_LANES = 6
const REPEATS = 2 ** 32
const CELL_WORDS = 13
const HEADER_WORDS = 20
const TUNING_WORDS = 128

export function alloc(x, bytes) {
  const ptr = x.blood_alloc(bytes, 16) >>> 0
  if (!ptr) throw Error('Out of memory')
  return ptr
}

/** Copies the arrays into wasm memory, calls `use(ptr, length, ptr, length, ...)` and frees them. */
export function lend(x, arrays, use) {
  const lent = []
  try {
    for (const data of arrays) {
      if (data.length) lent.push([alloc(x, data.byteLength), data])
      else lent.push([0, data])
    }
    // Views only after every allocation: growing the memory detaches earlier ones.
    for (const [ptr, data] of lent) if (ptr) new data.constructor(x.memory.buffer, ptr, data.length).set(data)
    return use(...lent.flatMap(([ptr, data]) => [ptr, data.length]))
  } finally {
    for (const [ptr, data] of lent) if (ptr) x.blood_free(ptr, data.byteLength)
  }
}

/**
 * Reads from an export that returns the length it needs and writes only if the slice is long enough. With a good `guess` of
 * the length, one call is enough.
 */
export function pull(x, Type, read, guess = 0) {
  if (guess) {
    const bytes = guess * Type.BYTES_PER_ELEMENT
    const ptr = alloc(x, bytes)
    try {
      const length = read(ptr, guess) >>> 0
      if (length <= guess) return new Type(x.memory.buffer, ptr, length).slice()
    } finally {
      x.blood_free(ptr, bytes)
    }
  }
  const need = read(0, 0) >>> 0
  if (!need) return new Type(0)
  const bytes = need * Type.BYTES_PER_ELEMENT
  const ptr = alloc(x, bytes)
  try {
    if (read(ptr, need) >>> 0 !== need) throw Error('The length changed while reading')
    return new Type(x.memory.buffer, ptr, need).slice()
  } finally {
    x.blood_free(ptr, bytes)
  }
}

/** Instantiates a module that has no imports and returns its exports. An engine gets the instruments that its bytes brought along. */
export function instantiate(module) {
  const x = new WebAssembly.Instance(module, {}).exports
  x.__wasm_call_ctors()
  const families = familiesIn(module)
  if (families) joinFamilies(x, families)
  return x
}

/** The same for `app.wasm` on the page, where Chrome starts a module above 8 MB only asynchronously. */
export async function instantiateLarge(module) {
  const { exports } = await WebAssembly.instantiate(module, {})
  exports.__wasm_call_ctors()
  return exports
}

/** Takes every pending request of the app, as `[effect, argument]` pairs. */
export function drainEffects(x, handle) {
  const effects = []
  for (let effect; (effect = x.app_effect(handle)); ) effects.push([effect, x.app_effect_arg(handle)])
  return effects
}

/** Splits audio into `{ at, parts }`, one view per channel in each part. */
export function* chunks(channels) {
  for (let at = 0; at < channels[0].length; at += CHUNK) {
    yield { at, parts: channels.map((data) => data.subarray(at, at + CHUNK)) }
  }
}

/** Header fields used by the page and the audio thread. */
export const planBpm = (plan) => plan[1]
export const planMaterial = (plan) => plan[13]
export const wholePlan = (plan) => plan[14] > 0

/** Built-in effect settings for a comparison away from the audio thread. Copy just the
 * settings so the worker never has to receive the song, notes or sample tables. */
export function planEffects(plan) {
  const effects = []
  const from = HEADER_WORDS + TRACK_WORDS * plan[8]
  const end = from + DEVICE_WORDS * plan[9]
  let offset = end
  for (let at = from; at < end; at += DEVICE_WORDS) {
    const count = plan[at + 4]
    // Role 1 is an instrument. Higher numbers than 1 describe sidechains.
    if (plan[at + 2] !== 1) {
      effects.push({ id: plan[at], kind: plan[at + 3], values: plan.slice(offset, offset + count) })
    }
    offset += count
  }
  return effects
}

function deviceSamplesAt(plan) {
  return HEADER_WORDS + plan[8] * TRACK_WORDS + plan[9] * DEVICE_WORDS + plan[10]
}

function clipsAt(plan) {
  return deviceSamplesAt(plan) + plan[11] + plan[12] * SEND_WORDS
}

/**
 * The plan with these tracks muted, for an export. Effects of the others still follow them, but may not let them through. Fails where a plugin on a group, a return or the main track was applied before,
 * because its sound already has them.
 */
export function withoutTracks(plan, ids) {
  const words = plan.slice()
  const count = plan[8]
  let some = false
  for (let i = 0; i < count; i++) {
    const at = HEADER_WORDS + i * TRACK_WORDS
    if (!ids.includes(plan[at]) || !plan[at + 3]) continue
    words[at + 3] = 0
    some = true
  }
  for (let i = 0, at = HEADER_WORDS + count * TRACK_WORDS; i < plan[9]; i++, at += DEVICE_WORDS) {
    const device = plan.subarray(at, at + DEVICE_WORDS)
    // Notes can't be let through, and what follows the chords of the song follows no track.
    const row = isPlayed(device) ? -1 : followedRow(device)
    if (row >= 0 && row < count && ids.includes(plan[HEADER_WORDS + row * TRACK_WORDS])) words[at + 2] = -plan[at + 2]
  }
  for (let i = 0, at = clipsAt(plan); some && i < plan[15]; i++, at += CLIP_WORDS) {
    // That of a marked group is left out as a whole.
    if (plan[at] < count && ids.includes(plan[HEADER_WORDS + plan[at] * TRACK_WORDS])) continue
    if (plan[at] === count || plan[HEADER_WORDS + plan[at] * TRACK_WORDS + 4]) {
      throw Error('A plugin on a group, a return or Main already has the tracks marked Listen first in its sound. Take the marks away to export.')
    }
  }
  return words
}

/** Where the tuning begins, which ends a plan of version 3. */
const tuningAt = (plan) => plan.length - (plan[0] === 3 ? TUNING_WORDS : 0)

/**
 * Where the changes of the tempo and signature begin, or in a song with cells what the launcher does by itself, with those
 * changes behind it. Only a tuning follows.
 */
export const changesAt = (plan) => tuningAt(plan) - Math.max(0, plan[14] - 1)

/** Where the cells of the clip launcher begin. */
const cellsAt = (plan) => changesAt(plan) - plan[19] * CELL_WORDS

/** The samples that cells play at the tempo of a row. The table has three counts, 7 numbers for a row, then 6 for what
 * follows a cell and 6 for each of these, the third being the sample. */
function pacedSamples(plan) {
  const at = changesAt(plan)
  if (!plan[19] || at === tuningAt(plan)) return []
  const from = at + 3 + plan[at] * 7 + plan[at + 1] * 6
  return Array.from({ length: plan[at + 2] }, (_, i) => plan[from + 6 * i + 2])
}

/** The ids of the samples that devices, clips and cells use, each once. */
export function planSamples(plan) {
  const at = deviceSamplesAt(plan)
  const ids = new Set(plan.subarray(at, at + plan[11]))
  ids.delete(0) // an empty slot
  for (let i = clipsAt(plan), endClip = i + plan[15] * CLIP_WORDS; i < endClip; i += CLIP_WORDS) ids.add(plan[i + 1])
  for (let i = cellsAt(plan); i < changesAt(plan); i += CELL_WORDS) if (plan[i + 2] && plan[i + 3]) ids.add(plan[i + 3]) // no Stop, no notes
  for (const id of pacedSamples(plan)) ids.add(id)
  return [...ids]
}

/** The samples of a whole plan that are heard within `seconds` from `at`, and those of devices, which may be heard at any time. */
export function samplesSoon(plan, at, seconds) {
  const first = deviceSamplesAt(plan)
  const ids = new Set(plan.subarray(first, first + plan[11]))
  ids.delete(0) // an empty slot
  for (let i = clipsAt(plan), k = 0; k < plan[15]; k++, i += CLIP_WORDS) if (plan[i + 2] < at + seconds && plan[i + 2] + plan[i + 4] > at) ids.add(plan[i + 1])
  return ids
}

/** Earliest old or new start when only clips moved. Any other change can affect the entire song. */
export function firstMovedClip(old, plan) {
  if (!old || old.length !== plan.length) return 0
  const start = clipsAt(plan) + 2
  const end = start + plan[15] * CLIP_WORDS
  let first = Infinity
  for (let i = 0; i < plan.length; i++) {
    if (old[i] === plan[i] || i === 13) continue // the material number follows the edit
    if (i < start || i >= end || (i - start) % CLIP_WORDS) return 0
    first = Math.min(first, old[i], plan[i])
  }
  return Number.isFinite(first) ? first : 0
}

/**
 * The samples of a whole plan, each with the places where clips play it, in seconds: `{ start, offset, dur, speed }`. Those
 * of devices and launcher cells have null, even when the timeline uses the same audio: they can start at any time
 * and need contiguous channels.
 */
export function planPlaces(plan) {
  const places = new Map(planSamples(plan).map((id) => [id, []]))
  const at = deviceSamplesAt(plan)
  for (const id of plan.subarray(at, at + plan[11])) if (id) places.set(id, null)
  for (let i = cellsAt(plan); i < changesAt(plan); i += CELL_WORDS) {
    if (plan[i + 2] && plan[i + 3]) places.set(plan[i + 3], null)
  }
  for (const id of pacedSamples(plan)) places.set(id, null)
  for (let i = clipsAt(plan), end = i + plan[15] * CLIP_WORDS; i < end; i += CLIP_WORDS) {
    places.get(plan[i + 1])?.push({ start: plan[i + 2], offset: plan[i + 3], dur: plan[i + 4], speed: plan[i + 8] })
  }
  return places
}

/** The same plan with other sample ids in its clips. */
export function renameClips(plan, name) {
  const words = plan.slice()
  for (let i = clipsAt(plan) + 1, k = 0; k < plan[15]; k++, i += CLIP_WORDS) words[i] = name(plan[i])
  return words
}

/** Where the notes begin. A short plan has none and no counts of them. */
const notesAt = (plan) => clipsAt(plan) + plan[15] * CLIP_WORDS + (wholePlan(plan) ? plan[8] : 0)

/** How many of the notes are on the first track. Those of a plugin's own track come first, before those of tracks it takes notes from. */
export const firstNotes = (plan) => (wholePlan(plan) && plan[8] ? plan[notesAt(plan) - plan[8]] : plan[16])

/** The notes of a whole plan, each as start and end in seconds, key and velocity. */
export function planNotes(plan) {
  const from = notesAt(plan)
  return Array.from({ length: plan[16] }, (_, i) => plan.subarray(from + i * NOTE_WORDS, from + (i + 1) * NOTE_WORDS))
}

/** Whether a clip or note covers this position, in seconds. */
export function planActiveAt(plan, position) {
  for (let i = clipsAt(plan), end = i + plan[15] * CLIP_WORDS; i < end; i += CLIP_WORDS) {
    if (plan[i + 2] <= position && position < plan[i + 2] + plan[i + 4]) return true
  }
  for (let i = notesAt(plan), end = i + plan[16] * NOTE_WORDS; i < end; i += NOTE_WORDS) {
    if (plan[i] <= position && position < plan[i + 1]) return true
  }
  return false
}

/** Seconds from 0 to the end of the last clip or note. */
export function planSeconds(plan) {
  let end = 0
  for (let i = clipsAt(plan), endClip = i + plan[15] * CLIP_WORDS; i < endClip; i += CLIP_WORDS) end = Math.max(end, plan[i + 2] + plan[i + 4])
  if (wholePlan(plan)) {
    const notes = notesAt(plan)
    for (let i = notes; i < notes + plan[16] * NOTE_WORDS; i += NOTE_WORDS) end = Math.max(end, plan[i + 1])
  }
  return end
}

/** Seconds from 0 to the last point of automation. */
export function planLanesEnd(plan) {
  let end = 0
  if (!plan[18]) return end
  const lanes = notesAt(plan) + plan[16] * NOTE_WORDS
  let at = lanes + plan[17] * LANE_WORDS
  for (let i = lanes; i < lanes + plan[17] * LANE_WORDS; i += LANE_WORDS) {
    const next = at + plan[i + 3] * POINT_WORDS
    // Where a lane repeats, only what comes before counts: the movement itself has no end.
    if (plan[i + 2] >= REPEATS) end = Math.max(end, plan[at])
    else if (plan[i] < NOTE_LANES) for (; at < next; at += POINT_WORDS) end = Math.max(end, plan[at])
    at = next
  }
  return end
}

/** The words of a plan with `place(what, index)` as what each lane moves, and without the lanes for which that is undefined. */
export function placeLanes(words, place) {
  const lanes = notesAt(words) + words[16] * NOTE_WORDS
  const points = lanes + words[17] * LANE_WORDS
  const kept = [words.subarray(0, lanes)]
  const keptPoints = []
  let at = points
  for (let i = lanes; i < points; i += LANE_WORDS) {
    const next = at + words[i + 3] * POINT_WORDS
    const index = place(words[i], words[i + 1])
    if (index !== undefined) {
      kept.push([words[i], index, words[i + 2], words[i + 3]])
      keptPoints.push(words.subarray(at, next))
    }
    at = next
  }
  const parts = [...kept, ...keptPoints, words.subarray(at)]
  const out = new Float64Array(parts.reduce((sum, part) => sum + part.length, 0))
  let to = 0
  for (const part of parts) {
    out.set(part, to)
    to += part.length
  }
  out[17] = keptPoints.length
  out[18] = keptPoints.reduce((sum, part) => sum + part.length, 0) / POINT_WORDS
  return out
}

/** The same arrangement without metronome, loop and clip launcher, for an export. */
export function mixPlan(plan) {
  let end = plan[19] ? cellsAt(plan) : tuningAt(plan)
  // The notes of cells stand before them. A cell with an id but no sample holds as many as its fifth word says.
  const last = changesAt(plan)
  for (let i = end; i < last; i += CELL_WORDS) if (plan[i + 2] && !plan[i + 3]) end -= plan[i + 4] * NOTE_WORDS
  // Changes of the tempo stay. With cells they stand behind the table of the launcher; see `pacedSamples`.
  const table = plan[19] && last < tuningAt(plan) ? 3 + plan[last] * 7 + plan[last + 1] * 6 + plan[last + 2] * 6 : 0
  const rest = plan.subarray(plan[19] ? last + table : end)
  const words = plan.slice(0, end + rest.length)
  words.set(rest, end)
  if (plan[19]) words[14] = 1 + tuningAt(plan) - last - table
  words[19] = 0
  words[3] = 0
  words[4] = 0
  return placeLanes(words, (what, index) => (isCellLane(what) ? undefined : index))
}

// `catalog.takes_notes`: Filter, Pitch and harmony, Resonators, and Stop and start.
const PLAYED = new Set([22, 25, 27, 57])
const KEEPS = 1024
const CHORDS = 3

// A device's role counts the branches of a Split in steps of this, a multiple of `KEEPS`.
const BRANCH = 65536

/** Whether the notes of a track or the chords of the song play a device, from its row in the plan. */
export const isPlayed = (row) => PLAYED.has(row[3]) && row[2] % BRANCH > 1

/** Whether the chords of the song play it. */
export const followsChords = (row) => isPlayed(row) && row[2] % KEEPS === CHORDS

/** The row of the track that a device follows, by its sound or its notes, or -1. */
export function followedRow(row) {
  // Below 0 for a track that no one may hear.
  const role = Math.abs(row[2]) % (isPlayed(row) ? KEEPS : BRANCH)
  return role < 2 || followsChords(row) ? -1 : Math.floor((role - 2) / 2)
}

/** The role of a device whose track to follow has moved to row `to`. */
export function roleFor(row, to) {
  const played = isPlayed(row)
  const place = Math.abs(row[2])
  return Math.sign(row[2]) * (place - (place % (played ? KEEPS : BRANCH)) + 2 + 2 * to + (played ? 0 : place % 2))
}

let resting = false
let restedAt = 0

/** Makes `breathe` also rest for as long as was worked since the last time, so that what plays meanwhile has room. */
export function rest(on) {
  resting = on
  restedAt = performance.now()
}

/** Lets the page handle input and draw. Unlike a timer, this is not slowed down in a background tab. */
export async function breathe() {
  if (resting) {
    await new Promise((resolve) => setTimeout(resolve, performance.now() - restedAt))
    restedAt = performance.now()
    return
  }
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      port1.close()
      resolve()
    }
    port2.postMessage(0)
  })
}

/** Plays a sample along a source's map of time and at its pitch, as two channels. See `bl_warp`. */
export function warp(x, { map, semitones }, { rate, channels }) {
  const inputs = [Float64Array.from(map), channels[0], channels[1] ?? channels[0]]
  return lend(x, inputs, (mapPtr, mapLength, left, frames, right) => {
    const run = (outL, outR, length) =>
      x.bl_warp(mapPtr, mapLength, semitones, rate, left, frames, right, frames, outL, length, outR, length) >>> 0
    const need = run(0, 0, 0)
    if (!need) throw Error('its warping or pitch is beyond what Bloodline can do')
    const ptrs = [alloc(x, need * 4), alloc(x, need * 4)]
    run(...ptrs, need)
    return ptrs.map((ptr) => {
      const data = new Float32Array(x.memory.buffer, ptr, need).slice()
      x.blood_free(ptr, need * 4)
      return data
    })
  })
}

/** A source of an imported song as audio. At one steady speed it is stretched, which keeps its hits closer to their places. */
export function straighten(x, source, sample) {
  const [, , from, to] = source.map
  const speed = from / to
  if (source.map.length !== 4 || Math.abs(source.semitones) > 24 || !(speed >= 0.25 && speed <= 4) || (speed === 1 && !source.semitones)) return warp(x, source, sample)
  // The map may go on after the recording ends, with silence.
  return stretch(x, { speed, semitones: source.semitones }, sample).map((made) => {
    const data = new Float32Array(Math.round(to * sample.rate))
    data.set(made.subarray(0, data.length))
    return data
  })
}

/** Plays a whole sample `speed` times as fast and `semitones` higher, with as many channels. See `bl_stretch`. */
export function stretch(x, { speed, semitones }, { rate, channels }) {
  const mono = channels.length === 1
  return lend(x, [channels[0], mono ? new Float32Array(0) : channels[1]], (left, frames, right, other) => {
    const run = (outL, lengthL, outR, lengthR) => x.bl_stretch(rate, speed, semitones, left, frames, right, other, outL, lengthL, outR, lengthR) >>> 0
    const need = run(0, 0, 0, 0)
    if (!need) throw Error('its tempo or pitch is beyond what Bloodline can do')
    const ptrs = channels.map(() => alloc(x, need * 4))
    if (run(ptrs[0], need, ptrs[1] ?? 0, mono ? 0 : need) !== need) throw Error('it could not be stretched')
    return ptrs.map((ptr) => {
      const data = new Float32Array(x.memory.buffer, ptr, need).slice()
      x.blood_free(ptr, need * 4)
      return data
    })
  })
}

/** Synthesises one of the demo song's loops, as two channels. Takes up to a second. */
/** The tempo in beats per minute, or 0 if there is no clear one. */
export function recogniseTempo(x, channels, rate) {
  return lend(x, [channels[0], channels[1] ?? channels[0]], (left, n, right, m) => x.bl_tempo(left, n, right, m, rate))
}

export function demoLoop(x, index, bpm, rate) {
  const frames = x.bl_demo_sample(index, bpm, rate, 0, 0, 0, 0) >>> 0
  if (!frames) throw Error(`There is no demo loop ${index} at ${bpm} bpm and ${rate} Hz`)
  const ptrs = [alloc(x, frames * 4), alloc(x, frames * 4)]
  x.bl_demo_sample(index, bpm, rate, ptrs[0], frames, ptrs[1], frames)
  return ptrs.map((ptr) => {
    const data = new Float32Array(x.memory.buffer, ptr, frames).slice()
    x.blood_free(ptr, frames * 4)
    return data
  })
}
