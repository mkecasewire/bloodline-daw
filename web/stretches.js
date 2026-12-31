// Makes the audio of clips that follow the song's tempo or have another pitch. The app says what to make and how soon, and plays the clips at another speed until it is ready. A long recording can be heard before all of it is done: what
// is missing then sounds as if nothing had been stretched.
import { blend, join, partFrames, wayThrough } from './stretch-loop.js'
import { breathe } from './wasm.js'

// Seconds of the result from which it is worth hearing the beginning before the end is there.
const LONG_S = 15
// Seconds of the recording that are stretched rather than begin somewhere else, which would cost a seam.
const NEAR_S = 15
// Seconds of the recording before a beginning in the middle, for the stretching to settle.
const BEFORE_S = 0.5
// Seconds of the blend where two pieces meet that were not made in one go.
const SEAM_S = 0.03
// Seconds of the short crossfade where the playhead catches up with unfinished work.
const CATCHUP_FADE_S = 0.015
// Frames of a recording that are stretched at once, about a tenth of a second of work.
const STEP = 1 << 16
// Frames per stored output chunk, keeping memory bounded regardless of recording length or count.
const CHUNK_FRAMES = 1 << 16
// Default limit on in-memory output chunks across all active jobs when a chunk cache is attached.
const DEFAULT_MAX_BYTES = 16 * 1024 * 1024
// Frames that are filled in before the page may go on.
const FILL = 1 << 17
// What was left out before the playhead comes after everything that is still to be heard.
const PASSED_S = 1e6

export function startWorker(question) {
  const worker = new Worker(new URL('./stretch-worker.js', import.meta.url), { type: 'module' })
  worker.postMessage(question)
  return {
    step: (channels) => new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) => resolve(data)
      worker.onerror = (event) => reject(Error(event.message?.replace(/^Uncaught Error: /, '') || 'a background task failed'))
      worker.postMessage(channels, channels.map((data) => data.buffer))
    }),
    stop: () => worker.terminate(),
  }
}

/** How many to make at once: one core stays free for the page, and half of them while the song plays. */
export function workersFor(playing, cores = globalThis.navigator?.hardwareConcurrency || 2) {
  return Math.max(1, Math.min(6, playing ? Math.floor(cores / 2) : cores - 1))
}

/** The numbers of `app_stretch_next`, as `createStretches` takes them. */
export function stretchRows(words) {
  return Array.from({ length: words.length / 13 }, (_, i) => {
    const [id, sample, speed, semitones, from, dur, part, at, wait, covered, heard, silent, mode] = words.subarray(13 * i)
    return { id, sample, speed, semitones, from, dur, part: !!part, at, wait, covered: !!covered, heard, silent, mode }
  })
}

// Only audio whose speed changes on the way has a map.
const bent = (map) => (map.length ? { map } : {})

// How long the engine keeps audio that the project no longer uses: a cell of the launcher plays its old window to the end.
const KEEP_MS = 30000

const progressKey = ({ sourceKey, source, change: { speed, semitones, mode, from, dur, loop, map } }) =>
  `stretch:${sourceKey}:${source}:${speed}:${semitones}:${from}:${dur}:${loop ? 1 : 0}${mode ? `:mode ${mode}` : ''}${map ? `:${Array.from(map).join()}` : ''}`

/**
 * `app` has `ready()`, the ids of the stretched audio in the project, and `next()`, what to make as
 * `{ id, sample, speed, semitones, from, dur, part, at, wait, covered, heard, silent, mode }`: `dur` seconds from `from` as a `part` or as
 * a loop without a seam, or the whole recording if `dur` is 0. It is needed in `wait` seconds, first from second `at` of the
 * recording on, `covered` tells that something else plays meanwhile, and `heard` and `silent` clips wait altogether.
 * `map(id)` is how the speed of one changes on the way, as `wayThrough` takes it, and empty if it does not.
 * `started(id, frames)` says that a part can be played, `done(id, frames)` that it is complete, and `drop(id)` that it is lost.
 * `wasm()` resolves to stretch.wasm as a module and `room()` is how many steps to do at once. `work(question)` returns
 * `{ step, stop }`, see `openStretch`. `cache` is an optional chunk/progress store (see `openRenders`) for bounded memory and resume.
 */
