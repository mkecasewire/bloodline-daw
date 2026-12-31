import { melody } from './listen.js'
import { lend, pull } from './wasm.js'

// How much of the clip to listen to. The same as in app/clip_instrument.blood.
const SECONDS = 6

/** Finds the pitch of a clip for the app. A recording that cannot be read or heard has none. */
export function createClipPitch({ ui, store }) {
  let current
  let last

  async function listen(clip, signal) {
    const { exports: x, handle } = ui()
    const [sample, offset, dur] = pull(x, Float64Array, (p, n) => x.app_pitch_source(handle, clip, p, n))
    const audio = sample && await store.sample(sample)
    if (!audio) return []
    const { channels, rate } = audio
    const from = Math.round(offset * rate)
    const to = from + Math.round(Math.min(SECONDS, dur) * rate)
    const notes = await melody({ rate, channels: channels.map((c) => c.subarray(from, to)) }, undefined, signal)
    return notes.map(([, length, pitch, , cents]) => [length, pitch, cents])
  }

  return async function find(clip) {
    current?.abort()
    const job = current = new AbortController()
    const before = last
    const { exports: x, handle, wake } = ui()
    const work = last = (async () => {
      // Only one analysis can run at a time.
      await before
      return job.signal.aborted ? [] : listen(clip, job.signal).catch(() => [])
    })()
    const rows = await work
    if (job !== current || ui().handle !== handle) return false
    const placed = lend(x, [Float64Array.from(rows.flat())], (p, n) => x.app_clip_pitch(handle, clip, p, n))
    wake()
    return !!placed
  }
}
