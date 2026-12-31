// Reads an Ableton Live set in small steps, so that the page moves and a song goes on playing meanwhile.

import { unpack } from './live-set.js'
import { breathe, lend } from './wasm.js'

// How long the page may stand still, in milliseconds.
const SLICE = 8
// The share of the time that unpacking takes.
const UNPACKED = 0.4

/**
 * Gives a `.als` or `.alc` file to the app `handle` and lets it read the set. True once the window that asks for the audio is open, false
 * if the app refused the set, which it explains itself, or if `signal` stopped the reading. `ready` runs between unpacking and
 * reading, and stops the reading with false. `progress` hears the share that is done. Throws an Error for a file that is no set.
 */
export async function readSet(file, { exports, handle, signal, ready = () => true, progress = () => {} }) {
  const name = new TextEncoder().encode(file.name.replace(/\.al[cs]$/i, ''))
  // The last four bytes of a packed file say how long it is unpacked. That is only a hint, for the memory.
  const tail = await file.slice(-4).arrayBuffer()
  const size = tail.byteLength === 4 ? new DataView(tail).getUint32(0, true) : 0
  if (signal.aborted) return false
  lend(exports, [name], (ptr, length) => exports.app_live_begin(handle, ptr, length, size))
  let read = false
  try {
    let got = 0
    let since = performance.now()
    const rest = async () => {
      if (performance.now() - since >= SLICE) {
        await breathe()
        since = performance.now()
      }
      return !signal.aborted
    }
    for await (const part of unpack(file)) {
      if (!await rest()) return false
      if (!lend(exports, [part], (ptr, length) => exports.app_live_add(handle, ptr, length))) return false
      got += part.length
      progress(UNPACKED * Math.min(1, got / size))
    }
    const stopped = new Promise((resolve) => signal.addEventListener('abort', () => resolve(false), { once: true }))
    if (signal.aborted || !await Promise.race([ready(), stopped])) return false
    since = performance.now()
    while (await rest()) {
      const share = exports.app_live_read(handle)
      if (share < 0) return false
      read = share === 1
      if (read) return true
      progress(UNPACKED + (1 - UNPACKED) * share)
    }
    return false
  } finally {
    if (!read) exports.app_live_drop(handle)
  }
}
