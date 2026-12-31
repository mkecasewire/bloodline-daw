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
// Frames of a recording that are stretched at once, about a tenth of a second of work.
const STEP = 1 << 16
// Frames that are filled in before the page may go on.
const FILL = 1 << 17
// What was left out before the playhead comes after everything that is still to be heard.
const PASSED_S = 1e6

function startWorker(question) {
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

/**
 * `app` has `ready()`, the ids of the stretched audio in the project, and `next()`, what to make as
 * `{ id, sample, speed, semitones, from, dur, part, at, wait, covered, heard, silent, mode }`: `dur` seconds from `from` as a `part` or as
 * a loop without a seam, or the whole recording if `dur` is 0. It is needed in `wait` seconds, first from second `at` of the
 * recording on, `covered` tells that something else plays meanwhile, and `heard` and `silent` clips wait altogether.
 * `map(id)` is how the speed of one changes on the way, as `wayThrough` takes it, and empty if it does not.
 * `started(id, frames)` says that a part can be played, `done(id, frames)` that it is complete, and `drop(id)` that it is lost.
 * `wasm()` resolves to stretch.wasm as a module and `room()` is how many steps to do at once. `work(question)` returns
 * `{ step, stop }`, see `openStretch`.
 */
export function createStretches({ app, store, audio, wasm, report, room = () => 1, work = startWorker, later = setTimeout, now = () => performance.now() }) {
  // Finished audio until the store has it, and what is played before it is complete.
  const fresh = new Map()
  // The stretched audio that was in the project last time and is in storage.
  let known = new Set()
  // By id, everything that is to be made.
  const jobs = new Map()
  let steps = 0
  // When the app was last asked what to make.
  let asked = 0
  // How many clips wait, from the last answer of the app.
  let left = { heard: 0, silent: 0, any: 0 }
  const moved = []

  // The frame of the result where a job is needed first.
  const target = ({ at, change, sample, way }) => Math.max(0, Math.round(way.result((at - change.from) * sample.rate)))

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
    return from - gap[0] < (NEAR_S * job.sample.rate) / job.change.speed ? gap[0] : from
  }

  // Seconds until a job would be heard as if it was not stretched. That of least goes on first, so that all that sounds
  // together gets on together.
  function urgency(job) {
    if (!job.frames) return job.wait
    const from = target(job)
    const range = job.done.find(([a, b]) => a <= from && b > from)
    if (!range) return job.wait
    return range[1] < job.frames ? job.wait + (range[1] - from) / job.sample.rate : job.wait + PASSED_S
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
    if (!job.sample) await open(job)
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

  async function open(job) {
    const [module, sample] = await Promise.all([wasm(), store.sample(job.source)])
    if (!sample) throw Error('its recording is missing from storage')
    const { start, count } = partFrames(job.change, sample)
    job.module = module
    job.sample = { rate: sample.rate, channels: sample.channels.map((data) => data.subarray(start, start + count)) }
    if (job.change.loop) return
    const { speed, map } = job.change
    job.way = wayThrough(job.change, sample.rate)
    // As stretch.wasm counts them.
    job.frames = map ? Math.round(map.at(-1) * sample.rate) : Math.floor(count * (1 / speed) + 0.5)
    job.channels = sample.channels.map(() => new Float32Array(job.frames))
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
    const { module, change, sample: { rate, channels } } = job
    job.run = hire({ module, change, rate, sides: channels.length })
    const made = await job.run.step(channels.map((data) => data.slice()))
    if (gone(job)) return
    job.channels = made
    job.frames = job.channels[0].length
    endRun(job)
    await finish(job)
  }

  /** Begins to stretch one gap, from the goal to the next frames that are done. */
  function beginRun(job) {
    const { module, change, frames, way, sample: { rate, channels } } = job
    const from = goal(job)
    const seam = Math.round(SEAM_S * rate)
    const next = missing(job).find(([, to]) => to > from)[1]
    // What begins with a blend is replaced as far as that goes.
    const end = Math.min(frames, job.blended.has(next) ? next + seam : next)
    const to = Math.min(frames, end + seam)
    // The stretching starts a little earlier.
    const first = from ? Math.max(0, Math.round(way.source(from) - BEFORE_S * rate)) : 0
    const last = to === frames ? channels[0].length : Math.min(channels[0].length, Math.ceil(way.source(to)) + rate)
    const question = {
      module, change: { ...change, ...bent(way.part(first, last)) }, rate, sides: channels.length,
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
    return to < job.run.at || to > job.run.at + (NEAR_S * job.sample.rate) / job.change.speed
  }

  async function goOn(job) {
    const { run, sample: { rate, channels } } = job
    const from = run.fed
    run.fed = Math.min(run.last, from + STEP)
    const made = await run.step(channels.map((data) => data.slice(from, run.fed)))
    if (gone(job)) return
    const ended = run.fed === run.last
    // Some is held back, so that a blend at the end lies in one piece.
    const all = join([run.held, made].filter((piece) => piece.length), channels.length)
    const ready = ended ? all[0].length : all[0].length - 2 * run.seam
    if (ready <= run.seam && !ended) return void (run.held = all)
    run.held = all.map((data) => data.slice(ready))
    place(job, all.map((data) => data.subarray(0, ready)))
    if (ended) {
      // Rounding may leave the last frame out.
      add(job, run.at, run.end)
      endRun(job)
    }
    const { frames } = job
    if (!job.early && !ended && frames > LONG_S * rate && !job.covered && rate === audio.sampleRate?.()) {
      job.early = true
      startEarly(job)
    }
  }

  /** Puts the next piece where it belongs. It goes on from what is there and ends in what is there. */
  function place(job, piece) {
    const { from, at, end, seam } = job.run
    const { length } = piece[0]
    if (!length) return
    const old = (a, b) => job.channels.map((data) => data.subarray(at + a, at + b))
    const cut = (a, b) => piece.map((data) => data.subarray(a, b))
    const put = (made, a) => made.forEach((data, side) => piece[side].set(data, a))
    if (at === from && from > 0) {
      const start = Math.min(seam, length)
      const tail = job.tails.get(from)?.map((data) => data.subarray(0, start))
      put(blend(tail ?? old(0, start), cut(0, start)), 0)
      if (!tail) job.blended.add(from)
    }
    if (at + length > end) put(blend(cut(end - at, length), old(end - at, length)), end - at)
    job.channels.forEach((data, side) => data.set(piece[side], at))
    job.run.at = at + length
    add(job, at, at + length)
    if (job.started) audio.patch(job.id, at, piece)
  }

  /** Lets what is there be heard, with the recording at another speed in all other places. */
  async function startEarly(job) {
    const { way } = job
    for (let at = 0; at < job.frames; at += FILL) {
      await breathe()
      if (gone(job) || job.finished) return
      for (const [a, b] of missing(job)) {
        const stop = Math.min(b, at + FILL)
        for (let side = 0; side < job.channels.length; side++) {
          const from = job.sample.channels[side]
          const to = job.channels[side]
          for (let i = Math.max(a, at); i < stop; i++) {
            const place = way.source(i)
            const whole = Math.floor(place)
            const x = from[whole] ?? 0
            to[i] = x + ((from[whole + 1] ?? 0) - x) * (place - whole)
          }
        }
      }
    }
    fresh.set(job.id, { rate: job.sample.rate, channels: job.channels })
    // The engine has it before a plan names it, so that the clip never falls silent. Pieces go to it from now on.
    job.started = true
    await audio.provide(job.id)
    if (!gone(job) && !job.finished) app.started(job.id, job.frames)
  }

  async function finish(job) {
    const { id } = job
    job.finished = true
    const whole = { rate: job.sample.rate, channels: job.channels }
    // An output that was opened meanwhile may run at another rate, where pieces do not fit.
    if (job.started && audio.sampleRate?.() !== whole.rate) audio.dropSample(id)
    fresh.set(id, whole)
    await audio.provide(id)
    if (gone(job)) return
    jobs.delete(id)
    if (!app.done(id, job.frames)) return forgetAudio(id)
    known.add(id)
    // Now that the project names it: a save forgets audio that it does not.
    store.putSample(id, whole).finally(() => fresh.delete(id))
    // The page may be in the background, where nothing else asks for more.
    sync()
  }

  function forgetAudio(id) {
    if (fresh.delete(id)) later(() => audio.dropSample(id), 1000)
  }

  function discard(job) {
    endRun(job)
    jobs.delete(job.id)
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
      if (!jobs.has(id)) jobs.set(id, { id, source: sample, change: { speed, semitones, mode, from, dur, loop: !!dur && !part, ...bent(app.map(id)) }, done: [], tails: new Map(), blended: new Set(), frames: 0, run: null })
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
    },
  }
}
