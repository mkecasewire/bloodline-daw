// Stretches recordings, a piece at a time, and the window of a loop so that its end goes on into its beginning. Stretched on its own, a recording begins and
// ends without the sound around it, and the two do not meet.

import { alloc, instantiate, lend, stretch } from './wasm.js'

/** Seconds of the loop that sound before and after it, at the slowest speed, so that the stretching runs in and out. */
const AROUND = 0.25
/** Seconds of the blend before the seam. */
const BLEND = 0.02

/** Where a part of a recording begins, in its frames, and how many it has. The whole recording if `dur` is 0. */
export function partFrames({ from, dur }, { rate, channels: [{ length }] }) {
  if (!dur) return { start: 0, count: length }
  const start = Math.min(length - 1, Math.round(from * rate))
  return { start, count: Math.max(1, Math.min(length - start, Math.round(dur * rate))) }
}

/**
 * How a recording goes through its stretched copy, both in frames of `rate`: `result` and `source` turn a frame of one into that of
 * the other. With a `map`, pairs of seconds in the recording and in the result from 0 on, the speed changes on the way.
 */
export function wayThrough({ speed, map = [] }, rate) {
  if (!map.length) return { result: (frame) => frame / speed, source: (frame) => frame * speed, part: () => [] }
  const last = map.length / 2 - 2
  const along = (from, to) => {
    // Mostly asked for one frame after the other.
    let i = 0
    return (frame) => {
      const at = frame / rate
      while (i < last && map[2 * i + 2 + from] <= at) i++
      while (i > 0 && map[2 * i + from] > at) i--
      const [a, b] = [2 * i, 2 * i + 2]
      return (map[a + to] + ((at - map[a + from]) * (map[b + to] - map[a + to])) / (map[b + from] - map[a + from])) * rate
    }
  }
  const [result, source] = [along(0, 1), along(1, 0)]
  return {
    result, source,
    /** The map of a piece of the recording between two of its frames. */
    part(first, end) {
      const start = [first / rate, result(first) / rate]
      const pairs = [start]
      for (let i = 0; i < map.length; i += 2) if (map[i] * rate > first + 1 && map[i] * rate < end - 1) pairs.push([map[i], map[i + 1]])
      pairs.push([end / rate, result(end) / rate])
      return pairs.flatMap(([from, to]) => [from - start[0], to - start[1]])
    },
  }
}

/** A crossfade from `old` to `next`, channels of one length, that keeps the level however alike the two are. */
export function blend(old, next) {
  const [{ length }] = old
  const alike = likeness(old, next)
  return old.map((from, side) => {
    const out = new Float32Array(length)
    for (let i = 0; i < length; i++) {
      const to = (i + 1) / (length + 1)
      const level = Math.sqrt((1 - to) ** 2 + to ** 2 + 2 * to * (1 - to) * alike)
      out[i] = (from[i] * (1 - to) + next[side][i] * to) / level
    }
    return out
  })
}

// The order of the modes in session/stretches.blood. Tape plays directly at the new speed.
export const DRUMS = 1
export const VOICE = 2
export const TAPE = 3

// Retune before changing the length. Neighbouring windows share an eighth of a second,
// so the pitch detector has enough context on either side of the join.
function voiceShift(x, rate, semitones, frames, step) {
  const overlap = Math.ceil(rate / 8)
  let held, tail
  return (channels) => {
    frames -= channels[0].length
    const input = held ? join([held, channels], channels.length) : channels
    const n = input[0].length
    if (frames && n <= 2 * overlap) {
      held = input
      return channels.map(() => new Float32Array(0))
    }
    const shifted = lend(x, [input[0], input[1] ?? new Float32Array(0)], (left, count, right, other) => {
      if (!x.stretch_voice(rate, semitones, left, count, right, other)) throw Error('the voice could not be shifted')
      return input.map((_, i) => new Float32Array(x.memory.buffer, i ? right : left, n).slice())
    })
    if (tail) blend(tail, shifted).forEach((part, i) => shifted[i].set(part))
    const end = frames ? n - overlap : n
    held = input.map((side) => side.slice(end))
    tail = shifted.map((side) => side.slice(end))
    return step(shifted.map((side) => side.subarray(0, end)))
  }
}

// Frames that are read from stretch.wasm at once.
const READ = 1 << 16

/**
 * Begins to stretch a recording of `frames` frames with `sides` channels, exactly as `stretch` does at once. `module` is
 * stretch.wasm. A `change.map` as in `wayThrough` takes the place of `change.speed`. Returns `step(channels)`, which takes the next frames of the recording and returns those of the result that
 * they complete, perhaps none, without the first `skip` and up to `count`. For a `change.loop` there is one step, with the
 * window of the loop, that returns one cycle.
 */
