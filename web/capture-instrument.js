// Records an instrument note by note for "Make a sampled copy…". See "Sampled copies" in docs/architecture.md.
import { createPluginTracks } from './plugin-tracks.js'
import { planSamples } from './wasm.js'
import { workerFault } from './late.js'

// `session.FIRST_RENDER`: samples from here on are the sound of plugins.
const FIRST_RENDER = 2 ** 30
// What is quieter than this is silence, linear.
const SILENCE = 1e-5
const FADE_S = 0.02
// The shortest recording, so that even a click is a sample.
const LEAST_S = 0.02
// How the end of a note is measured: in windows of this length, until it has fallen by so many dB.
const WINDOW_S = 0.01
const FALLEN_DB = -20
const LONGEST_RELEASE_S = 60
const SHORTEST_RELEASE_S = 0.01
const RETRY_MS = 200
// A plugin that opens may read gigabytes first; one that plays or takes settings answers sooner.
const OPEN_MS = 120_000
const ANSWER_MS = 30_000
// For the synth on the desk, in seconds: quiet before a note, the wait for its sound, how early a recording may begin before
// that, and how much later than expected a note may come through no fault of its attack.
const QUIET_S = 0.06
const HEAR_S = 2
const EARLY_S = 0.002
const LATE_S = 0.03
const TEST_HOLD_S = 0.3
const TESTS = 3
// How often a note is recorded again because some of it was lost on the way.
const AGAIN = 2
// A note begins where it first reaches this part of its peak, and this many times the noise before it.
const RISE = 0.01
const OVER_NOISE = 3

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const keyName = (key) => `${NAMES[key % 12]}${Math.floor(key / 12) - 1}`
const TOO_LARGE = 'there is not enough memory for the recordings. Take fewer keys, fewer velocities or shorter notes'
const plainly = (error) =>
  error instanceof RangeError || error instanceof WebAssembly.RuntimeError || /memory/i.test(error.message) ? TOO_LARGE : error.message.replace(/\.$/, '')

/** Thrown inside a copy that the user has stopped. */
class Stopped extends Error {}

const peakOf = (channels, from = 0, to = Infinity) => {
  let peak = 0
  for (const data of channels) for (let i = from, end = Math.min(to, data.length); i < end; i++) peak = Math.max(peak, Math.abs(data[i]))
  return peak
}

function loudness(channels, from, to) {
  let sum = 0
  for (const data of channels) for (let i = from, end = Math.min(to, data.length); i < end; i++) sum += data[i] * data[i]
  return Math.sqrt(sum / Math.max(1, to - from) / channels.length)
}

/** One note without the silence after it, as one channel if both are the same, or null if there is nothing to hear. */
export function trimmed(channels, rate, silence = SILENCE) {
  let end = 0
  for (const data of channels) {
    let last = data.length
    while (last > end && Math.abs(data[last - 1]) <= silence) last--
    end = Math.max(end, last)
  }
  if (!end) return null
  const { length } = channels[0]
  const frames = Math.min(length, Math.max(end, Math.round(LEAST_S * rate)))
  const [left, right = left] = channels
  const same = left === right || left.every((x, i) => i >= frames || x === right[i])
  const kept = (same ? [left] : [left, right]).map((data) => data.slice(0, frames))
  // One that goes on must not end with a click, and neither must one that sinks into noise.
  if (end === length || silence > SILENCE) {
    const fade = Math.min(frames, Math.round(FADE_S * rate))
    for (const data of kept) for (let i = 1; i <= fade; i++) data[frames - i] *= (i - 1) / fade
  }
  return kept
}

/**
 * In how many seconds a note that is let go falls by 60 dB: from a `short` note that ends at frame `off`, and a `long` one of
 * the same key that is still held then.
 */
