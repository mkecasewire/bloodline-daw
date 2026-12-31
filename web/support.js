// Finds the hits of recorded drums for "Support with a sound…" and compares the start of a sound with them: `createSupport`
// on the page, and its worker, which keeps the clips for as long as the panel is open.
import { alloc, instantiate, lend, pull } from './wasm.js'
import { fetchPart } from './late.js'

// What sounds just before a clip tells its first hit from the rest of an earlier one, and a hit at its end needs its decay.
const BEFORE_S = 0.05
const AFTER_S = 0.1

const NONE = new Float32Array(0)

// Calls an export that returns how many numbers it has and writes them if they fit.
function numbers(x, call) {
  let room = 4096
  for (;;) {
    const ptr = alloc(x, room * 8)
    const need = call(ptr, room) >>> 0
    const words = new Float64Array(x.memory.buffer, ptr, Math.min(need, room)).slice()
    x.blood_free(ptr, room * 8)
    if (need <= room) return words
    room = need
  }
}

/** Rows of [seconds in the clip, kind, peak] for what a clip of `dur` seconds plays. `channels` begin `lead` seconds before it. */
export function clipHits(x, { rate, channels: [left, right = NONE], lead, dur }) {
  if (!left.length) return new Float64Array(0)
  const words = lend(x, [left, right], (l, n, r, m) => numbers(x, (ptr, room) => x.support_hits(rate, l, n, r, m, ptr, room)))
  if (!words.length) throw Error('The recording could not be read.')
  const rows = []
  for (let i = 1; i < words.length; i += 3) {
    // A start is found to a fraction of a millisecond, so one at the edge may seem to be before it.
    const at = words[i] - lead
    if (at > -0.001 && at < dur) rows.push(Math.max(0, at), words[i + 1], words[i + 2])
  }
  return Float64Array.from(rows)
}

/** Where a sound begins and its peak, then two numbers for each hit of all clips; see `support_fit`. None if it is silent. */
export function fitSound(x, clips, { rate, channels: [left, right = NONE] }) {
  const words = []
  for (const { rate: own, channels: [l, r = NONE], lead, rows } of clips) {
    const times = Float64Array.from({ length: rows.length / 3 }, (_, i) => rows[3 * i] + lead)
    // A clip without hits says nothing new, but the first one also gives the start and the peak.
    if (!l.length || (!times.length && words.length)) continue
    const found = lend(x, [l, r, times, left, right], (a, an, b, bn, t, tn, c, cn, d, dn) =>
      numbers(x, (ptr, room) => x.support_fit(own, a, an, b, bn, t, tn, rate, c, cn, d, dn, ptr, room)))
    if (!found.length) return found
    for (const word of words.length ? found.subarray(2) : found) words.push(word)
  }
  return Float64Array.from(words)
}

/** `read(id)` resolves to a recording of the project, and `report(text)` tells what went wrong. */
export function createSupport({ ui, read, report, start = () => new Worker(new URL(import.meta.url), { type: 'module' }) }) {
  let current

  function stop() {
    current?.worker.terminate()
    current = undefined
  }

  /** Has the worker listen to one clip after another, and gives the hits to the app. */
  async function listen() {
    stop()
    const { exports: x, handle, wake } = ui()
    const mine = current = { worker: start() }
    const fail = (error) => {
      if (current !== mine) return
      stop()
      report(error.message || 'Could not listen to the clips.')
      x.app_support_failed(handle)
      wake()
    }
    let next
    mine.worker.onerror = fail
    mine.worker.onmessage = ({ data }) => {
      if (current !== mine) return
      if (data.error) return fail(Error(data.error))
      if (data.sound) lend(x, [data.words], (...words) => x.app_support_fit(handle, data.sound, ...words))
      else {
        lend(x, [data.rows], (...rows) => x.app_support_hits(handle, data.clip, ...rows))
        next()
      }
      wake()
    }
    try {
      for (const clip of pull(x, Float64Array, (ptr, n) => x.app_support_clips(handle, ptr, n))) {
        const [sample, offset, dur] = pull(x, Float64Array, (ptr, n) => x.app_clip_source(handle, clip, ptr, n))
        const audio = sample && await read(sample)
        if (current !== mine) return
        if (!audio) throw Error('The recording of a clip is missing.')
        const { rate, channels } = audio
        const at = Math.round(offset * rate)
        const from = Math.max(0, at - Math.round(BEFORE_S * rate))
        const parts = channels.map((data) => data.slice(from, at + Math.round((dur + AFTER_S) * rate)))
        const done = new Promise((resolve) => { next = resolve })
        mine.worker.postMessage({ clip, rate, channels: parts, lead: offset - from / rate, dur }, parts.map((data) => data.buffer))
        await done
        if (current !== mine) return
      }
    } catch (error) {
      fail(error)
    }
  }

  /** Has the sound compared with the hits. The app asks for this only once it has them all. */
  async function compare(sound) {
    const mine = current
    if (!mine) return
    const { exports: x, handle, wake } = ui()
    const audio = await read(sound).catch(() => undefined)
    if (current !== mine) return
    if (audio) mine.worker.postMessage({ sound, rate: audio.rate, channels: audio.channels })
    else {
      x.app_support_fit(handle, sound, 0, 0)
      wake()
    }
  }

  return { listen, compare, stop }
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  const module = fetchPart(new URL('./listen.wasm', import.meta.url)).then(async (response) => {
    if (!response.ok) throw Error(`listen.wasm could not be loaded (${response.status})`)
    return instantiate(await WebAssembly.compile(await response.arrayBuffer()))
  })
  const clips = []
  onmessage = async ({ data }) => {
    try {
      const x = await module
      if (data.sound) return postMessage({ sound: data.sound, words: fitSound(x, clips, data) })
      const rows = clipHits(x, data)
      clips.push({ ...data, rows })
      postMessage({ clip: data.clip, rows })
    } catch (error) {
      postMessage({ error: error.message })
    }
  }
}
