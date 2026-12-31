import { tones } from './listen.js'
import { lend, pull } from './wasm.js'

// The longest part that is taken apart. The same as in resynth/tones.blood.
const SECONDS = 8

/** Takes the note of a clip apart for the app. A recording that cannot be read gives no numbers. */
export function createNoteTones({ ui, store }) {
  async function listen(clip) {
    const { exports: x, handle } = ui()
    const [sample, offset, dur] = pull(x, Float64Array, (p, n) => x.app_note_source(handle, clip, p, n))
    const audio = sample && await store.sample(sample)
    if (!audio) return []
    const { channels, rate } = audio
    const from = Math.round(offset * rate)
    return tones({ rate, channels: channels.map((c) => c.subarray(from, from + Math.round(Math.min(SECONDS, dur) * rate))) })
  }

  return async function take(clip) {
    const { handle } = ui()
    const words = await listen(clip).catch(() => [])
    const { exports: x, handle: now, wake } = ui()
    if (now !== handle) return false
    const taken = lend(x, [Float64Array.from(words)], (p, n) => x.app_note_tones(handle, clip, p, n))
    wake()
    return !!taken
  }
}
