// Matching a mix to a goal or a song file: measuring the file in pieces (never stored),
// running the mix match in `match-worker.js`, and playing before/after at equal loudness.
import { needsConversion } from './audio.js'
import { createReferences } from './references.js'
import { longest } from './master.js'
import { toEars } from './to-ears.js'
import { chunks, instantiate, lend, planSamples, planSeconds, pull } from './wasm.js'

const FADE_S = 0.01
/** Most seconds allowed for a reference song file (20 minutes). */
export const MAX_REF_SECONDS = 20 * 60
const MEASURE_CHUNK = 16384

// Places in the 30-number report of `reference_suggest_report` + goal profile.
const BEFORE_GAIN = 10
const AFTER_GAIN = 11

/** Linear gains from the report for equal-loudness A/B playback. */
export function matchGains(report) {
  const b = report?.[BEFORE_GAIN]
  const a = report?.[AFTER_GAIN]
  if (!Number.isFinite(b) || !Number.isFinite(a)) return [1, 1]
  return [Math.max(0, Math.min(1, b)), Math.max(0, Math.min(1, a))]
}

/**
 * Measures stereo (or mono, duplicated) samples in chunks using `reference.wasm`.
 * Refuses files that are too long or silent with a plain-English error.
 * Returns the 9-number Float64Array profile and keeps no audio.
 */
export function measureReference(referenceExports, rate, left, right = left) {
  if (!left?.length || left.length !== right?.length) {
    throw Error('That audio file could not be read.')
  }
  const seconds = left.length / rate
  if (seconds > MAX_REF_SECONDS) {
    const minutes = Math.round(seconds / 60)
    throw Error(`That song is too long to measure (${minutes} minutes). Choose a file up to 20 minutes.`)
  }
  const handle = referenceExports.reference_measure_open(rate)
  if (!handle) throw Error('That file’s sample rate is not supported.')
  try {
    for (let at = 0; at < left.length; at += MEASURE_CHUNK) {
      const end = Math.min(left.length, at + MEASURE_CHUNK)
      const ok = lend(referenceExports, [left.subarray(at, end), right.subarray(at, end)], (...slices) =>
        referenceExports.reference_measure_feed(handle, ...slices),
      )
      if (!ok) throw Error('That audio file contains invalid numbers and could not be measured.')
    }
    const profile = pull(referenceExports, Float64Array, (ptr, len) => referenceExports.reference_measure_finish(handle, ptr, len))
    if (profile.length !== 9 || profile[8] === 0) {
      throw Error('That song is silent or too short to measure. Choose another file.')
    }
    return profile
  } finally {
    referenceExports.reference_measure_close(handle)
  }
}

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
 * Renders the plan and matches it in `match-worker.js`.
 * `goal` is 0..3 for presets or 4 for a measured `reference` profile (9 numbers).
 * `amount` is a percentage from 0 to 100.
 */
export async function matchMix({ plan, rate, goal, reference = null, amount, sample }, { signal, onProgress = () => {} } = {}) {
  signal?.throwIfAborted()
  const worker = new Worker(new URL('./match-worker.js', import.meta.url), { type: 'module' })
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
  worker.onerror = (event) => settle?.reject(Error(event.message || 'The mix could not be matched.'))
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
    return { ...(await ask({ type: 'match', plan, seconds: planSeconds(plan), goal, reference, amount })), missing }
  } finally {
    signal?.removeEventListener('abort', abort)
    worker.terminate()
  }
}

function createComparison(context, { before, after, report, rate }) {
  const gains = matchGains(report)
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
 * Connects the "Match a song" panel to the host.
 * `send(state, values, text)` calls `app_match`.
 */
export function createMatch({ context, sample, readPlan, send, position, pickFile, decodeAudio, report, monitor, references }) {
  let job = null
  let result = null
  let comparison = null
  let referenceProfile = null
  let referenceName = ''
  let referenceModule = null

  async function loadReference() {
    if (referenceModule) return referenceModule
    const response = await fetch(new URL('./reference.wasm', import.meta.url))
    if (!response.ok) throw Error(`reference.wasm could not be loaded (${response.status})`)
    referenceModule = await WebAssembly.compile(await response.arrayBuffer())
    return referenceModule
  }

  function discard() {
    job?.abort()
    job = null
    comparison?.stop()
    comparison = null
    result = null
  }

  async function measure({ channels, rate }) {
    return measureReference(instantiate(await loadReference()), rate, channels[0], channels[1])
  }

  function useReference(name, profile) {
    referenceProfile = profile
    referenceName = name
    send(4, [], name)
  }

  const library = createReferences({
    pickFile, decode: decodeAudio, measure, monitor, position, show: references, match: useReference,
  })

  async function chooseReference() {
    const file = await pickFile()
    if (!file) return
    try {
      useReference(file.name, await measure(await decodeAudio(file)))
    } catch (error) {
      referenceProfile = null
      referenceName = ''
      send(0, [], `That file could not be used: ${error.message}`)
    }
  }

  async function start(goal, amount) {
    discard()
    const mine = (job = new AbortController())
    try {
      if (goal === 4 && !referenceProfile) {
        throw Error('Choose a song file first, or pick a built-in goal.')
      }
      const plan = await readPlan()
      if (job !== mine) return
      const rate = context().sampleRate
      const most = longest(rate, navigator.deviceMemory)
      const seconds = planSeconds(plan)
      if (seconds > most) {
        const minutes = (time) => `${Math.floor(time / 60)} minutes`
        throw Error(`This song needs more memory than there is: it lasts ${minutes(seconds)},\nand this computer can match about ${minutes(most)}. Nothing was started.`)
      }
      const made = await matchMix(
        { plan, rate, goal, reference: goal === 4 ? referenceProfile : null, amount, sample },
        { signal: mine.signal, onProgress: (step, part) => job === mine && send(step, [part]) },
      )
      if (job !== mine) return
      job = null
      result = { ...made, rate }
      if (made.missing) report(`${made.missing} audio files are missing from storage and are silent in the matched preview.`)
      send(3, made.report, goal === 4 ? referenceName : '')
    } catch (error) {
      if (job !== mine) return
      job = null
      send(0, [], error.message)
    }
  }

  return {
    references: library.perform,
    resetReferences: library.reset,
    /** Requests 165 to 167 of the app. */
    perform(effect, argument) {
      if (effect === 165) return start(Math.floor(argument / 1000), argument % 1000)
      if (effect === 167) return argument ? chooseReference() : discard()
      if (!argument) return comparison?.stop()
      if (!result) return
      try {
        comparison ??= createComparison(context(), result)
        result.before = null
        comparison.play(argument - 1, position())
      } catch (error) {
        report(`The two versions could not be played: ${error.message}`)
      }
    },
  }
}
