// Finds the beats of a recording, and makes them even, away from the page. Settings with a tempo ask for the second.
import { loadEngine } from './audio.js'
import { CHUNK, instantiate, lend, pull, warp } from './wasm.js'

/**
 * The beats of a recording as the numbers that `beats_finish` writes, in seconds from its start. `bar` is 3, 4 or 6 beats,
 * or 0 to find out.
 */
export function findBeats(x, { rate, channels, bar }, progress = () => {}) {
  const [left, right = new Float32Array(0)] = channels
  const job = x.beats_open(rate, bar)
  if (!job) throw Error('This recording cannot be searched for beats')
  try {
    for (let at = 0; at < left.length; at += CHUNK) {
      const parts = [left.subarray(at, at + CHUNK), right.subarray(at, at + CHUNK)]
      if (!lend(x, parts, (...args) => x.beats_feed(job, ...args))) throw Error('This recording is too long or damaged')
      progress(0.8 * Math.min(1, (at + CHUNK) / left.length))
    }
    const words = pull(x, Float64Array, (ptr, n) => x.beats_finish(job, ptr, n))
    if (!words.length) throw Error('The beats could not be found')
    return words
  } finally {
    x.beats_close(job)
  }
}

/** Puts the beats of the range a clip plays on a grid of `settings.bpm`. Times are in seconds. */
export function straightenClip(x, engine, { settings: { bpm, beats }, rate, channels, offset, dur }) {
  const map = lend(x, [Float64Array.from(beats)], (words, n) =>
    pull(x, Float64Array, (ptr, room) => x.beats_map(words, n, dur, bpm, ptr, room)))
  if (!map.length) throw Error('These beats cannot be made even at this tempo')
  const start = Math.round(offset * rate)
  const input = channels.map((channel) => channel.subarray(start, start + Math.round(dur * rate)))
  const output = warp(engine, { map, semitones: 0 }, { rate, channels: input })
  if (channels.length === 1) output.pop()
  return { channels: output, offset: 0, dur: output[0].length / rate }
}

async function load(bytes) {
  return instantiate(await WebAssembly.compile(await bytes))
}

async function beatsWasm() {
  const response = await fetch(new URL('./beats.wasm', import.meta.url))
  if (!response.ok) throw Error(`beats.wasm could not be loaded (${response.status})`)
  return response.arrayBuffer()
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  onmessage = async ({ data }) => {
    try {
      const x = await load(beatsWasm())
      if (!data.settings) {
        postMessage({ words: findBeats(x, data, (progress) => postMessage({ progress })) })
        return
      }
      const engine = await load(loadEngine())
      postMessage({ progress: 0.1 })
      const result = straightenClip(x, engine, data)
      postMessage(result, result.channels.map((c) => c.buffer))
    } catch (error) {
      postMessage({ error: error.message })
    }
  }
}
