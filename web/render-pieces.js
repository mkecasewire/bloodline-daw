// Long recordings in a render that is not live: before each block the engine gets the pieces that it will play, and lets go of those it has played.
import { LONG_SECONDS, PIECE_FRAMES } from './uploads.js'
import { chunks, mixPlan, planPlaces } from './wasm.js'
import { framesAtRate, partAtRate, partNeeded, partsAtRate } from './wav.js'

// Pieces are brought for this many seconds at a time, and stay for this long before and after: a clip that plays at another speed reads a
// little further, and fades and rounding do too.
const AHEAD = 1
const SPARE = 0.25

/** The ids of the recordings that a render with `plan` can read in pieces. All others, as those of instruments or played backwards, it needs whole. */
export function readInPieces(plan) {
  return new Set([...planPlaces(mixPlan(plan))].filter(([, clips]) => clips?.length && clips.every(({ speed }) => speed > 0)).map(([id]) => id))
}

/** Whether `info`, as the store gives it, is of a recording that is worth reading in pieces and can be brought to `rate` that way. */
export const isLong = (info, rate) => !!info && info.frames > LONG_SECONDS * info.rate && info.channels <= 2 && (!info.format || !!info.ranged) && partsAtRate(info.rate, rate)

/**
 * `long` holds `{ rate, sides, frames, read }` by the id of each recording, where `read(from, count)` resolves to `{ rate, channels }`. They are
 * brought to `rate`, that of the engine. `ready(at, seconds)` has all that the engine reads for so much of the song from second `at` on.
 */
export function createRenderPieces({ engine, plan, rate, long, signal, pieceFrames = PIECE_FRAMES }) {
  const places = planPlaces(mixPlan(plan))
  const all = [...long].map(([id, info]) => ({ id, info, frames: framesAtRate(info, rate), clips: places.get(id) ?? [], here: new Set() }))
  for (const { id, info, frames } of all) if (!engine.beginPaged(id, info.sides, frames, pieceFrames)) throw Error('The project holds too much audio to export')
  // The effects make the engine read some clips later than others.
  let late = 0
  let from = 0
  let to = 0

  function needed({ clips, frames }, first, last) {
    const pieces = new Set()
    for (const { start, offset, dur, speed } of clips) {
      const [a, b] = [Math.max(first, start), Math.min(last, start + dur)]
      if (a > b + SPARE) continue
      const place = (second) => Math.floor(Math.max(0, Math.min(frames - 1, (offset + (second - start) * speed) * rate)) / pieceFrames)
      for (let piece = place(a - SPARE); piece <= place(b + SPARE); piece++) pieces.add(piece)
    }
    return pieces
  }

  async function bring({ id, info, frames }, piece) {
    signal?.throwIfAborted()
    const at = piece * pieceFrames
    const count = Math.min(pieceFrames, frames - at)
    let sound
    if (info.rate === rate) sound = await info.read(at, count)
    else {
      const part = partNeeded(info, rate, at, count)
      const source = await info.read(part.at, part.length)
      sound = source?.channels[0].length === part.length ? await partAtRate(engine.x, source, rate, part.skip, count, signal) : undefined
    }
    if (sound?.channels.length !== info.sides || sound.channels[0].length !== count) throw Error('A part of a recording is missing from this browser')
    for (const chunk of chunks(sound.channels)) if (!engine.writePiece(id, piece, chunk.at, chunk.parts)) throw Error('The project holds too much audio to export')
    engine.readyPiece(id, piece)
  }

  return {
    async ready(at, seconds) {
      if (at >= from && at + seconds <= to) return
      late = Math.max(late, engine.x.bl_latency(engine.handle) / rate)
      from = at
      to = at + Math.max(seconds, AHEAD)
      for (const one of all) {
        const pieces = needed(one, from - late, to)
        for (const piece of one.here) {
          if (pieces.has(piece)) continue
          engine.dropPiece(one.id, piece)
          one.here.delete(piece)
        }
        for (const piece of pieces) {
          if (one.here.has(piece)) continue
          await bring(one, piece)
          one.here.add(piece)
        }
      }
    },
    /** Fails if the engine had to leave something out. */
    check() {
      if (engine.missed()) throw Error('A part of a recording did not arrive in time. Try the export again.')
    },
  }
}
