// The host's part of the Beats panel: looks for the beats of one clip at a time, looks again around beats that were set by
// hand, and plays the clip with clicks on its beats. See "The Beats panel" in docs/architecture.md.
import { shapeLevel } from './clip-job.js'
import { lend, pull } from './wasm.js'
import { workerFault } from './late.js'

const WORKER = new URL('./beats-worker.js', import.meta.url)
// The ids of what is heard go down from here: below those of the ideas, above those of the built-in sounds.
const FIRST_ID = -(2 ** 29)
const LAST_ID = -(2 ** 30)
/**
 * The recording from second `from` on with short clicks: `clicks` holds the second of each and 1 if it begins a bar, else 0.
 * They are as loud as the recording, and both together stay below its peak.
 */
export function withClicks({ rate, channels }, clicks, from) {
  const at = Math.round(from * rate)
  const out = channels.map((data) => data.slice(at))
  let peak = 0
  for (const data of out) for (const v of data) peak = Math.max(peak, Math.abs(v))
  const level = 0.5 * Math.max(0.1, peak)
  for (const data of out) {
    for (let i = 0; i < data.length; i++) data[i] *= 0.5
    for (let k = 0; k < clicks.length; k += 2) {
      const start = Math.round(clicks[k] * rate) - at
      if (start < 0) continue
      const step = 2 * Math.PI * (clicks[k + 1] ? 2000 : 1000) / rate
      for (let i = 0; i < 0.03 * rate && start + i < data.length; i++) {
        data[start + i] += level * Math.exp(-i / (0.006 * rate)) * Math.sin(step * i)
      }
    }
  }
  return { rate, channels: out }
}

/**
 * `jobs` learns the tool that makes beats even. `select()` lets the preview player go back to the chosen file. `start` makes
 * the worker.
 */
export function connectBeats({ ui, store, jobs, report, preview, select, start = () => new Worker(WORKER, { type: 'module' }) }) {
  jobs.register('Straighten', WORKER)
  jobs.register('Groove', WORKER)
  let worker
  // The clip that the worker has heard, and the number of the search that the app waits for.
  let known = 0
  let turn = 0
  let lastId = FIRST_ID
  // What the preview player has, and which press it belongs to.
  let heard = null
  let press = 0

  async function recording(clip, heard = false) {
    const { exports: x, handle } = ui()
    const [sample, offset, dur, , , , ...line] = pull(x, Float64Array, (ptr, n) => x.app_clip_source(handle, clip, ptr, n))
    const audio = sample && await store.sample(sample)
    if (!audio) throw Error('The recording for this clip is missing.')
    const from = Math.round(offset * audio.rate)
    const channels = audio.channels.map((data) => data.slice(from, from + Math.round(dur * audio.rate)))
    if (heard) shapeLevel(channels, audio.rate, from / audio.rate, line)
    return { rate: audio.rate, channels }
  }

  function end() {
    worker?.terminate()
    worker = undefined
    known = 0
    turn++
  }

  /** Looks for the beats of a clip, from the start or, if the worker knows it already, with what a person has set by now. */
  async function find(clip) {
    if (known !== clip) end()
    const mine = ++turn
    const { exports: x, handle, wake } = ui()

    function reply(progress, words = []) {
      if (turn !== mine) return
      // The app refuses what it no longer waits for. When the panel closes it says so itself.
      const wanted = lend(x, [Float64Array.from(words)], (ptr, n) => x.app_beats(handle, clip, progress, ptr, n))
      wake()
      return wanted
    }
    function fail(message) {
      if (turn !== mine) return
      if (reply(-1)) report(message)
      end()
    }

    const hints = pull(x, Float64Array, (ptr, n) => x.app_beats_hints(handle, ptr, n))
    try {
      if (known !== clip) {
        worker = start()
        known = clip
        const fresh = worker
        const { rate, channels } = await recording(clip)
        // The panel was closed, or another one opened, meanwhile.
        if (worker !== fresh) return
        fresh.postMessage({ rate, channels }, channels.map((data) => data.buffer))
      }
      worker.onerror = (event) => fail(workerFault(event))
      worker.onmessage = ({ data }) => {
        if (data.error) fail(data.error)
        else if (data.words) data.turn === mine && reply(1, data.words)
        else reply(Math.min(0.99, data.progress))
      }
      worker.postMessage({ hints, turn: mine })
    } catch (error) {
      fail(error.message)
    }
  }

  function tell(seconds) {
    const { exports: x, handle, wake } = ui()
    x.app_beats_heard(handle, seconds)
    wake()
  }

  function hush() {
    press++
    if (!heard) return
    heard = null
    preview().stop()
    select()
  }

  /** Plays the panel's clip from second `from` on, with its clicks. */
  async function hear(clip, from) {
    hush()
    const mine = press
    try {
      const audio = await recording(clip, true)
      if (mine !== press) return
      const { exports: x, handle } = ui()
      const clicks = pull(x, Float64Array, (ptr, n) => x.app_beats_clicks(handle, ptr, n))
      heard = { ...withClicks(audio, clicks, from), id: --lastId, from }
      preview().select(heard.id)
      preview().play()
    } catch (error) {
      if (mine !== press) return
      hush()
      tell(-1)
      report(error.message)
    }
  }

  let clip = 0
  return {
    /** Looks for the beats of a clip. A negative id says that they are known. */
    find(id) {
      clip = Math.abs(id)
      if (id > 0) return find(id)
    },
    /** Looks again around the beats that were set, or ends everything for −1. */
    adapt(id) {
      if (id > 0) return find(id)
      hush()
      end()
    },
    /** Plays the clip from this second on, or stops for a negative one. */
    hear: (seconds) => (seconds < 0 ? hush() : hear(clip, seconds)),
    /** The id of what is heard for the preview player, or 0. */
    playing: () => heard?.id ?? 0,
    sample: (id) => (heard?.id === id ? heard : undefined),
    /** Takes what the preview player reports. False if the sound is not one of these. */
    onPreview(id, seconds, playing) {
      if (id >= FIRST_ID || id <= LAST_ID) return false
      if (heard?.id !== id) return true
      const { from } = heard
      if (!playing) heard = null
      tell(playing ? from + seconds : -1)
      return true
    },
  }
}
