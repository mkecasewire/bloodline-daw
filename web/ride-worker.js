// Measures for "Even out…" how loud clips are, and how loud a track and the rest of the song are.
import { keyedStem, renderPlan, schedule } from './advice-worker.js'
import { Engine } from './engine.js'
import { instantiate, lend, mixPlan, planSeconds, pull, wholePlan } from './wasm.js'
import { fetchPart } from './late.js'

const PIECE = 1 << 16

const levelsOf = (x, h) => pull(x, Float32Array, (ptr, n) => x.ride_levels(h, ptr, n))

function open(x, rate) {
  const h = x.ride_open(rate)
  if (!h) throw Error('Unsupported sample rate')
  return h
}

const feed = (x, h, channels) => {
  if (!lend(x, channels, (...args) => x.ride_feed(h, ...args))) throw Error('This sound could not be measured')
}

/** The levels of the part of a recording from `offset` on that lasts `dur` seconds. */
export function measureClip(x, { rate, channels, offset, dur }) {
  const h = open(x, rate)
  try {
    const from = Math.min(channels[0].length, Math.max(0, Math.round(offset * rate)))
    const to = Math.min(channels[0].length, from + Math.max(0, Math.round(dur * rate)))
    for (let at = from; at < to; at += PIECE) {
      const [left, right] = channels.map((data) => data.subarray(at, Math.min(to, at + PIECE)))
      feed(x, h, [left, right ?? new Float32Array(0)])
    }
    return levelsOf(x, h)
  } finally {
    x.ride_close(h)
  }
}

/** The levels of a track after its effects and fader, and of everything else, from the start of the song. */
export async function measureSong(x, { plan, track, rate, wasm, sample, progress }) {
  if (!(plan[0] === 2 || plan[0] === 3) || !wholePlan(plan)) throw Error('A whole plan is needed')
  const mix = mixPlan(plan)
  const index = Array.from({ length: mix[8] }, (_, i) => mix[20 + 6 * i]).indexOf(track)
  if (index < 0) throw Error('The track is no longer in the song')
  const frames = Math.round(planSeconds(plan) * rate)
  const engine = new Engine(new WebAssembly.Module(wasm), rate)
  const h = open(x, rate)
  const found = []
  try {
    for (const rest of [false, true]) {
      if (rest) {
        engine.x.bl_close(engine.handle)
        engine.handle = engine.x.bl_open(rate)
      }
      const words = keyedStem(mix, index, rest)
      await renderPlan(engine, words, schedule(words, rate, frames), {
        frames, sample, feed: (channels) => feed(x, h, channels), progress: (part) => progress((found.length + part) / 2),
      })
      found.push(levelsOf(x, h))
    }
    return { heard: found[0], others: found[1] }
  } finally {
    x.ride_close(h)
    engine.x.bl_close(engine.handle)
  }
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  let deliver
  self.onmessage = async ({ data }) => {
    if ('sample' in data) return deliver(data.sample)
    const sample = (request) => new Promise((resolve) => {
      deliver = resolve
      self.postMessage(request)
    })
    try {
      const response = await fetchPart(new URL('./ride.wasm', import.meta.url))
      if (!response.ok) throw Error(`ride.wasm could not be loaded (${response.status})`)
      const x = instantiate(await WebAssembly.compile(await response.arrayBuffer()))
      if (data.song) {
        let next = 0
        const progress = (part) => {
          if (performance.now() < next) return
          self.postMessage({ progress: part })
          next = performance.now() + 80
        }
        self.postMessage({ song: await measureSong(x, { ...data.song, progress, sample: (id) => sample({ id }) }) })
      } else {
        for (const clip of data.clips) self.postMessage({ clip, levels: measureClip(x, await sample({ clip })) })
      }
    } catch (error) {
      self.postMessage({ error: error.message })
    }
  }
}
