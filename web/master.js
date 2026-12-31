// Finishing a mix for release: the work in `master-worker.js`, comparing before with after, and the file.
import { needsConversion } from './audio.js'
import { toEars } from './to-ears.js'
import { chunks, planSamples, planSeconds } from './wasm.js'
import { encodeWav } from './wav.js'

// Memory for each frame of a song at the busiest moment: 24 bytes in master.wasm, the mix twice, and room to spare.
const FRAME_BYTES = 48
// `navigator.deviceMemory` says 8 for everything larger, and is missing outside Chromium.
const USUAL_MEMORY_GB = 8
// What `master_open` takes.
const MAX_FRAMES = 130_000_000
const FADE_S = 0.01

// The places in the report of `master_report`.
const BEFORE = { peak: 1, loudness: 2 }
const AFTER = { peak: 4, loudness: 5 }

/** The most seconds that fit, using up to half of the computer's memory. */
export function longest(rate, memoryGb = USUAL_MEMORY_GB) {
  return Math.min(MAX_FRAMES, (memoryGb * 2 ** 30) / 2 / FRAME_BYTES) / rate
}

/** Linear gains that make before and after equally loud, only by turning down, and keep both under full level. */
export function fairGains(report) {
  const louder = report[AFTER.loudness] - report[BEFORE.loudness]
  const down = [Math.min(0, louder), Math.min(0, -louder)]
  const over = Math.max(0, report[BEFORE.peak] + down[0], report[AFTER.peak] + down[1])
  return down.map((db) => 10 ** ((db - over) / 20))
}

/** The sample at the engine's rate. */
async function atRate(sample, rate) {
  if (!needsConversion(sample, rate)) return sample.channels
  const { channels } = sample
  const frames = Math.max(1, Math.round((channels[0].length * rate) / sample.rate))
  const offline = new OfflineAudioContext(channels.length, frames, rate)
  const buffer = offline.createBuffer(channels.length, channels[0].length, sample.rate)
  channels.forEach((data, i) => buffer.copyToChannel(data, i))
  const source = new AudioBufferSourceNode(offline, { buffer })
  source.connect(offline.destination)
  source.start()
  const result = await offline.startRendering()
  return channels.map((_, i) => result.getChannelData(i))
}

/**
 * Renders a plan and finishes it in a worker. `sample(id)` gives stored audio. `target` counts streaming, loud, quiet and
 * keep; `amount` runs to 1. `onProgress(step, part)` hears about both steps. Aborting `signal` ends the worker at once.
 * Returns `before` and `after` as two channels each, the `report` of `master_report` and the count of `missing` samples.
 */
export async function finishMix({ plan, rate, target, amount, sample }, { signal, onProgress = () => {} } = {}) {
  signal?.throwIfAborted()
  const worker = new Worker(new URL('./master-worker.js', import.meta.url), { type: 'module' })
  let settle
  let abort
  const stopped = new Promise((_, reject) => {
    abort = () => reject(signal.reason)
    signal?.addEventListener('abort', abort)
  })
  stopped.catch(() => {})
  worker.onmessage = ({ data }) => {
    if (data.step) onProgress(data.step, data.progress)
    else if (data.error) settle.reject(Error(data.error))
    else settle.resolve(data.result)
  }
  worker.onerror = (event) => settle?.reject(Error(event.message || 'The mix could not be finished.'))
  /** Sends one message and waits for its answer, so that the worker never holds more than one piece. */
  const ask = (message, transfer = []) =>
    Promise.race([
      stopped,
      new Promise((resolve, reject) => {
        settle = { resolve, reject }
        worker.postMessage(message, transfer)
      }),
    ])
  try {
    await ask({ type: 'open', rate })
    let missing = 0
    for (const id of planSamples(plan)) {
      const stored = await Promise.race([stopped, sample(id)])
      if (!stored) {
        missing++
        continue
      }
      const channels = await atRate(stored, rate)
      await ask({ type: 'begin', id, channels: channels.length, frames: channels[0].length })
      for (const { at, parts } of chunks(channels)) {
        const copies = parts.map((data) => data.slice())
        await ask({ type: 'write', id, at, parts: copies }, copies.map((data) => data.buffer))
      }
    }
    return { ...(await ask({ type: 'finish', plan, seconds: planSeconds(plan), target, amount })), missing }
  } finally {
    signal?.removeEventListener('abort', abort)
    worker.terminate()
  }
}

