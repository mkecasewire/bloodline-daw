// Finds the beats of a recording, and makes them even, away from the page. A message with
// `settings` asks for the second; the others bring the recording once and then `hints` for each search.
import { loadEngine } from './audio.js'
import { CHUNK, instantiate, lend, pull, warp } from './wasm.js'
import { fetchPart } from './late.js'

/** Listens to a recording and returns the job, which `findBeats` takes. `beats_close` frees it. */
export function hearBeats(x, { rate, channels }, progress = () => {}) {
  const [left, right = new Float32Array(0)] = channels
  const job = x.beats_open(rate, 0)
  if (!job) throw Error('This recording cannot be searched for beats')
  for (let at = 0; at < left.length; at += CHUNK) {
    const parts = [left.subarray(at, at + CHUNK), right.subarray(at, at + CHUNK)]
    if (!lend(x, parts, (...args) => x.beats_feed(job, ...args))) {
      x.beats_close(job)
      throw Error('This recording is too long or damaged')
    }
    progress(0.8 * Math.min(1, (at + CHUNK) / left.length))
  }
  return job
}

/**
 * The beats of a recording as the numbers that `beats_finish` writes, in seconds from its start. `hints` is what
 * `app_beats_hints` writes: beats in a bar, seconds from beat to beat (0 to find out) and the seconds of known beats.
 */
export function findBeats(x, job, hints) {
  if (!lend(x, [Float64Array.from(hints)], (ptr, n) => x.beats_hint(job, ptr, n))) throw Error('These beats do not fit the recording')
  const words = pull(x, Float64Array, (ptr, n) => x.beats_finish(job, ptr, n))
  if (!words.length) throw Error('The beats could not be found')
  return words
}

const PARTS = ['hits', 'kick', 'snare', 'bass', 'all']

/** Listens to one part of a song, one of `PARTS`, with the `job` of `beats_parts_open`. */
export function hearPart(x, job, { part, channels }) {
  const [left, right = new Float32Array(0)] = channels
  for (let at = 0; at < left.length; at += CHUNK) {
    const parts = [left.subarray(at, at + CHUNK), right.subarray(at, at + CHUNK)]
    if (!lend(x, parts, (...args) => x.beats_parts_feed(job, PARTS.indexOf(part), ...args))) throw Error('This recording is too long or damaged')
  }
}

/** For each likely tempo of the parts heard what `beats_finish` writes, the likeliest first. Empty if there is no beat. */
export function likelyBeats(x, job) {
  return pull(x, Float64Array, (ptr, n) => x.beats_parts_likely(job, ptr, n))
}

/** Puts the beats of the range a clip plays on a grid of `settings.bpm`, or moves them as `settings.map` says. Times are in seconds. */
export function straightenClip(x, engine, { settings: { bpm, beats, map: ready }, rate, channels, offset, dur }) {
  const map = ready ?? lend(x, [Float64Array.from(beats)], (words, n) =>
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
  const response = await fetchPart(new URL('./beats.wasm', import.meta.url))
  if (!response.ok) throw Error(`beats.wasm could not be loaded (${response.status})`)
  return response.arrayBuffer()
}

if (typeof WorkerGlobalScope !== 'undefined' && location.href === import.meta.url) {
  let beats
  let job
  let parts
  let last = Promise.resolve()

  async function run(data) {
    try {
      beats ??= await load(beatsWasm())
      if (data.hints) {
        postMessage({ words: findBeats(beats, job, data.hints), turn: data.turn })
      } else if (data.part) {
        parts ??= beats.beats_parts_open(data.rate)
        if (!parts) throw Error('This recording cannot be searched for beats')
        hearPart(beats, parts, data)
        postMessage({ heard: data.part })
      } else if (data.likely) {
        postMessage({ words: parts ? likelyBeats(beats, parts) : [] })
      } else if (data.settings) {
        const engine = await load(loadEngine())
        postMessage({ progress: 0.1 })
        const result = straightenClip(beats, engine, data)
        postMessage(result, result.channels.map((c) => c.buffer))
      } else {
        job = hearBeats(beats, data, (progress) => postMessage({ progress }))
      }
    } catch (error) {
      postMessage({ error: error.message })
    }
  }
  // One after another: a search waits until the recording is heard.
  onmessage = ({ data }) => { last = last.then(() => run(data)) }
}
