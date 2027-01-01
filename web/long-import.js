// Imports long recordings piece by piece: what was decoded goes to storage at once and is read from there, so that an hour
// of sound never lies in memory whole.
import { chunks } from './wasm.js'

/** Frames in a piece, as in `web/store.js`. */
export const PIECE = 1 << 19

const digest = async (data) => new Uint8Array(await crypto.subtle.digest('SHA-256', data))

/**
 * Gets a sound in pieces of `PIECE` frames and then tells of it: `silent`, if nothing in it is louder than -80 dB, such as the track of
 * an instrument that never plays, and `print()`, which is equal for equal sound, whatever the file's name, tags or lossless format.
 */
export function listener(rate) {
  const sums = []
  let silent = true
  return {
    async hear(channels) {
      silent &&= channels.every((data) => data.every((v) => Math.abs(v) < 1e-4))
      for (const data of channels) sums.push(await digest(data))
    },
    silent: () => silent,
    print: async () => `${rate}/${sums.length}/${await digest(await new Blob(sums).arrayBuffer())}`,
  }
}

/**
 * Decodes a file for the song. Most come as `{ rate, channels }` like from `decode`, which is the one of `audio.js`. Long recordings
 * are staged in storage. Avoid allocating the whole compressed recording on a failed storage write.
 */
export async function decodeToStore(file, signal, { decode, store, status }) {
  signal?.throwIfAborted()
  if (!store.writable()) return decode(file, -1, undefined, status)
  let kept, heard, noRoom
  // The next piece is decoded while this one is put away.
  let before = Promise.resolve()
  async function take({ at, channels, compressed, ...piece }) {
    signal?.throwIfAborted()
    if (!kept) {
      heard = listener(piece.rate)
      kept = await store.takeIn({ ...piece, count: channels.length })
    }
    await before
    before = Promise.all([heard.hear(channels), kept.add(at, channels)])
    // Whoever awaits it hears of a failure.
    before.catch(() => {})
    if (at + channels[0].length === piece.frames) await before
  }
  try {
    const sample = await decode(file, -1, {
      signal, frames: PIECE,
      take: (piece) => take(piece).catch((error) => {
        noRoom = !piece.compressed && !signal?.aborted
        throw error
      }),
    }, status)
    signal?.throwIfAborted()
    if (!sample.channels) {
      const print = await heard.print()
      signal?.throwIfAborted()
      return Object.assign(kept, { ...sample, silent: heard.silent(), print })
    }
    // It was damaged further on, and the browser could read it after all.
    await before.catch(() => {})
    await kept?.drop()
    return sample
  } catch (error) {
    await before.catch(() => {})
    await kept?.drop()
    if (!noRoom) throw error
    return decode(file, -1, undefined, status)
  }
}

/** The sound of a sample in order, as `chunks` gives it, from memory or from storage. */
export async function* partsOf(sample) {
  if (sample.channels) return yield* chunks(sample.channels)
  const read = (at) => {
    const piece = at < sample.frames ? sample.read(at, PIECE) : undefined
    piece?.catch(() => {})
    return piece
  }
  // One is read while the one before is used.
  for (let at = 0, next = read(0); next; ) {
    const { channels } = await next
    next = read(at += PIECE)
    yield* chunks(channels)
  }
}