/** The finished mix as the parts of a 24-bit WAV file. */
export function finishedWav(channels, rate) {
  const blocks = Array.from(chunks(channels), ({ parts }) => parts)
  // Its peaks are under full level, so nothing is turned down.
  return encodeWav({ blocks, frames: channels[0].length, peak: 1 }, rate)
}

/** Plays two versions in step, so that switching between them stays at the same place. */
function createComparison(context, { before, after, report, rate }) {
  const gains = fairGains(report)
  const buffers = [before, after].map((channels) => {
    const buffer = context.createBuffer(channels.length, channels[0].length, rate)
    channels.forEach((data, i) => buffer.copyToChannel(data, i))
    return buffer
  })
  let playing = null

  function stop() {
    if (!playing) return
    const end = context.currentTime + 5 * FADE_S
    for (const { source, gain } of playing) {
      gain.gain.setTargetAtTime(0, context.currentTime, FADE_S)
      source.stop(end)
    }
    playing = null
  }

  return {
    stop,
    /** Hears one of them, 0 or 1, from `at` seconds unless they already play. */
    play(which, at) {
      playing ??= buffers.map((buffer) => {
        const source = new AudioBufferSourceNode(context, { buffer, loop: true })
        const gain = new GainNode(context, { gain: 0 })
        source.connect(gain).connect(toEars(context))
        source.onended = () => gain.disconnect()
        source.start(0, at < buffer.duration ? at : 0)
        return { source, gain }
      })
      playing.forEach(({ gain }, i) => gain.gain.setTargetAtTime(i === which ? gains[i] : 0, context.currentTime, FADE_S))
    },
  }
}

/**
 * Connects the app's panel. `send(state, values, text)` calls `app_finish`, `readPlan()` gives or promises the plan,
 * `position()` is where the song stands in seconds, `name()` gives the file's name without its ending, and `status` and
 * `report` show words to the user.
 */
export function createFinish({ context, sample, readPlan, send, position, name, status, report, download }) {
  let job = null
  let result = null
  let comparison = null
  let saving = false

  function discard() {
    job?.abort()
    job = null
    comparison?.stop()
    comparison = null
    result = null
  }

  async function start(target, amount) {
    discard()
    const mine = (job = new AbortController())
    try {
      const plan = await readPlan()
      if (job !== mine) return
      const rate = context().sampleRate
      const most = longest(rate, navigator.deviceMemory)
      const seconds = planSeconds(plan)
      if (seconds > most) {
        const minutes = (time) => `${Math.floor(time / 60)} minutes`
        throw Error(`This song needs more memory than there is: it lasts ${minutes(seconds)},\nand this computer can finish about ${minutes(most)}. Nothing was started.`)
      }
      const made = await finishMix(
        { plan, rate, target, amount, sample },
        { signal: mine.signal, onProgress: (step, part) => job === mine && send(step, [part]) },
      )
      if (job !== mine) return
      job = null
      result = { ...made, rate }
      if (made.missing) report(`${made.missing} audio files are missing from storage and are silent in the finished mix.`)
      send(3, made.report)
    } catch (error) {
      if (job !== mine) return
      job = null
      send(0, [], error.message)
    }
  }

  async function save() {
    if (!result || saving) return
    saving = true
    const file = `${name()} (finished).wav`
    status(`Writing ${file}…`)
    try {
      download(new Blob(await finishedWav(result.after, result.rate), { type: 'audio/wav' }), file)
      status(`Saved ${file}.`)
    } catch (error) {
      status('')
      report(`The file could not be written: ${error.message}`)
    } finally {
      saving = false
    }
  }

  return {
    /** Requests 148 to 150 of the app. */
    perform(effect, argument) {
      if (effect === 148) return start(Math.floor(argument / 1000), (argument % 1000) / 100)
      if (effect === 150) return argument ? save() : discard()
      if (!argument) return comparison?.stop()
      if (!result) return
      try {
        comparison ??= createComparison(context(), result)
        // The player has its own copy.
        result.before = null
        comparison.play(argument - 1, position())
      } catch (error) {
        report(`The two versions could not be played: ${error.message}`)
      }
    },
  }
}
