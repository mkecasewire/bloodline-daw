// Finishing a mix for release: the work in `master-worker.js`, comparing before with after, and the file.
import { convert } from './audio.js'
import { Engine } from './engine.js'
import { toEars } from './to-ears.js'
import { chunks, planSamples, planSeconds } from './wasm.js'
import { workerFault } from './late.js'
import { encodeFile, exportFilename, mixAtRate, rateOf, tagsOf, turnedDown } from './wav.js'

// Memory for each frame of a song at the busiest moment: 24 bytes in master.wasm, the mix twice, and room to spare.
const FRAME_BYTES = 48
// `navigator.deviceMemory` says 8 for everything larger, and is missing outside Chromium.
const USUAL_MEMORY_GB = 8
// What `master_open` takes.
const MAX_FRAMES = 130_000_000
const FADE_S = 0.01
const LOSSY = ['mp3', 'opus', 'aac']
// How far a file may be over the limit before it is worth a word, in dB.
const OVER_DB = 0.1
// The meter shows this for silence.
const UNHEARD = -70

// The places in the report of `master_report`.
const BEFORE = { peak: 1, loudness: 2 }
const AFTER = { peak: 4, loudness: 5 }
const CEILING = 7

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

/** Linear gains that keep the real loudness, and still keep both under full level. */
export function realGains(report) {
  const over = Math.max(0, report[BEFORE.peak], report[AFTER.peak])
  const gain = 10 ** (-over / 20)
  return [gain, gain]
}

/** Bass of a stereo pair, in dB, from a one-pole low pass near 120 Hz. */
export function bassDb(channels, rate) {
  const a = Math.exp((-2 * Math.PI * 120) / rate)
  let sum = 0
  let n = 0
  for (const side of channels) {
    let y = 0
    for (const x of side) {
      y = (1 - a) * x + a * y
      sum += y * y
      n++
    }
  }
  const rms = Math.sqrt(sum / Math.max(1, n))
  return rms > 1e-12 ? 20 * Math.log10(rms) : UNHEARD
}

/**
 * Renders a plan and finishes it in a worker. `span` are options of `renderMix` that say where the song ends. `sample(id)`
 * gives stored audio. `target` counts streaming, loud, quiet and keep; `amount` runs to 1. `onProgress(step, part)` hears about both steps. Aborting `signal` ends the worker at once.
 * Returns `before` and `after` as two channels each, the `peak` of the mix, the `report` of `master_report` and the count of `missing` samples.
 */
export async function finishMix({ plan, span, rate, target, amount, sample }, { signal, onProgress = () => {} } = {}) {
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
  worker.onerror = (event) => settle?.reject(Error(workerFault(event)))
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
      const { channels } = await convert(stored, rate)
      await ask({ type: 'begin', id, channels: channels.length, frames: channels[0].length })
      for (const { at, parts } of chunks(channels)) {
        const copies = parts.map((data) => data.slice())
        await ask({ type: 'write', id, at, parts: copies }, copies.map((data) => data.buffer))
      }
    }
    return { ...(await ask({ type: 'finish', plan, span, seconds: planSeconds(plan), target, amount })), missing }
  } finally {
    signal?.removeEventListener('abort', abort)
    worker.terminate()
  }
}

/** The finished mix as a file, { mime, parts }. `settings` are those of `app_finish_file`, and `module` is `engine.wasm`. */
export async function finishedFile(module, channels, rate, settings, picture) {
  const { format, bitrate, bits } = settings
  const written = rateOf(format, rate)
  const blocks = Array.from(chunks(channels), ({ parts }) => parts)
  const { x } = new Engine(module, written)
  const mix = await mixAtRate(x, { blocks, frames: channels[0].length, peak: 1 }, rate, written)
  // Its peaks are under full level, so nothing is turned down.
  return encodeFile(x, { ...mix, peak: 1 }, written, { format, bitrate, bits, tags: tagsOf(settings, picture) })
}

