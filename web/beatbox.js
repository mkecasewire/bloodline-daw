// Finds the hits of beatboxing for "Turn into drums…" and sorts them into sounds: `createBeatbox` on the page, and its worker.
import { alloc, instantiate, lend, pull } from './wasm.js'
import { fetchPart } from './late.js'

const NONE = new Float32Array(0)
// How a group is played: a few of its hits, each up to this long, with a pause between them.
const MOST_HEARD = 6
const HEARD_S = 0.4
const PAUSE_S = 0.12
const FADE_S = 0.004

/** What `beatbox_hear` writes about a recording. None if it is refused. */
export function hearBeatbox(x, { rate, channels: [left, right = NONE] }) {
  return lend(x, [left, right], (l, n, r, m) => {
    let room = 4096
    for (;;) {
      const ptr = alloc(x, room * 8)
      const need = x.beatbox_hear(rate, l, n, r, m, ptr, room) >>> 0
      const words = new Float64Array(x.memory.buffer, ptr, Math.min(need, room)).slice()
      x.blood_free(ptr, room * 8)
      if (need <= room) return words
      room = need
    }
  })
}

/** The first hits of `words` that `wanted` takes, one after another. It gets the number of a hit, counted from 0, and the group that was heard. */
export function hitSound({ rate, channels }, words, wanted) {
  const parts = []
  const first = 3 + words[2]
  for (let i = first; i < words.length && parts.length < MOST_HEARD; i += 4) {
    if (!wanted((i - first) / 4, words[i + 3])) continue
    // The next hit, of any group, must not be heard.
    const next = i + 4 < words.length ? words[i + 4] - words[i] - 0.01 : Infinity
    const from = Math.max(0, Math.round((words[i] - 0.005) * rate))
    parts.push([from, Math.min(channels[0].length, from + Math.round(Math.min(HEARD_S, next) * rate))])
  }
  const pause = Math.round(PAUSE_S * rate)
  const fade = Math.round(FADE_S * rate)
  const length = parts.reduce((sum, [from, to]) => sum + to - from + pause, 0)
  return {
    rate,
    channels: channels.map((data) => {
      const out = new Float32Array(length)
      let at = 0
      for (const [from, to] of parts) {
        for (let i = from; i < to; i++) out[at++] = data[i] * Math.min(1, (i - from + 1) / fade, (to - i) / fade)
        at += pause
      }
      return out
    }),
  }
}

/** `read(id)` resolves to a recording of the project, `select()` has the preview ask again what to play. */
export function createBeatbox({ ui, read, report, preview, select, start = () => new Worker(new URL(import.meta.url), { type: 'module' }) }) {
  let current
  // Ids of the preview between -1 and -0.9 are hits. Each press takes the next one, because the preview keeps what it loaded for an id.
  let playing = 0
  let presses = 0
  // What was asked for: a group counted from 1, or below zero a hit counted from -1.
  let asked = 0

  function stop() {
    current?.worker?.terminate()
    current = undefined
    if (playing) {
      playing = 0
      select()
    }
  }

  async function listen(clip) {
    stop()
    const { exports: x, handle, wake } = ui()
    const mine = current = {}
    const answer = (words) => {
      if (current !== mine || ui().handle !== handle) return
      mine.worker?.terminate()
      mine.worker = undefined
      mine.words = words
      lend(x, [words], (...out) => x.app_beatbox_hits(handle, clip, ...out))
      wake()
    }
    const fail = (error) => {
      if (current !== mine) return
      answer(new Float64Array(0))
      if (error?.message) report(error.message)
    }
    try {
      const [sample, offset, dur] = pull(x, Float64Array, (ptr, n) => x.app_clip_source(handle, clip, ptr, n))
      const audio = sample && await read(sample)
      if (current !== mine) return
      if (!audio) throw Error('The recording of the clip is missing.')
      const { rate, channels } = audio
      const from = Math.round(offset * rate)
      mine.audio = { rate, channels: channels.map((data) => data.slice(from, from + Math.round(dur * rate))) }
      mine.worker = start()
      mine.worker.onerror = fail
      mine.worker.onmessage = ({ data }) => data.error ? fail(Error(data.error)) : answer(data.words)
      mine.worker.postMessage(mine.audio)
    } catch (error) {
      fail(error)
    }
  }

  return {
    listen: (clip) => clip ? listen(clip) : stop(),
    /** Plays a group, counted from 1, or one hit, counted from -1 down. */
    hear(argument) {
      if (!current?.words || !argument) return
      asked = argument
      presses = presses % 9 + 1
      playing = -1 + presses / 100
      select()
      preview().play()
    },
    playing: () => playing,
    sample(id) {
      if (!id || id !== playing || !current?.words) return
      // A person may have moved a hit to another group, which only the app knows.
      const { exports: x, handle } = ui()
      return hitSound(current.audio, current.words, asked < 0 ? (hit) => hit === -asked - 1 : (hit) => x.app_beatbox_group(handle, hit) >>> 0 === asked - 1)
    },
    stop,
  }
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  const module = fetchPart(new URL('./listen.wasm', import.meta.url)).then(async (response) => {
    if (!response.ok) throw Error(`listen.wasm could not be loaded (${response.status})`)
    return instantiate(await WebAssembly.compile(await response.arrayBuffer()))
  })
  onmessage = async ({ data }) => {
    try {
      const words = hearBeatbox(await module, data)
      postMessage(words.length ? { words } : { error: 'The recording could not be read.' })
    } catch (error) {
      postMessage({ error: error.message })
    }
  }
}