export function releaseOf(short, long, off, until, rate) {
  const size = Math.round(WINDOW_S * rate)
  const same = loudness(short, 0, off) / loudness(long, 0, off)
  if (!Number.isFinite(same) || !same) return SHORTEST_RELEASE_S
  let [time, fallen] = [0, 0]
  for (let at = off; at + size <= until; at += size) {
    const held = loudness(long, at, at + size) * same
    // The held note has died away by itself.
    if (held < 10 * SILENCE) break
    time = (at + size / 2 - off) / rate
    fallen = 20 * Math.log10(Math.max(loudness(short, at, at + size), SILENCE / 10) / held)
    if (fallen <= FALLEN_DB) break
  }
  // It goes on as if it was still held, as a drum does.
  if (fallen > -1) return LONGEST_RELEASE_S
  return Math.min(LONGEST_RELEASE_S, Math.max(SHORTEST_RELEASE_S, (-60 * time) / fallen))
}

/** How far the level follows the square of velocity, from 0 to 1, if a note at `soft` is `ratio` as loud as one at `loud`. */
export function depthOf(ratio, soft, loud) {
  const [a, b] = [(soft / 127) ** 2, (loud / 127) ** 2]
  const depth = (1 - ratio) / (1 - a - ratio * (1 - b))
  return Number.isFinite(depth) ? Math.min(1, Math.max(0, depth)) : 0
}

/** The frame where a sound begins, or -1. What lies before `quiet` is the noise of the input. */
export function onsetOf(channels, quiet) {
  const noise = peakOf(channels, 0, quiet)
  const level = Math.max(OVER_NOISE * noise, RISE * peakOf(channels, quiet), 20 * SILENCE)
  for (let i = quiet; i < channels[0].length; i++) for (const data of channels) if (Math.abs(data[i]) >= level) return i
  return -1
}

/** What `capture-worker.js` does, in a worker of its own. */
export function workerPlayer({ wasm, rate }, worker = new Worker(new URL('./capture-worker.js', import.meta.url), { type: 'module' })) {
  let waiting = null
  worker.onmessage = ({ data }) => waiting?.(data)
  worker.onerror = (event) => waiting?.({ error: workerFault(event) })
  const ask = async (message, transfer) => {
    const { channels, error } = await new Promise((resolve) => {
      waiting = resolve
      worker.postMessage(message, transfer)
    })
    if (error) throw Error(error)
    return channels
  }
  let first = { wasm, rate }
  return {
    async load(id, channels) {
      // The page keeps the original.
      const copies = channels.map((data) => data.slice())
      await ask({ ...first, samples: [[id, copies]] }, copies.map((data) => data.buffer))
      first = {}
    },
    async play(plan, frames) {
      const channels = await ask({ ...first, plan, frames }, [])
      first = {}
      return channels
    },
    close: () => worker.terminate(),
  }
}

/**
 * `app` calls the `app_copy_*` functions. `player({ wasm, rate })` plays plans, `wasm()` resolves to the engine and `newEngine` is for
 * `createPluginTracks`. `companion()` gives `{ companion, plugins }` or null. `desk` reaches the synth outside the computer:
 * `problem(track)` says why it cannot, `play` sends a key, `start(channels)` and `stop(at)` record, `time()` is the audio clock
 * and `wait(seconds)` resolves later. `inTurn(job)` runs a job when no other changes the project.
 */