/** The channels of a compressed file, as a player hears them. */
async function decodeFile(blob, rate) {
  const sound = await new OfflineAudioContext(2, 1, rate).decodeAudioData(await blob.arrayBuffer())
  return Array.from({ length: sound.numberOfChannels }, (_, i) => sound.getChannelData(i))
}

const number = (value) => (Math.round(value * 10) / 10).toFixed(1).replace('-', '−')

/** What the file is like after it was compressed, in words, and whether its peaks are over the limit. */
async function heardAs(module, channels, rate, ceiling) {
  const { blocksOf, measure } = await import('./album.js')
  const { loudness, peak } = await measure(new Engine(module, rate), blocksOf(channels), new AbortController().signal)
  if (!(loudness > UNHEARD)) return { words: '' }
  const over = peak > ceiling + OVER_DB
  // A browser may cut off what is over full scale while it reads the file, so how far it went is not known.
  const cut = channels.some((side) => side.some((x) => Math.abs(x) > 0.999))
  return {
    over,
    words: `: ${number(loudness)} LUFS, peaks ${cut ? 'over 0' : `up to ${number(peak)}`} dBTP.${over ? `\nThat is over the limit of ${number(ceiling)} dBTP. A higher bit rate gets closer, WAV or FLAC keeps it.` : ''}`,
  }
}

/** Plays two versions in step, so that switching between them stays at the same place. */
function createComparison(context, { before, after, report, rate }) {
  const fair = fairGains(report)
  const real = realGains(report)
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
    play(which, at, equally = true) {
      const gains = equally ? fair : real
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
 * `position()` is where the song stands in seconds, `name()` gives the file's name without its ending, `settings()` those of
 * `app_finish_file`, `picture()` that of the export or null, and `status` and `report` show words to the user. `decode` is for tests.
 */
export function createFinish({ context, sample, readPlan, readSpan = () => ({}), send, position, name, settings, picture, loadEngine, status, report, download, decode = decodeFile }) {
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
        { plan, span: readSpan(), rate, target, amount, sample },
        { signal: mine.signal, onProgress: (step, part) => job === mine && send(step, [part]) },
      )
      if (job !== mine) return
      job = null
      result = { ...made, rate }
      if (made.missing) report(`${made.missing} audio files are missing from storage and are silent in the finished mix.`)
      // An export turns a mix down that is over full level, and what is said of the mix is what its file has.
      send(3, [
        ...made.report.map((x, i) => (i < 2 ? x + turnedDown(made.peak) : x)),
        bassDb(made.before, rate),
        bassDb(made.after, rate),
      ])
    } catch (error) {
      if (job !== mine) return
      job = null
      send(0, [], error.message)
    }
  }

  async function save() {
    if (!result || saving) return
    saving = true
    const mine = result
    const wanted = settings()
    const { format } = wanted
    const file = exportFilename(`${name()} (finished)`, format)
    // Another result may be there by then.
    const tell = (text, over = false) => mine === result && send(4, [over ? 1 : 0], text)
    status(`Writing ${file}…`)
    const kind = format === 'opus' ? 'Opus' : format.toUpperCase()
    tell(`Writing the ${kind} file…`)
    try {
      const module = await WebAssembly.compile(await loadEngine())
      const { mime, parts } = await finishedFile(module, mine.after, mine.rate, wanted, picture())
      const blob = new Blob(parts, { type: mime })
      download(blob, file)
      status(`Saved ${file}.`)
      const label = `Saved as ${kind}`
      if (!LOSSY.includes(format)) return tell(`${label}.`)
      const rate = rateOf(format, mine.rate)
      const channels = await decode(blob, rate).catch(() => null)
      if (!channels) return tell(`${label}. Bloodline cannot read it back to check its peaks.`)
      const { words, over } = await heardAs(module, channels, rate, mine.report[CEILING])
      tell(label + (words || '.'), over)
    } catch (error) {
      status('')
      tell('')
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
        const real = argument >= 3
        comparison.play(real ? argument - 3 : argument - 1, position(), !real)
      } catch (error) {
        report(`The two versions could not be played: ${error.message}`)
      }
    },
  }
}
