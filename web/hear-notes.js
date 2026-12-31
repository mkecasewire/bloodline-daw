import { drums, melody } from './listen.js'
import { lend, pull } from './wasm.js'

// Kick, snare, closed hat, open hat and other percussion on the default kit.
const pads = [36, 38, 42, 46, 45]

// Keep seconds relative to the selected window. The app owns tempo and grid snapping.
function notes(rows, mode, dur) {
  const words = new Float64Array(rows.length * (mode === 3 ? 5 : 4))
  let at = 0
  for (const row of rows) {
    const [start, length, pitch, velocity] = mode === 2 ? drumNote(row) : row
    if (start >= dur) continue
    words[at++] = start
    words[at++] = Math.min(length, dur - start)
    words[at++] = pitch
    words[at++] = velocity
    if (mode === 3) words[at++] = row[4]
  }
  return words.subarray(0, at)
}

function drumNote([time, kind, strength]) {
  return [time, 0.1, pads[kind], Math.max(1, Math.round(strength * 127))]
}

/** Analyse one clip at a time. Stop and a new request both invalidate pending audio reads. */
export function createHearNotes({ ui, store, report }) {
  let current

  function stop() {
    current?.abort()
    current = undefined
  }

  async function start(clip) {
    stop()
    const { exports: x, handle, wake } = ui()
    const mode = x.app_hear_mode(handle)
    if (!mode) return false
    const job = current = new AbortController()
    const active = () => current === job && ui().handle === handle && x.app_hear_mode(handle) === mode
    try {
      const [sample, offset, dur] = pull(x, Float64Array, (p, n) => x.app_clip_source(handle, clip, p, n))
      const audio = sample && await store.sample(sample)
      if (!active()) return false
      if (!audio) throw Error('The recording for this clip is missing.')
      const { channels, rate } = audio
      const from = Math.round(offset * rate)
      const to = Math.round((offset + dur) * rate)
      const part = { rate, channels: channels.map(channel => channel.subarray(from, to)) }
      const analyse = mode === 2 ? drums : melody
      const rows = await analyse(part, fraction => {
        if (!active()) return job.abort()
        x.app_hear_progress(handle, fraction)
        wake()
      }, job.signal, mode === 3)
      if (!active()) return false
      const placed = lend(x, [notes(rows, mode, dur)], (p, n) => x.app_hear_place(handle, p, n))
      wake()
      return !!placed
    } catch (error) {
      if (active()) {
        x.app_hear_progress(handle, -1)
        wake()
        report(error.message)
      }
      return false
    } finally {
      if (current === job) current = undefined
    }
  }

  return { start, stop }
}
