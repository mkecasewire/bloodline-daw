// "Open as the tracks of one song…": listens to several recordings together for their beats and their key, and joins two mono
// files that are the left and right side of one track.

// More of a song tells nothing new.
const MOST_S = 600
const LOOK_AGAIN_MS = 250
const SAME_BEAT_S = 0.07

/** The recordings of `files` { id, at } together in mono, each `at` seconds after the first. Null if there is none. */
export async function together(files, read, goesOn = () => true) {
  let mix, rate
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

/** The numbers of `beats_finish` for a recording, from a worker of its own. None if there is no beat. */
export function beatsOf(audio, signal) {
  const worker = new Worker(new URL('./beats-worker.js', import.meta.url), { type: 'module' })
  return new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => resolve([]), { once: true })
    worker.onerror = (event) => reject(Error(event.message || 'The search for beats failed'))
    worker.onmessage = ({ data }) => {
      if (data.error) reject(Error(data.error))
      else if (data.words) resolve(data.words)
    }
    worker.postMessage(audio)
    worker.postMessage({ hints: [0, 0], turn: 1 })
  }).finally(() => worker.terminate())
}

/**
 * The beats `words` with the bars of `others`, where both agree on the beats. Drums alone often do not tell the first beat of a bar from the third,
 * but the chords do. Both are numbers of `beats_finish`.
 */
export function withBarsOf(words, others) {
  const [bar, count] = words
  if (others[0] !== bar) return words
  const votes = new Array(bar).fill(0)
  for (let i = 0, k = 0; i < count; i++) {
    const time = words[2 + i]
    while (k + 1 < others[1] && Math.abs(others[3 + k] - time) <= Math.abs(others[2 + k] - time)) k++
    if (others[1] && Math.abs(others[2 + k] - time) < SAME_BEAT_S) votes[(others[2 + others[1] + k] - words[2 + count + i] + bar) % bar]++
  }
  const most = Math.max(...votes)
  if (most * 2 <= count) return words
  const by = votes.indexOf(most)
  return Array.from(words, (word, i) => (i >= 2 + count && i < 2 + 2 * count ? (word + by) % bar : word))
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
export async function runSongFilesJob(host, beats = beatsOf) {
  const text = host.job()
  if (!text) return
  const { make, drums, all, tones, pairs } = JSON.parse(text)
  const goesOn = () => host.job() === text
  if (make) return join(host, pairs, goesOn)

  const stop = new AbortController()
  const look = setInterval(() => goesOn() || stop.abort(), LOOK_AGAIN_MS)
  try {
    const listen = (files) => found(async () => {
      const mix = await together(files, host.read, goesOn)
      return mix && !stop.signal.aborted ? beats(mix, stop.signal) : []
    }, [])
    let words = await listen(drums)
    if (goesOn() && drums.length < all.length) {
      const others = await listen(all)
      words = words[1] > 0 ? withBarsOf(words, others) : others
    }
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