export function openStretch({ module, change, rate, sides, frames, skip = 0, count = Infinity }) {
  if (change.loop) {
    const run = ({ channels }) => openStretch({ module, change: { ...change, loop: false }, rate, sides, frames: channels[0].length })(channels)
    return (channels) => stretchLoop({ ...change, from: 0 }, { rate, channels }, run)
  }
  const x = instantiate(module)
  const { speed, map = [] } = change
  const voice = change.mode === VOICE && change.semitones !== 0
  const semitones = voice ? 0 : change.semitones
  const drums = change.mode === DRUMS
  const handle = map.length || drums
    ? lend(x, [Float64Array.from(map)], (ptr, length) => drums ? x.stretch_drums(rate, speed, ptr, length, semitones, frames) : x.stretch_open_map(rate, ptr, length, semitones, frames))
    : x.stretch_open(rate, speed, semitones, frames)
  if (!handle) throw Error('its tempo or pitch is beyond what Bloodline can do')
  const outs = Array.from({ length: sides }, () => alloc(x, READ * 4))
  const step = (channels) => {
    const made = []
    lend(x, [channels[0], channels[1] ?? new Float32Array(0)], (left, length, right) => {
      for (let fed = 0; ; ) {
        const got = x.stretch_read(handle, outs[0], READ, outs[1] ?? 0, outs[1] ? READ : 0) >>> 0
        const from = Math.min(got, skip)
        const to = Math.min(got, from + count)
        skip -= from
        count -= to - from
        if (to > from) made.push(outs.map((ptr) => new Float32Array(x.memory.buffer, ptr + from * 4, to - from).slice()))
        const rest = length - fed
        const took = rest && x.stretch_feed(handle, left + fed * 4, rest, right && right + fed * 4, right ? rest : 0) >>> 0
        fed += took
        // Nothing more is taken once the end of the result is known.
        if (!got && !took) return
      }
    })
    return join(made, sides)
  }
  return voice ? voiceShift(x, rate, change.semitones, frames, step) : step
}

/** Pieces of a sound as one. */
export function join(pieces, sides) {
  return Array.from({ length: sides }, (_, side) => {
    const out = new Float32Array(pieces.reduce((sum, piece) => sum + piece[side].length, 0))
    let at = 0
    for (const piece of pieces) {
      out.set(piece[side], at)
      at += piece[side].length
    }
    return out
  })
}

/** What a stretch asked for by the app sounds like, with `x` the engine: the whole recording, a part, or a window as a loop. */
export function stretchPart(x, change, sample) {
  if (change.part) {
    const { start, count } = partFrames(change, sample)
    return stretch(x, change, { rate: sample.rate, channels: sample.channels.map((data) => data.subarray(start, start + count)) })
  }
  return change.dur ? stretchLoop(change, sample, (piece) => stretch(x, change, piece)) : stretch(x, change, sample)
}

/**
 * `run(sample)` stretches `{ rate, channels }` by `speed`. Returns one cycle of the `dur` seconds from `from`, `dur / speed`
 * seconds long and rounded up. The engine would fade out a clip that ends before its sound does.
 */
export function stretchLoop({ speed, from, dur }, { rate, channels }, run) {
  const start = Math.round(from * rate)
  const length = Math.max(1, Math.round(dur * rate))
  // The loop goes round before and after itself.
  const around = Math.ceil(AROUND * Math.max(1, speed) * rate)
  const rounds = channels.map((data) => {
    const out = new Float32Array(length + 2 * around)
    for (let i = 0; i < out.length; i++) out[i] = data[start + ((((i - around) % length) + length) % length)] ?? 0
    return out
  })
  const stretched = run({ rate, channels: rounds })
  const first = Math.round(around / speed)
  const frames = Math.ceil(length / speed)
  const seam = Math.min(first, Math.floor(frames / 4), Math.round(BLEND * rate))
  const cycle = stretched.map((data) => {
    const out = new Float32Array(frames)
    out.set(data.subarray(first, first + frames))
    return out
  })
  if (!seam) return cycle
  // The last moments turn into what comes before the beginning. The beginning itself, often a hit, stays as it is.
  const ends = blend(cycle.map((data) => data.subarray(frames - seam)), stretched.map((data) => data.subarray(first - seam, first)))
  cycle.forEach((data, side) => data.set(ends[side], frames - seam))
  return cycle
}

/** From 0 to 1, how alike the two sides of a blend are. The less alike, the more a plain blend would dip. */
function likeness(old, next) {
  let [both, a, b] = [0, 0, 0]
  old.forEach((data, side) => {
    for (let i = 0; i < data.length; i++) {
      both += next[side][i] * data[i]
      a += next[side][i] ** 2
      b += data[i] ** 2
    }
  })
  return a && b ? Math.max(0, Math.min(1, both / Math.sqrt(a * b))) : 1
}
