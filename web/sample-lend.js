import { lend, pull } from './wasm.js'

// How long the audio of a recording is kept after the app last asked for a piece of it.
const KEPT_MS = 20000

/**
 * Lends the app short pieces of a recording, for the zero crossings beside a handle and for a close look. The app keeps only
 * peaks. The audio is read once and held while pieces are asked for, so a drag does not decode a long file again and again.
 */
export function createSampleLend({ ui, store, wait = setTimeout, stop = clearTimeout }) {
  let held
  let timer

  function give() {
    const { exports: x, handle, wake } = ui()
    const [sample, from, frames] = pull(x, Float64Array, (p, n) => x.app_sample_wanted(handle, p, n))
    if (!held?.audio || held.sample !== sample) return
    const parts = held.audio.channels.map((channel) => channel.subarray(from, from + frames))
    lend(x, [parts[0], parts[1] ?? new Float32Array(0)], (...parts) => x.app_sample_lent(handle, sample, from, ...parts))
    wake()
  }

  /** The app wants a piece of this recording. A drag has its answer before the next move once the audio is there. */
  return async function wanted(sample) {
    stop(timer)
    timer = wait(() => (held = undefined), KEPT_MS)
    // Another song may have the same number for another recording.
    const song = store.song()
    if (held?.sample !== sample || held.song !== song) {
      const mine = (held = { sample, song })
      // Without the audio the picture shows the peaks and nothing snaps.
      const audio = await store.sample(sample).catch(() => undefined)
      if (held !== mine) return
      mine.audio = audio
    }
    give()
  }
}