export function createStretches({
  app, store, audio, wasm, report,
  cache = null, maxBytes = DEFAULT_MAX_BYTES,
  room = () => 1, work = startWorker, later = setTimeout, now = () => performance.now(),
}) {
  // Finished audio until the store has it, and what is played before it is complete.
  const fresh = new Map()
  // The stretched audio that was in the project last time and is in storage.
  let known = new Set()
  // By id, everything that is to be made.
  const jobs = new Map()
  // Active jobs by progress key, so chunk eviction can check persisted state.
  const jobByKey = new Map()
  // Bounded LRU of output chunks across all active jobs.
  const chunkLru = new Map()
  let chunkBytes = 0
  let steps = 0
  // When the app was last asked what to make.
  let asked = 0
  // How many clips wait, from the last answer of the app.
  let left = { heard: 0, silent: 0, any: 0 }
  const moved = []

  // The frame of the result where a job is needed first.
  const target = ({ at, change, rate, way }) => Math.max(0, Math.round(way.result((at - change.from) * rate)))

  const chunkLen = (job, index) => Math.min(CHUNK_FRAMES, Math.max(0, job.frames - index * CHUNK_FRAMES))
  const chunkKey = (job, index) => `${job.key}#${index}`

  function touchChunk(cKey, entry) {
    chunkLru.delete(cKey)
    chunkLru.set(cKey, entry)
  }

  function putLru(job, index, data) {
    const cKey = chunkKey(job, index)
    const bytes = data.reduce((sum, ch) => sum + ch.byteLength, 0)
    const prev = chunkLru.get(cKey)
    if (prev) chunkBytes -= prev.bytes
    touchChunk(cKey, { jobKey: job.key, index, data, bytes })
    chunkBytes += bytes
    evictChunks()
  }

  function evictChunks(protect = null) {
    if (!cache || chunkBytes <= maxBytes) return
    for (const [cKey, entry] of [...chunkLru.entries()]) {
      if (chunkBytes <= maxBytes) break
      if (protect?.has(cKey)) continue
      const owner = jobByKey.get(entry.jobKey)
      // Only evict chunks that are already persisted (or whose job is gone).
      if (owner && !owner.persistedChunks.has(entry.index)) continue
      chunkLru.delete(cKey)
      chunkBytes -= entry.bytes
    }
  }

  function dropJobLru(job) {
    if (!job.key) return
    const prefix = `${job.key}#`
    for (const [cKey, entry] of [...chunkLru.entries()]) {
      if (cKey.startsWith(prefix)) {
        chunkLru.delete(cKey)
        chunkBytes -= entry.bytes
      }
    }
  }

  async function loadChunk(job, index) {
    const cKey = chunkKey(job, index)
    const cached = chunkLru.get(cKey)
    if (cached) {
      touchChunk(cKey, cached)
      return cached.data
    }
    if (cache && job.persistedChunks.has(index)) {
      const stored = await cache.getChunk(job.key, index)
      if (stored && stored.length === job.sides && stored[0]?.length === chunkLen(job, index)) {
        putLru(job, index, stored)
        return stored
      }
      job.persistedChunks.delete(index)
    }
    const len = chunkLen(job, index)
    const blank = Array.from({ length: job.sides }, () => new Float32Array(len))
    putLru(job, index, blank)
    return blank
  }

  function trimDone(job, missingIndices) {
    if (!missingIndices.size) return
    const next = []
    for (const [a, b] of job.done) {
      let segStart = null
      for (let pos = a; pos < b;) {
        const idx = Math.floor(pos / CHUNK_FRAMES)
        const segEnd = Math.min(b, (idx + 1) * CHUNK_FRAMES)
        if (!missingIndices.has(idx)) {
          if (segStart === null) segStart = pos
        } else if (segStart !== null) {
          next.push([segStart, pos])
          segStart = null
        }
        pos = segEnd
      }
      if (segStart !== null) next.push([segStart, b])
    }
    job.done = next
  }

  function handlePersistFailure() {
    // QuotaExceededError clears the entire processed cache, so every active job must drop evicted persisted ranges.
    for (const active of jobs.values()) {
      active.persistFailed = true
      const evicted = new Set([...active.persistedChunks].filter((idx) => !chunkLru.has(chunkKey(active, idx))))
      active.persistedChunks.clear()
      trimDone(active, evicted)
    }
  }

  async function saveChunk(job, index, data, protect) {
    putLru(job, index, data)
    if (!cache || job.persistFailed) return
    const ok = await cache.putChunk(job.key, index, data)
    if (!ok) {
      handlePersistFailure()
      return
    }
    if (job.persistFailed) return
    job.persistedChunks.add(index)
    evictChunks(protect)
  }

  async function saveProgress(job) {
    if (!cache || job.persistFailed || job.change.loop) return
    const meta = {
      version: 1,
      rate: job.rate,
      sides: job.sides,
      frames: job.frames,
      sourceFrames: job.sourceFrames,
      chunkFrames: CHUNK_FRAMES,
      done: job.done,
      blended: [...job.blended],
      tails: [...job.tails.entries()],
    }
    const ok = await cache.putProgress(job.key, meta)
    if (!ok) handlePersistFailure()
  }

  async function readOutput(job, from, count) {
    const out = Array.from({ length: job.sides }, () => new Float32Array(count))
    let written = 0
    while (written < count) {
      const pos = from + written
      const idx = Math.floor(pos / CHUNK_FRAMES)
      const off = pos % CHUNK_FRAMES
      const take = Math.min(count - written, chunkLen(job, idx) - off)
      if (take <= 0) break
      const chunk = await loadChunk(job, idx)
      for (let side = 0; side < job.sides; side++) {
        out[side].set(chunk[side].subarray(off, off + take), written)
      }
      written += take
    }
    return out
  }

  async function writeOutput(job, from, piece) {
    const total = piece[0].length
    const protect = new Set()
    for (let p = from; p < from + total; p += CHUNK_FRAMES) {
      protect.add(chunkKey(job, Math.floor(p / CHUNK_FRAMES)))
    }
    let written = 0
    while (written < total) {
      const pos = from + written
      const idx = Math.floor(pos / CHUNK_FRAMES)
      const off = pos % CHUNK_FRAMES
      const take = Math.min(total - written, chunkLen(job, idx) - off)
      if (take <= 0) break
      const chunk = await loadChunk(job, idx)
      for (let side = 0; side < job.sides; side++) {
        chunk[side].set(piece[side].subarray(written, written + take), off)
      }
      await saveChunk(job, idx, chunk, protect)
      written += take
    }
  }

  async function sourceSlice(job, from, count) {
    const want = Math.max(0, Math.min(count, job.sourceFrames - from))
    if (job.partChannels) {
      return job.partChannels.map((data) => data.slice(from, from + want))
    }
    const absFrom = job.partStart + from
    if (store.sampleRange) {
      const got = await store.sampleRange(job.source, absFrom, want)
      if (!got) throw Error('its recording is missing from storage')
      return got.channels.map((data) => (data.length === want ? data : data.slice(0, want)))
    }
    const sample = await store.sample(job.source)
    if (!sample) throw Error('its recording is missing from storage')
    return sample.channels.map((data) => data.slice(absFrom, absFrom + want))
  }

  async function resampleSlice(job, outFrom, count) {
    if (count <= 0) return Array.from({ length: job.sides }, () => new Float32Array(0))
    const { way } = job
    const srcStart = Math.max(0, Math.floor(way.source(outFrom)))
    const srcEnd = Math.min(job.sourceFrames, Math.ceil(way.source(outFrom + count)) + 2)
    const src = await sourceSlice(job, srcStart, Math.max(0, srcEnd - srcStart))
    return src.map((from) => {
      const out = new Float32Array(count)
      for (let i = 0; i < count; i++) {
        const place = way.source(outFrom + i) - srcStart
        const whole = Math.floor(place)
        const x = from[whole] ?? 0
        out[i] = x + ((from[whole + 1] ?? 0) - x) * (place - whole)
      }
      return out
    })
  }

  function missing({ done, frames }) {
    const gaps = []
    let at = 0
    for (const [from, to] of [...done, [frames, frames]]) {
      if (from > at) gaps.push([at, from])
      at = to
    }
    return gaps
  }

  function add(job, from, to) {
    const all = []
    for (const [a, b] of [...job.done, [from, to]].sort((x, y) => x[0] - y[0])) {
      const last = all.at(-1)
      if (last && a <= last[1]) last[1] = Math.max(last[1], b)
      else all.push([a, b])
    }
    job.done = all
  }

  // The frame of the result where the job should go on: the first one missing from where it is needed, or a little before.
  function goal(job) {
    const from = target(job)
    const gaps = missing(job)
    const gap = gaps.find(([, to]) => to > from)
    if (!gap) return gaps[0][0]
    return from - gap[0] < (NEAR_S * job.rate) / job.change.speed ? gap[0] : from
  }

  // Seconds until a job would be heard as if it was not stretched. That of least goes on first, so that all that sounds
  // together gets on together.
  function urgency(job) {
    if (!job.frames) return job.wait
    const from = target(job)
    const range = job.done.find(([a, b]) => a <= from && b > from)
    if (!range) return job.wait
    return range[1] < job.frames ? job.wait + (range[1] - from) / job.rate : job.wait + PASSED_S
  }

  function pump() {
    const free = [...jobs.values()].filter((job) => !job.busy && !job.finished)
    free.sort((a, b) => urgency(a) - urgency(b))
    for (const job of free) {
      if (steps >= room()) return
      steps++
      job.busy = true
      step(job).catch((error) => {
        if (jobs.get(job.id) !== job) return
        report(`A clip could not be stretched, so it plays at another pitch: ${error.message}.`)
        discard(job)
        app.done(job.id, 0)
      }).finally(() => {
        steps--
        job.busy = false
        for (const tell of moved.splice(0)) tell()
        // The playhead moves on, or the marker was put somewhere else.
        if (now() - asked > 1000) sync()
        else pump()
      })
    }
  }

  const gone = (job) => jobs.get(job.id) !== job

  async function step(job) {
    if (!job.opened) await open(job)
    if (gone(job)) return
    if (job.change.loop) return makeLoop(job)
    if (job.run && strays(job)) {
      const { at, held, seam } = job.run
      // What would have come next, for the blend when somebody goes on from here.
      if (held[0]?.length >= seam) job.tails.set(at, held.map((data) => data.slice(0, seam)))
      endRun(job)
    }
    if (!job.run && missing(job).length) beginRun(job)
    if (job.run) await goOn(job)
    if (!gone(job) && !missing(job).length) await finish(job)
  }

  async function restoreProgress(job) {
    if (!cache?.getProgress || job.change.loop) return
    const saved = await cache.getProgress(job.key)
    if (
      !saved ||
      saved.version !== 1 ||
      saved.rate !== job.rate ||
      saved.sides !== job.sides ||
      saved.frames !== job.frames ||
      saved.sourceFrames !== job.sourceFrames ||
      saved.chunkFrames !== CHUNK_FRAMES ||
      !Array.isArray(saved.done)
    ) return

    const present = new Set()
    const verified = []
    for (const [a, b] of saved.done) {
      if (!(a >= 0 && b > a && b <= job.frames)) continue
      const firstIdx = Math.floor(a / CHUNK_FRAMES)
      const lastIdx = Math.floor((b - 1) / CHUNK_FRAMES)
      for (let idx = firstIdx; idx <= lastIdx; idx++) {
        if (present.has(idx)) continue
        const chunk = await cache.getChunk(job.key, idx)
        if (chunk && chunk.length === job.sides && chunk[0]?.length === chunkLen(job, idx)) {
          present.add(idx)
          job.persistedChunks.add(idx)
        }
      }
      let segStart = null
      for (let pos = a; pos < b;) {
        const idx = Math.floor(pos / CHUNK_FRAMES)
        const segEnd = Math.min(b, (idx + 1) * CHUNK_FRAMES)
        if (present.has(idx)) {
          if (segStart === null) segStart = pos
        } else if (segStart !== null) {
          verified.push([segStart, pos])
          segStart = null
        }
        pos = segEnd
      }
      if (segStart !== null) verified.push([segStart, b])
    }
    for (const [a, b] of verified) add(job, a, b)
    if (Array.isArray(saved.blended)) job.blended = new Set(saved.blended)
    if (Array.isArray(saved.tails)) {
      for (const [k, v] of saved.tails) {
        if (Array.isArray(v) && v.length === job.sides) {
          job.tails.set(k, v.map((ch) => (ch instanceof Float32Array ? ch : new Float32Array(ch))))
        }
      }
    }
  }

  async function fingerprintSource(job) {
    const n = job.sourceFrames
    const take = Math.min(64, n)
    const spots = n <= take * 3 ? [0] : [0, Math.floor(n / 2), n - take]
    let h = 0x811c9dc5
    const mix = (x) => {
      h = Math.imul(h ^ (x | 0), 0x01000193) >>> 0
    }
    mix(job.rate)
    mix(job.sides)
    mix(n)
    const view = new Float32Array(1)
    const bits = new Int32Array(view.buffer)
    for (const at of spots) {
      const len = n <= take * 3 ? n : take
      const part = await sourceSlice(job, at, len)
      for (const side of part) {
        for (let i = 0; i < side.length; i++) {
          view[0] = side[i]
          mix(bits[0])
        }
      }
    }
    const song = store.song?.()
    return `${song ?? ''}:${h.toString(16).padStart(8, '0')}`
  }

  async function open(job) {
    const module = await wasm()
    job.module = module
    let sourceKey = null
    if (store.sampleInfo && store.sampleRange) {
      const info = await store.sampleInfo(job.source)
      if (!info) throw Error('its recording is missing from storage')
      const { start, count } = partFrames(job.change, { rate: info.rate, channels: [{ length: info.frames }] })
      job.rate = info.rate
      job.sides = info.channels
      job.partStart = start
      job.sourceFrames = count
      if (info.key !== undefined) {
        const song = store.song?.()
        sourceKey = song !== undefined ? `${song}:${info.key}` : info.key
      }
      if (info.format === 'flac') {
        // Unpack FLAC once for the lifetime of this job rather than per step.
        const sample = await store.sample(job.source)
        if (!sample) throw Error('its recording is missing from storage')
        job.partChannels = job.change.dur > 0
          ? sample.channels.map((data) => data.slice(start, start + count))
          : sample.channels
        job.partStart = 0
      } else if (job.change.dur > 0) {
        const part = await store.sampleRange(job.source, start, count)
        if (!part) throw Error('its recording is missing from storage')
        job.partChannels = part.channels.map((data) => data.slice(0, count))
        job.partStart = 0
      }
    } else {
      const sample = await store.sample(job.source)
      if (!sample) throw Error('its recording is missing from storage')
      const { start, count } = partFrames(job.change, sample)
      job.rate = sample.rate
      job.sides = sample.channels.length
      job.sourceFrames = count
      job.partStart = 0
      // Keep the sample (or just the requested part) once per job instead of re-reading per step.
      job.partChannels = job.change.dur > 0
        ? sample.channels.map((data) => data.slice(start, start + count))
        : sample.channels
    }
    if (gone(job)) return
    if (sourceKey === null) sourceKey = await fingerprintSource(job)
    if (gone(job)) return
    job.key = progressKey({ sourceKey, source: job.source, change: job.change })
    jobByKey.set(job.key, job)
    job.opened = true
    if (job.change.loop) return
    const { speed, map } = job.change
    job.way = wayThrough(job.change, job.rate)
    // As stretch.wasm counts them.
    job.frames = map ? Math.round(map.at(-1) * job.rate) : Math.floor(job.sourceFrames * (1 / speed) + 0.5)
    await restoreProgress(job)
  }

  /** A worker for a job, whose steps end without a result when it is stopped. */
  function hire(question) {
    const worker = work(question)
    let end
    const over = new Promise((resolve) => (end = resolve))
    return {
      step: (channels) => Promise.race([worker.step(channels), over]),
      stop() {
        worker.stop()
        end()
      },
    }
  }

  async function makeLoop(job) {
    const { module, change, rate, sides, sourceFrames } = job
    job.run = hire({ module, change, rate, sides })
    const channels = await sourceSlice(job, 0, sourceFrames)
    if (gone(job)) return
    const made = await job.run.step(channels)
    if (gone(job)) return
    job.frames = made[0].length
    await writeOutput(job, 0, made)
    endRun(job)
    await finish(job)
  }

  /** Begins to stretch one gap, from the goal to the next frames that are done. */
  function beginRun(job) {
    const { module, change, frames, way, rate, sides, sourceFrames } = job
    const from = goal(job)
    const seam = Math.round(SEAM_S * rate)
    const next = missing(job).find(([, to]) => to > from)[1]
    // What begins with a blend is replaced as far as that goes.
    const end = Math.min(frames, job.blended.has(next) ? next + seam : next)
    const to = Math.min(frames, end + seam)
    // The stretching starts a little earlier.
    const first = from ? Math.max(0, Math.round(way.source(from) - BEFORE_S * rate)) : 0
    const last = to === frames ? sourceFrames : Math.min(sourceFrames, Math.ceil(way.source(to)) + rate)
    const question = {
      module, change: { ...change, ...bent(way.part(first, last)) }, rate, sides,
      frames: last - first, skip: from - Math.round(way.result(first)), count: to - from,
    }
    job.run = { ...hire(question), from, at: from, end, to, seam, fed: first, last, held: [] }
  }

  function endRun(job) {
    job.run?.stop()
    job.run = null
  }

  // Whether a job is at work far from where it is needed now.
  function strays(job) {
    const to = goal(job)
    return to < job.run.at || to > job.run.at + (NEAR_S * job.rate) / job.change.speed
  }

  async function goOn(job) {
    const { run, rate, sides } = job
    const from = run.fed
    run.fed = Math.min(run.last, from + STEP)
    const slice = await sourceSlice(job, from, run.fed - from)
    if (gone(job)) return
    const made = await run.step(slice)
    if (gone(job)) return
    const ended = run.fed === run.last
    // Some is held back, so that a blend at the end lies in one piece.
    const all = join([run.held, made].filter((piece) => piece.length), sides)
    const ready = ended ? all[0].length : all[0].length - 2 * run.seam
    if (ready <= run.seam && !ended) return void (run.held = all)
    run.held = all.map((data) => data.slice(ready))
    await place(job, all.map((data) => data.subarray(0, ready)))
    if (gone(job)) return
    if (ended) {
      // Rounding may leave the last frame out.
      add(job, run.at, run.end)
      await saveProgress(job)
      endRun(job)
    }
    const { frames } = job
    const earlyBytes = frames * sides * 4
    const earlyFits = !cache || earlyBytes <= maxBytes
    const hasLargeEarly = [...jobs.values()].some((other) => other !== job && other.early && other.frames * other.sides * 4 > maxBytes)
    if (!job.early && !ended && (earlyFits || !hasLargeEarly) && frames > LONG_S * rate && !job.covered && rate === audio.sampleRate?.()) {
      job.early = true
      startEarly(job)
    }
  }

  /** Puts the next piece where it belongs. It goes on from what is there and ends in what is there. */
  async function place(job, piece) {
    const { from, at, end, seam } = job.run
    const { length } = piece[0]
    if (!length) return
    const cut = (a, b) => piece.map((data) => data.subarray(a, b))
    const put = (made, a) => made.forEach((data, side) => piece[side].set(data, a))
    if (at === from && from > 0) {
      const start = Math.min(seam, length)
      const tail = job.tails.get(from)?.map((data) => data.subarray(0, start))
      const prev = tail ?? await readOutput(job, at, start)
      put(blend(prev, cut(0, start)), 0)
      if (!tail) job.blended.add(from)
    }
    if (at + length > end) {
      const overlap = at + length - end
      const oldEnd = await readOutput(job, end, overlap)
      put(blend(cut(end - at, length), oldEnd), end - at)
    }
    const wasFailed = job.persistFailed
    await writeOutput(job, at, piece)
    job.run.at = at + length
    if (wasFailed || !job.persistFailed) {
      add(job, at, at + length)
    } else {
      for (let pos = at; pos < at + length;) {
        const idx = Math.floor(pos / CHUNK_FRAMES)
        const segEnd = Math.min(at + length, (idx + 1) * CHUNK_FRAMES)
        if (chunkLru.has(chunkKey(job, idx))) add(job, pos, segEnd)
        pos = segEnd
      }
    }
    await saveProgress(job)
    if (job.started) {
      if (job.catchupTail && job.catchupAt !== undefined) {
        audio.patch(job.id, job.catchupAt, job.catchupTail)
        job.catchupTail = null
        job.catchupAt = undefined
      }
      if (at + length < end) {
        const fade = Math.min(Math.round(CATCHUP_FADE_S * job.rate), length)
        if (fade > 0) {
          const fallback = await resampleSlice(job, at + length - fade, fade)
          const patched = piece.map((data) => data.slice())
          const faded = blend(cut(length - fade, length), fallback)
          faded.forEach((data, side) => patched[side].set(data, length - fade))
          job.catchupAt = at + length - fade
          job.catchupTail = piece.map((data) => data.slice(length - fade))
          audio.patch(job.id, at, patched)
        } else {
          audio.patch(job.id, at, piece)
        }
      } else {
        audio.patch(job.id, at, piece)
      }
    }
  }

  /** Lets what is there be heard, with the recording at another speed in all other places. */
  async function startEarly(job) {
    const { rate, sides, frames } = job
    const channels = Array.from({ length: sides }, () => new Float32Array(frames))
    // Copy already stretched ranges from chunks.
    for (const [a, b] of job.done) {
      const part = await readOutput(job, a, b - a)
      if (gone(job) || job.finished) return
      part.forEach((data, side) => channels[side].set(data, a))
    }
    const fadeLen = Math.round(CATCHUP_FADE_S * rate)
    const fillStep = cache ? STEP : FILL
    for (let at = 0; at < frames; at += fillStep) {
      await breathe()
      if (gone(job) || job.finished) return
      for (const [a, b] of missing(job)) {
        const start = Math.max(a, at)
        const stop = Math.min(b, at + fillStep)
        if (stop <= start) continue
        const fill = await resampleSlice(job, start, stop - start)
        if (gone(job) || job.finished) return
        const edgeFade = Math.min(fadeLen, Math.floor((b - a) / 2))
        for (let side = 0; side < sides; side++) {
          const dst = channels[side]
          const src = fill[side]
          for (let i = 0; i < src.length; i++) {
            const pos = start + i
            let v = src[i]
            if (a > 0 && edgeFade > 0 && pos < a + edgeFade) {
              const t = (pos - a + 1) / (edgeFade + 1)
              const prev = dst[a - 1] ?? 0
              v = prev * (1 - t) + v * t
            } else if (b < frames && edgeFade > 0 && pos >= b - edgeFade) {
              const t = (b - pos) / (edgeFade + 1)
              const next = dst[b] ?? 0
              v = next * (1 - t) + v * t
            }
            dst[pos] = v
          }
        }
      }
    }
    // Refresh any stretched chunks completed while filling the fallback gaps.
    for (const [a, b] of job.done) {
      const part = await readOutput(job, a, b - a)
      if (gone(job) || job.finished) return
      part.forEach((data, side) => channels[side].set(data, a))
    }
    fresh.set(job.id, { rate, channels })
    // The engine has it before a plan names it, so that the clip never falls silent. Pieces go to it from now on.
    job.started = true
    await audio.provide(job.id)
    if (!gone(job) && !job.finished) app.started(job.id, job.frames)
  }

  async function finish(job) {
    const { id, rate, sides, frames } = job
    job.finished = true
    job.partChannels = null
    const dropKey = () => {
      if (job.key && jobByKey.get(job.key) === job) jobByKey.delete(job.key)
      dropJobLru(job)
    }
    // If the store supports chunked writes, avoid assembling a second full recording in RAM.
    if (store.putSampleChunks) {
      jobs.delete(id)
      // Name the audio in the project before writing to the store, so an autosave during the write keeps it.
      if (!app.done(id, frames)) {
        dropKey()
        if (cache?.dropChunks && job.key) cache.dropChunks(job.key).catch(() => {})
        return forgetAudio(id)
      }
      known.add(id)
      if (job.started) {
        if (audio.sampleRate?.() !== rate) {
          audio.dropSample(id)
          fresh.delete(id)
        } else if (job.catchupTail && job.catchupAt !== undefined) {
          audio.patch(id, job.catchupAt, job.catchupTail)
          job.catchupTail = null
          job.catchupAt = undefined
        }
      }
      const stored = await store.putSampleChunks(id, {
        rate, sides, frames, chunkFrames: CHUNK_FRAMES,
        readChunk: (idx) => loadChunk(job, idx),
      })
      dropKey()
      if (stored === false && !store.has(id)) {
        app.drop(id)
        known.delete(id)
        if (cache?.dropChunks && job.key) cache.dropChunks(job.key).catch(() => {})
        return forgetAudio(id)
      }
      fresh.delete(id)
      if (cache?.dropChunks && job.key) cache.dropChunks(job.key).catch(() => {})
      await audio.provide(id)
      sync()
      return
    }
    const channels = await readOutput(job, 0, frames)
    const whole = { rate, channels }
    // An output that was opened meanwhile may run at another rate, where pieces do not fit.
    if (job.started && audio.sampleRate?.() !== whole.rate) audio.dropSample(id)
    fresh.set(id, whole)
    await audio.provide(id)
    if (gone(job)) return
    jobs.delete(id)
    dropKey()
    if (!app.done(id, frames)) return forgetAudio(id)
    known.add(id)
    // Now that the project names it: a save forgets audio that it does not.
    store.putSample(id, whole).finally(() => {
      fresh.delete(id)
      if (cache?.dropChunks && job.key) cache.dropChunks(job.key).catch(() => {})
    })
    // The page may be in the background, where nothing else asks for more.
    sync()
  }

  function forgetAudio(id) {
    if (fresh.delete(id)) later(() => audio.dropSample(id), 1000)
  }

  function discard(job) {
    endRun(job)
    job.partChannels = null
    jobs.delete(job.id)
    if (job.key && jobByKey.get(job.key) === job) jobByKey.delete(job.key)
    dropJobLru(job)
    forgetAudio(job.id)
  }

  /** Call after every change of the project, before its plan is read, and when the playhead jumps. */
  function sync() {
    const ready = new Set()
    for (const id of app.ready()) {
      if (known.has(id) || store.has(id)) ready.add(id)
      else app.drop(id)
    }
    // The engine may still be fading out what used them.
    for (const id of known) if (!ready.has(id)) later(() => audio.dropSample(id), KEEP_MS)
    known = ready
    asked = now()
    const rows = app.next()
    left = { heard: rows[0]?.heard ?? 0, silent: rows[0]?.silent ?? 0, any: rows.length }
    const ids = new Set(rows.map((row) => row.id))
    for (const job of [...jobs.values()]) if (!ids.has(job.id)) discard(job)
    for (const { id, sample, speed, semitones, from, dur, part, at, wait, covered, mode } of rows) {
      if (!jobs.has(id)) {
        const change = { speed, semitones, mode, from, dur, loop: !!dur && !part, ...bent(app.map(id)) }
        const job = {
          id, source: sample, change, key: null,
          done: [], tails: new Map(), blended: new Set(), persistedChunks: new Set(),
          frames: 0, rate: 0, sides: 0, partStart: 0, sourceFrames: 0,
          partChannels: null, opened: false, persistFailed: false,
          run: null, catchupTail: null, catchupAt: undefined,
        }
        jobs.set(id, job)
      }
      Object.assign(jobs.get(id), { at, wait, covered })
    }
    pump()
  }

  const waits = (what) => (what === 'all' ? left.any : what === 'clips' ? left.heard + left.silent : left.heard)

  return {
    sync,
    /** Finished audio that is not in the store yet, and what is played before it is complete. */
    sample: (id) => fresh.get(id),
    /** Whether anything is missing for all there is, for the `clips` of the song, or only for those that are `heard`. */
    busy(what = 'all') {
      sync()
      return waits(what) > 0
    },
    /** Resolves once nothing of that is missing any more. */
    async settled(what = 'all') {
      for (sync(); waits(what); sync()) await new Promise((resolve) => moved.push(resolve))
    },
    /** Forgets everything, before another project takes over the ids. */
    forget() {
      for (const job of [...jobs.values()]) discard(job)
      known = new Set()
      chunkLru.clear()
      chunkBytes = 0
    },
  }
}
