// "Open as the tracks of one song…": listens to several recordings together for their beats and their key, and joins two mono
// files that are the left and right side of one track.
import { workerFault } from './late.js'

// More of a song tells nothing new.
const MOST_S = 600
const LOOK_AGAIN_MS = 250

/** The recordings of `files` { id, at } together in mono, each `at` seconds after the first, at `rate` or that of the first. Null if there is none. */
export async function together(files, read, goesOn = () => true, rate = undefined) {
  let mix
  for (const { id, at } of files) {
    const sample = await read(id)
    if (!goesOn()) return null
    if (!sample) continue
    rate ??= sample.rate
    const from = Math.round(at * rate)
    const step = sample.rate / rate
    const end = Math.min(MOST_S * rate, from + Math.floor(sample.channels[0].length / step))
    if (!mix || end > mix.length) {
      const longer = new Float32Array(Math.max(end, 0))
      if (mix) longer.set(mix)
      mix = longer
    }
    for (const data of sample.channels) for (let i = from; i < end; i++) mix[i] += data[Math.floor((i - from) * step)] / sample.channels.length
  }
  if (!mix?.length) return null
  let peak = 0
  for (const v of mix) peak = Math.max(peak, Math.abs(v))
  if (peak > 1) for (let i = 0; i < mix.length; i++) mix[i] /= peak
  return { rate, channels: [mix] }
}

/** Two mono recordings as one in stereo, as long as the longer one. */
export function joinSides(left, right) {
  const frames = Math.max(left.channels[0].length, right.channels[0].length)
  return { rate: left.rate, channels: [left, right].map(({ channels: [data] }) => {
    const side = new Float32Array(frames)
    side.set(data)
    return side
  }) }
}

/**
 * Listens to the parts of a song in a worker of its own. `hear(part, audio)` takes one of `hearPart`, `likely()` gives the numbers of
 * `beats_parts_likely`, none if there is no beat, and `close()` ends it. After `signal` nothing is found any more.
 */
export function beatsOfParts(signal) {
  const worker = new Worker(new URL('./beats-worker.js', import.meta.url), { type: 'module' })
  const ask = (message, move = []) => new Promise((resolve, reject) => {
    const stop = () => resolve([])
    if (signal.aborted) return stop()
    signal.addEventListener('abort', stop, { once: true })
    worker.onerror = (event) => reject(Error(workerFault(event)))
    worker.onmessage = ({ data }) => {
      signal.removeEventListener('abort', stop)
      if (data.error) reject(Error(data.error))
      else resolve(data.words ?? [])
    }
    worker.postMessage(message, move)
  })
  return {
    hear: (part, audio) => ask({ part, ...audio }, audio.channels.map((data) => data.buffer)),
    likely: () => ask({ likely: true }),
    close: () => worker.terminate(),
  }
}

/** What a search gives, or `none`: the files open without a tempo or a key too. */
async function found(search, none) {
  try {
    return await search()
  } catch (error) {
    console.warn('The tracks were not recognised.', error)
    return none
  }
}

/**
 * Does what `app_song_files_job` asks for. `host` has the page's own ways to do that; see `runTidyJob`. Closing the window ends
 * the job, and joined files that the song did not take are dropped again.
 */
export async function runSongFilesJob(host, beats = beatsOfParts) {
  const text = host.job()
  if (!text) return
  const { make, drums, kick, snare, bass, all, tones, pairs } = JSON.parse(text)
  const goesOn = () => host.job() === text
  if (make) return join(host, pairs, goesOn)

  const stop = new AbortController()
  const look = setInterval(() => goesOn() || stop.abort(), LOOK_AGAIN_MS)
  try {
    const words = await found(async () => {
      const ears = beats(stop.signal)
      let rate
      try {
        // One after another, so that only one mix is in memory. Without drums everything has the beat.
        for (const [part, files] of Object.entries({ hits: drums.length ? drums : all, kick, snare, bass, all: drums.length ? all : [] })) {
          const mix = files.length && await together(files, host.read, goesOn, rate)
          if (!goesOn()) return []
          rate ??= mix?.rate
          if (mix) await ears.hear(part, mix)
        }
        return await ears.likely()
      } finally {
        ears.close()
      }
    }, [])
    const { key, runnerUp } = await found(async () => {
      const mix = goesOn() && await together(tones, host.read, goesOn)
      return mix ? host.key(mix, stop.signal) : {}
    }, {})
    if (goesOn()) host.done([], [key?.[0] ?? -1, key?.[1] ?? 0, key?.[2] ?? 0, runnerUp?.[2] ?? 0, ...words])
  } finally {
    clearInterval(look)
  }
}

async function join(host, pairs, goesOn) {
  const made = []
  try {
    for (const { left, right, name } of pairs) {
      const sides = [await host.read(left), await host.read(right)]
      if (!goesOn()) return
      if (!sides[0] || !sides[1]) throw Error(`The sound of ${name} is missing in storage.`)
      const sample = joinSides(...sides)
      made.push([await host.add(name, sample), sample])
    }
    // All at once: the engine asks for every new file right after the song takes them.
    if (goesOn() && host.done(made.map(([id]) => id))) await Promise.all(made.splice(0).map(([id, sample]) => host.keep(id, sample)))
  } finally {
    for (const [id] of made) host.drop(id)
    if (goesOn()) host.done([])
  }
}