export function createCapture({ app, audio, wasm, player = workerPlayer, newEngine, companion, desk, importSample, store, inTurn, report, now = () => performance.now(), later = setTimeout }) {
  let job = null

  async function copy(mine) {
    const { ask } = mine
    const check = () => {
      if (mine.stopped) throw new Stopped()
      if (mine.failure) throw mine.failure
    }
    // Waits for something, but not for longer than until the copy is stopped or has failed.
    const until = async (promise) => {
      // One that fails after that is of no interest any more.
      Promise.resolve(promise).catch(() => {})
      await Promise.race([promise, mine.ended])
      check()
      return promise
    }
    const rate = audio.sampleRate()
    const all = ask.keys.length * ask.velocities.length
    const began = now()
    // Each key has one note more than velocities.
    let played = 0
    const note = async (...args) => {
      const left = ask.keys.length * (ask.velocities.length + 1) - played
      const done = Math.min(all, Math.floor((played * ask.velocities.length) / (ask.velocities.length + 1)))
      if (!app.progress(done, played ? ((now() - began) / 1000 / played) * left : -1)) mine.stop()
      check()
      const made = await record(...args)
      played++
      return made
    }
    const record = ask.way === 'outside' ? await outside(mine, until, check) : await inside(mine, rate, until, check)
    const recordings = []
    let bytes = 0
    for (const key of ask.keys) {
      const long = []
      for (const velocity of ask.velocities) long.push(await note(key, velocity, ask.hold))
      const short = await note(key, ask.short_velocity, ask.short_hold)
      const loud = long.at(-1)
      if (peakOf(loud.channels) <= loud.silence) continue
      const off = Math.round(ask.short_hold * loud.rate)
      const release = releaseOf(short.channels, loud.channels, off, Math.round(Math.min(ask.hold, ask.short_hold + ask.tail) * loud.rate), loud.rate)
      const held = long.map(({ channels, rate }) => loudness(channels, 0, Math.round(ask.hold * rate)))
      // Between two layers the level goes from one to the other. A single one is compared with the short note.
      const depth = (layer) => {
        if (long.length === 1) return depthOf(loudness(short.channels, 0, off) / loudness(loud.channels, 0, off), ask.short_velocity, ask.velocities[0])
        const low = Math.min(layer, long.length - 2)
        return depthOf(held[low] / held[low + 1], ask.velocities[low], ask.velocities[low + 1])
      }
      for (const [layer, one] of long.entries()) {
        const channels = trimmed(one.channels, one.rate, one.silence)
        if (!channels) continue
        bytes += channels.length * channels[0].byteLength
        if (bytes > ask.most_bytes) throw Error(TOO_LARGE)
        recordings.push({ name: `${ask.name}: ${keyName(key)}${long.length > 1 ? ` ${ask.velocities[layer]}` : ''}`, sample: { rate: one.rate, channels }, row: [key, layer, depth(layer), release] })
      }
    }
    if (!recordings.length) throw Error('nothing was heard from the instrument')
    app.progress(all, 0)
    await until(inTurn(() => add(mine, recordings)))
    if (mine.gaps) report(`The computer was too busy: ${mine.gaps === 1 ? 'one note' : `${mine.gaps} notes`} of the sampled copy may have a short gap. Listen to it, and make it again if you hear one.`)
  }

  /** Puts the recordings into the project. Until the app takes them all together, they are only waiting there. */
  async function add(mine, recordings) {
    const made = []
    let used = 0
    try {
      for (const { name, sample } of recordings) {
        if (mine.stopped) throw new Stopped()
        const id = await importSample(name, sample)
        made.push(id)
        store.putSample(id, sample)
        await audio.provide(id)
      }
      while (!mine.stopped && (used = app.done(made, recordings.flatMap(({ row }) => row))) === 2) await new Promise((resolve) => later(resolve, RETRY_MS))
    } catch (error) {
      mine.fail(error)
    } finally {
      if (used !== 1) for (const id of made) {
        audio.dropSample(id)
        app.cancel(id)
      }
    }
  }

  /** Renders an instrument of the app or a plugin. Resolves to what records one note. */
  async function inside(mine, rate, until, check) {
    const { ask } = mine
    const play = await until(Promise.resolve(wasm()).then((bytes) => player({ wasm: bytes, rate })))
    mine.closers.push(() => play.close?.())
    const plugins = ask.way === 'plugin' ? runPlugins(mine) : null
    const loaded = new Set()
    const span = ask.lead + ask.hold + ask.tail
    // Renders notes one after another.
    async function batch(list) {
      const seconds = list.length * span
      if (!app.notes(list.flatMap(({ key, velocity, hold }, i) => [i * span + ask.lead, hold, key, velocity]), seconds)) throw new Stopped()
      if (plugins) await until(plugins.settled())
      const plan = app.input(0)
      if (!plan.length) throw Error('the instrument could not be played')
      for (const id of planSamples(plan)) {
        if (loaded.has(id)) continue
        const sample = id >= FIRST_RENDER ? plugins?.sample(id) : await until(audio.load(id))
        if (!sample) throw Error('some of its audio is missing from storage')
        const { channels } = sample
        await until(play.load(id, id >= FIRST_RENDER ? channels.map((data) => data.subarray(0, Math.ceil(seconds * rate))) : channels))
        if (id < FIRST_RENDER) loaded.add(id)
      }
      const sides = await until(play.play(plan, Math.round(seconds * rate)))
      return list.map((_, i) => {
        const from = Math.round((i * span + ask.lead) * rate)
        const note = sides.map((data) => data.subarray(from, from + Math.round((ask.hold + ask.tail) * rate)))
        return { rate, channels: note, silence: SILENCE }
      })
    }
    if (!plugins) return async (key, velocity, hold) => (await batch([{ key, velocity, hold }]))[0]
    // A plugin starts anew for each batch and rings on after it, so all notes of a key go together.
    let ready = []
    return async (key, velocity, hold) => {
      if (!ready.length) {
        const list = [...ask.velocities.map((v) => ({ key, velocity: v, hold: ask.hold })), { key, velocity: ask.short_velocity, hold: ask.short_hold }]
        ready = await batch(list)
      }
      check()
      return ready.shift()
    }
  }

  /** The plugins of the instrument once more, apart from those that play the song. */
  function runPlugins(mine) {
    const live = companion()
    if (!live) throw Error('the companion app is not running')
    let over = false
    let said = ''
    const none = () => {}
    const tracks = createPluginTracks({
      app: {
        list: () => (over ? [] : app.plugins()),
        input: (device) => app.input(device),
        keyInput: () => new Float64Array(0),
        state: app.state,
        sound: app.sound,
        cells: () => [],
        writes: () => false,
        turned: () => false,
        keep: none, status: none, settings: none, texts: none, moved: none, listens: none,
      },
      audio: {
        sampleRate: () => audio.sampleRate(), load: (id) => audio.load(id), playhead: () => ({ position: 0, playing: false }), blocks: () => 0,
        provide: async () => {}, patch: async () => 0, dropSample: none, reach: none,
      },
      newEngine,
      report: (text) => (said = text),
      kept: { get: async () => {}, put: async () => {}, drop: async () => {} },
    })
    mine.onEvent = tracks.onEvent
    tracks.use(patient(live.companion, mine), live.plugins)
    mine.closers.push(() => {
      over = true
      tracks.sync()
    })
    return {
      sample: tracks.sample,
      async settled() {
        tracks.sync()
        await tracks.settled()
        const missing = tracks.unheard()
        if (missing.length) throw Error(said || `${missing.join(' and ')} is not running`)
      },
    }
  }

  /** The companion, with an end to the wait for a plugin that never answers. */
  function patient(real, mine) {
    const timed = { open: OPEN_MS, state: ANSWER_MS, setState: ANSWER_MS, reset: ANSWER_MS, process: ANSWER_MS, listen: ANSWER_MS }
    return new Proxy(real, {
      get(target, name) {
        const value = target[name]
        if (typeof value !== 'function') return value
        if (!timed[name]) return value.bind(target)
        return (...args) =>
          new Promise((resolve, reject) => {
            const timer = later(() => {
              const error = Error('the plugin does not answer')
              mine.fail(error)
              reject(error)
            }, timed[name])
            value.apply(target, args).then(resolve, reject).finally(() => clearTimeout(timer))
          })
      },
    })
  }

  /** Records a synth on the desk, once it is known how late it is heard. Resolves to what records one note. */
  async function outside(mine, until, check) {
    const { ask } = mine
    const ready = () => {
      const why = desk.problem(ask.track)
      if (why) throw Error(why)
      check()
    }
    let down = null
    const press = (key, velocity, on) => {
      down = on ? key : null
      desk.play(ask.track, key, velocity / 127, on)
    }
    let recording = false
    mine.closers.push(async () => {
      if (down !== null) press(down, 0, false)
      if (recording) await desk.stop(desk.time()).catch(() => {})
    })
    // Records a note and what follows its end for `rest` seconds.
    async function take(key, velocity, hold, rest) {
      ready()
      mine.damaged = false
      desk.start(ask.channels)
      recording = true
      await until(desk.wait(QUIET_S))
      const at = desk.time()
      press(key, velocity, true)
      await until(desk.wait(hold))
      press(key, velocity, false)
      const end = at + hold + rest
      const stopping = desk.stop(end)
      const made = await until(stopping)
      recording = false
      ready()
      const quiet = Math.round((at - made.startTime) * made.rate)
      if (!made.channels.length || !(quiet >= 0) || made.channels[0].length < (end - made.startTime) * made.rate - 1) throw Error('the recording was interrupted')
      return { ...made, quiet }
    }
    const { keys } = ask
    // A drum machine may have nothing on the first key that is tried.
    const tries = [...new Set([keys[keys.length >> 1], keys[0], keys.at(-1)])]
    const delays = []
    for (let i = 0, at = 0; i < TESTS && at < tries.length; ) {
      const heard = await take(tries[at], 100, TEST_HOLD_S, HEAR_S - TEST_HOLD_S)
      const from = onsetOf(heard.channels, heard.quiet)
      if (from < 0) {
        at++
        continue
      }
      delays.push((from - heard.quiet) / heard.rate)
      i++
    }
    if (!delays.length) throw Error('the synth was not heard within two seconds. Check its cable, the input and its MIDI channel')
    const delay = delays.sort((a, b) => a - b)[delays.length >> 1]
    return async (key, velocity, hold) => {
      const listen = () => take(key, velocity, hold, ask.hold - hold + ask.tail + delay + LATE_S)
      let heard = await listen()
      for (let i = 0; i < AGAIN && mine.damaged; i++) heard = await listen()
      if (mine.damaged) mine.gaps++
      const { channels, rate, quiet } = heard
      const expected = quiet + Math.round(delay * rate)
      const onset = onsetOf(channels, quiet)
      const late = onset >= 0 && Math.abs(onset - expected) <= LATE_S * rate
      const from = Math.max(0, (late ? onset : expected) - Math.round(EARLY_S * rate))
      const silence = Math.max(SILENCE, 1.5 * peakOf(channels, 0, quiet))
      return { rate, channels: channels.map((data) => data.slice(from, from + Math.round((ask.hold + ask.tail) * rate))), silence }
    }
  }

  return {
    /** Makes the copy that the app asks for. */
    async start() {
      const ask = app.request()
      if (!ask) return
      const mine = { ask, stopped: false, failure: null, damaged: false, gaps: 0, closers: [], onEvent: null }
      mine.ended = new Promise((resolve) => {
        mine.stop = () => {
          mine.stopped = true
          resolve()
        }
        mine.fail = (error) => {
          mine.failure ??= error
          resolve()
        }
      })
      job?.stop()
      job = mine
      try {
        await copy(mine)
      } catch (error) {
        if (!mine.stopped) {
          app.done([], [])
          report(`No sampled copy was made: ${plainly(error)}.`)
        }
      } finally {
        if (job === mine) job = null
        for (const close of mine.closers) await close()
      }
    },

    /** Stops it. Nothing of it stays. */
    stop: () => job?.stop(),

    /** Hears what the recorder has to say, and whether it has `ended`. True if it was about a note of the synth on the desk. */
    problem(text, ended) {
      if (job?.ask.way !== 'outside') return false
      job.damaged = true
      if (ended) job.fail(Error(text))
      return true
    },

    /** Hears what the companion says about plugins. */
    onEvent: (event) => job?.onEvent?.(event),
  }
}
