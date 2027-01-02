// Audio output, decoding and export. Owns the AudioContext and the worklet that runs engine.wasm.
import { LONG_SECONDS, sniffFormat } from './decode.js'
import { Engine } from './engine.js'
import { openDriverOutput } from './driver-output.js'
import { familyTracks, usesFamilies, withFamilies, withoutFamilies } from './families.js'
import { TABLE_RATE } from './own-table.js'
import { createPreview } from './preview.js'
import { evenPreviews, guardPreviews, prepareEars } from './to-ears.js'
import { createUploads } from './uploads.js'
import { breathe, CHUNK, chunks, mixPlan, planMaterial, planPlaces, planSamples, wholePlan } from './wasm.js'
import { encodeWav, framesAtRate, monoFiles, partNeeded, partsAtRate, renderMix } from './wav.js'
import { arrive, fetchPart, workerFault } from './late.js'

// Samples read and decoded at the same time, as many as there are workers for it.
const READERS = Math.min(4, Math.max(1, globalThis.navigator?.hardwareConcurrency || 4))
// `session.FIRST_RENDER`: from here on, samples are the sounds of plugin tracks.
const FIRST_RENDER = 2 ** 30
// Browsers mix these channel counts down to stereo. Of any other they keep the first two and drop the rest.
const MIXED_BY_BROWSER = [4, 6]

// The numbers of `bl_launch`.
export const LAUNCHES = { go: 0, row: 1, stop: 2, back: 3, stopAll: 4, backAll: 5, cancel: 6 }
// Frames of a loop that the audio thread hands over at once.
const LOOP_PART = 8192
// Parts of a loop with all its layers that the audio thread copies at once.
const LAYER_PARTS = 4
export const LAUNCH_GRIDS = { now: 0, beat: 1, bar: 2 }
// What the person reads when the computer is too slow, by what gave way.
export const SHED = {
  voices: 'Playing with fewer voices',
  effects: 'Some effects are off to keep up. Exports are not affected.',
}
// Seconds the playhead runs on without a report of the engine, which come 30 times a second.
const LONGEST_GUESS = 0.25
// How often to look for recordings that did not arrive in time, in seconds of the song.
const LATE_S = 0.25
const LATE = 'Some recordings are still loading, so you do not hear them yet.'
// Two for each of `MAX_OUTLETS` in engine/outlets.blood.
const SONG_CHANNELS = 32
// Seconds read after a part of a recording, for the filter that brings it to another rate.
const EDGE_S = 0.5
const NO_ENGINE = { code: 1, frame: -1, beat: 0 }

// The name of a file to its bytes, fetched once.
const modules = new Map()
function loadModule(file, name) {
  if (!modules.has(file)) {
    const bytes = fetchPart(new URL(file, import.meta.url)).then((response) => {
      if (!response.ok) throw Error(`${name} could not be loaded (HTTP ${response.status})`)
      return response.arrayBuffer()
    })
    modules.set(file, bytes)
    bytes.catch(() => modules.delete(file))
  }
  return modules.get(file)
}

class MissingFamilies extends Error {}

export function loadFamilies() {
  const first = !modules.has('./families.wasm')
  const bytes = loadModule('./families.wasm', 'The instruments of blood-sound')
  // On the first visit the page is older than what keeps its files for the time without a network. Asked again, that keeps this one.
  const { serviceWorker } = globalThis.navigator ?? {}
  if (first && serviceWorker && !serviceWorker.controller) {
    bytes.then(() => serviceWorker.ready).then(() => fetch(new URL('./families.wasm', import.meta.url))).catch(() => {})
  }
  return bytes.catch((cause) => {
    throw new MissingFamilies(`Reconnect to load the instruments of blood-sound. ${cause.message}`, { cause })
  })
}

/** A note import can still choose other sounds if the optional instruments cannot be fetched. */
export async function familiesForNotes() {
  try {
    await loadFamilies()
    return true
  } catch {
    return false // A later import retries through the same cache as playback.
  }
}

// The worker that has run the instruments. While it lives, the audio thread need not compile them as they first play.
let heated
function heat(wasm, rate) {
  return heated ??= new Promise((resolve) => {
    if (typeof Worker === 'undefined') return resolve()
    const worker = new Worker(new URL('./families-worker.js', import.meta.url), { type: 'module' })
    worker.onmessage = worker.onerror = () => resolve(worker)
    worker.postMessage({ wasm, rate })
  })
}

// A partial update keeps the instruments of the last whole plan of the open song.
let wanted = false
let whole

/** Notes what a plan of the page needs, and returns the plan. */
export function needed(plan) {
  if (wholePlan(plan)) wanted = usesFamilies(plan)
  return plan
}

/**
 * The bytes of engine.wasm with the instruments needed by this job. A saved plan can differ
 * from the open song, so it decides for itself without changing what the page needs.
 */
export function loadEngine(plan) {
  const engine = loadModule('./engine.wasm', 'The audio engine')
  const needsFamilies = plan && wholePlan(plan) ? usesFamilies(plan) : wanted
  if (!needsFamilies) return engine
  whole ??= Promise.all([engine, loadFamilies()]).then((files) => withFamilies(...files))
  whole.catch(() => (whole = undefined))
  return whole
}

/** A freeze or an analysis still requires every instrument. Only an explicit choice can export without them. */
export async function exportEngine(plan, allow) {
  try {
    return await loadEngine(plan)
  } catch (error) {
    if (!(error instanceof MissingFamilies)) throw error
    if (!allow(familyTracks(plan))) throw new DOMException('Export stopped.', 'AbortError')
    return withoutFamilies(await loadModule('./engine.wasm', 'The audio engine'))
  }
}

/** Gives an engine that was made without knowing the `plan` what that needs. */
export async function prepareEngine(engine, plan) {
  if (usesFamilies(plan) && !engine.families) engine.join(await WebAssembly.compile(await loadFamilies()))
}

// Decoding workers that wait for the next file. Ending one takes the processor from the audio thread for about 20 ms,
// enough for a gap in a song that plays, so they are kept.
const decoders = []

/**
 * `job` is a `file` to decode or a `sample` to bring to another rate, or only `part` of it as `partAtRate` makes it. `take` gets the pieces of a
 * long file, each once it is done with the one before. If it fails, the worker ends.
 */
async function decodeWithWorker(job, rate, take, signal) {
  let worker = decoders.pop()
  const wasm = worker ? undefined : await loadEngine()
  worker ??= new Worker(new URL('./decode-worker.js', import.meta.url), { type: 'module' })
  let result, cancel, writing = false
  try {
    signal?.throwIfAborted()
    result = await new Promise((resolve, reject) => {
      // Let an outstanding takeIn finish so the caller can drop its staging key.
      cancel = () => { if (!writing) reject(signal.reason) }
      signal?.addEventListener('abort', cancel, { once: true })
      worker.onmessageerror = () => reject(Error('a background task failed'))
      worker.onerror = (event) => reject(Error(workerFault(event)))
      worker.onmessage = ({ data }) => {
        if (!data.piece) return resolve(data)
        writing = true
        take(data.piece).then(() => {
          writing = false
          if (signal?.aborted) cancel()
          else worker.postMessage({ next: true })
        }, reject)
      }
      worker.postMessage({ ...job, wasm, rate })
    })
    return result
  } finally {
    signal?.removeEventListener('abort', cancel)
    // One that failed may be broken.
    if (result?.ok && decoders.length < READERS) decoders.push(worker)
    else worker.terminate()
  }
}

// Only the whole-file fallback needs this estimate. Read duration without starting playback.
async function warnWhole(file, rate, status) {
  const audio = new Audio()
  const url = URL.createObjectURL(file)
  try {
    audio.preload = 'metadata'
    await new Promise(resolve => {
      const timer = setTimeout(resolve, 3000)
      audio.onloadedmetadata = audio.onerror = () => { clearTimeout(timer); resolve() }
      audio.src = url
    })
    if (Number.isFinite(audio.duration) && audio.duration > LONG_SECONDS) {
      const mb = Math.ceil(audio.duration * rate * 2 * 4 / 1e6)
      status(`Reading this file all at once. Stereo audio alone needs about ${mb} MB of memory.`)
    }
  } finally {
    audio.removeAttribute('src')
    audio.load()
    URL.revokeObjectURL(url)
  }
}

/** Whether a sample must be converted before an engine running at `rate` can play it. A table of waves never is. */
export function needsConversion(sample, rate) {
  if (sample.rate === TABLE_RATE) return false
  return sample.rate !== rate || sample.channels.length > 2
}

/** The sample at another rate and with at most two channels. */
export async function convert(sample, rate) {
  if (!needsConversion(sample, rate)) return sample
  const stereo = sample.channels.length > 2 ? await inStereo(sample) : sample
  if (sample.rate === rate) return stereo
  const result = await decodeWithWorker({ sample: { rate: sample.rate, channels: stereo.channels } }, rate)
  if (!result.ok) throw Error(result.error)
  return result.sample
}

/**
 * The same for a part of a sample as `samplePart` gives it, which has `EDGE_S` more than the seconds up to `to`. Undefined if only the
 * whole sample can be converted: one with more channels, or a part that does not begin at its start.
 */
export async function convertStart(part, rate, to) {
  if (!needsConversion(part, rate)) return part
  if (part.at || part.channels.length > 2) return
  const { channels } = await convert({ rate: part.rate, channels: part.channels }, rate)
  const frames = Math.max(1, Math.round((part.frames * rate) / part.rate))
  // The filter also hears what comes after a frame, so the last of them are not right yet.
  const good = part.channels[0].length === part.frames ? frames : Math.floor((to * rate) / CHUNK) * CHUNK
  if (!good) return
  return { rate, frames, at: 0, channels: channels.map((data) => data.subarray(0, good)) }
}

/** The browser only mixes: at another rate, Chrome would draw straight lines between the samples, which dulls the sound. */
async function inStereo({ rate, channels }) {
  const offline = new OfflineAudioContext(2, channels[0].length, rate)
  const buffer = offline.createBuffer(channels.length, channels[0].length, rate)
  channels.forEach((data, channel) => buffer.copyToChannel(data, channel))
  const source = new AudioBufferSourceNode(offline, { buffer })
  if (MIXED_BY_BROWSER.includes(channels.length)) source.connect(offline.destination)
  else mixDown(source, channels.length)
  source.start()
  return fromBuffer(await offline.startRendering())
}

/** Connects a source to stereo output: its first two channels stay left and right, the others go to the middle. */
function mixDown(source, count) {
  const { context } = source
  const split = new ChannelSplitterNode(context, { numberOfOutputs: count })
  const middle = new GainNode(context, { gain: Math.SQRT1_2 })
  const stereo = new ChannelMergerNode(context, { numberOfInputs: 2 })
  source.connect(split)
  split.connect(stereo, 0, 0).connect(context.destination)
  split.connect(stereo, 1, 1)
  for (let channel = 2; channel < count; channel++) split.connect(middle, channel)
  middle.connect(stereo, 0, 0)
  middle.connect(stereo, 0, 1)
}

function fromBuffer(buffer) {
  return {
    rate: buffer.sampleRate,
    channels: Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i)),
  }
}

/** Read only when posting, so a burst of edits costs one plan and the newest always wins. */
export function planSender(read, post, now = () => performance.now(), later = setTimeout) {
  let material = 0
  let earliest = 0
  let waiting = false
  let serial = 0
  let lastWhole = 0

  function update() {
    if (waiting) return
    const delay = earliest - now()
    if (delay > 0) {
      waiting = true
      later(() => {
        waiting = false
        update()
      }, Math.ceil(delay))
      return
    }
    const words = read(material)
    if (!words.length) return // The page has closed.
    const nextMaterial = planMaterial(words)
    const whole = wholePlan(words)
    const length = words.length
    post(words, ++serial)
    material = nextMaterial
    if (whole) {
      lastWhole = serial
      earliest = now() + length / 2000
    }
  }

  return {
    update,
    /** Whether a newer plan is held back for a moment. */
    waits: () => waiting,
    /** Sends a whole plan, because the engine reads the same one differently now. */
    whole() {
      material = 0
      update()
    },
    // The worklet echoes the serial. Several stale refusals require just one whole plan.
    recover(refused) {
      if (refused === lastWhole) return false
      if (refused > lastWhole) {
        material = 0
        update()
      }
      return true
    },
  }
}

/**
 * `store` holds the samples, `onState({ position, playing, peaks, launches })` hears from the engine, `onSound()` hears when output
 * starts or stops. `onEngineError(error)` handles a broken engine, `report(text)` other problems. `processed(id)` returns the sound of a track that ran
 * through plugins, which is not in the store. `onPlayed(track)` hears that the sound of a `playStream` has ended,
 * `onLayerKey(track, pitch, velocity, on)` gets what the effects on notes of a layer made for an instrument that is not in the engine,
 * `onHits(track, hits)` tells what repeating keys played, as `{ pitch, velocity, time }` on the audio clock, with velocity 0 for an end,
 * `onHeld(place, values)` what the Hold that `watchHeld` chose plays, as `bl_held_notes` writes it,
 * `onLate(device, times)` that a stream of `openBus` came too late, and `onCells(any)` whether the song has launcher cells. `onRenew()` hears that
 * there is a new AudioContext, perhaps with another sample rate: whatever used the old one has to start again. `onLoading()` hears
 * that `loading` may have changed. `onTooLoud(true)` hears that the sound was far too loud and has faded out until `goOn`, and
 * `onTooLoud(false)` that this engine is gone.
 */
export function createAudio({ store, readPlan, onState, onSound, report, onPreview, onEngineError, processed = () => undefined, onMidiKey = () => {}, onLayerKey = () => {}, onPlayed = () => {}, onHits = () => {}, onHeld = () => {}, onLate = () => {}, onCells = () => {}, onRenew = () => {}, onLoading = () => {}, onMissingFamilies = () => {}, onTooLoud = () => {} }) {
  let context = null
  let driver = null, switchNumber = 0, bridge
  // Another sample rate than the output's own, if `renew` got one.
  let rate
  let opening = null
  let port = null
  let engineNode = null
  // The input of the recorder, which of its channels are heard through which tracks, and whether effects that look ahead are left out.
  let input = null
  let hearing = []
  let skipping = false
  // How the metronome sounds, once that was said.
  let clicks = null
  // The effect that is open in the page, or 0.
  let watching = 0
  // The place of the Hold whose notes the page shows, among the effects on played notes.
  let holding = -1
  let showLoad = false
  // What the Meters panel shows, and how the person listens.
  let views = []
  let ears = 0
  // The bands that even out the room, or null.
  let room = null
  // Whether a sound that is far too loud fades out.
  let guarded = true
  // The recorder's node, and what of the song it gets.
  let songTo = null
  let outlets = null
  // The node that gets the second output, and what is in that.
  let secondTo = null
  let second = null
  // The list of `reach`.
  let reach = []
  let cells = false
  // The track of each `playStream` to the number of its stream, and how many blocks after a key the sound came last time.
  const played = new Map()
  let pedal = null
  // The last message about effects on notes, for the next engine.
  let turning = null
  let repeating = null
  let midi = 1
  let layering = null
  let streams = 0
  let lead = 0
  let failed = false
  // Whether the engine was started before any gesture asked for sound.
  let prepared = false
  let sender = null
  // The last whole plan owns these ids. Failed downloads must not hold up Play or retry on every edit.
  let families, retryTimer
  let familyIds = []
  let retryDelay = 2000
  let changed = false
  let seq = 0
  let position = 0
  let made = 0
  let playing = false
  // When the engine last said so.
  let heardAt = 0
  // The samples of the newest whole plan.
  let used = new Set()
  // Where Play would start, in seconds, once somebody has asked.
  let startsAt = null
  let loop = null
  // What the store says of the recordings that the engine gets in pieces.
  const inParts = new Map()
  const uploads = createUploads({
    loop: () => loop,
    async info(id) {
      if (id <= 0 || id >= FIRST_RENDER || !store.sampleRange || processed(id)) return
      const meta = await store.sampleInfo?.(id)
      const rate = context?.sampleRate
      if (!meta || (meta.format && !meta.ranged) || meta.channels > 2 || (meta.rate !== rate && !partsAtRate(meta.rate, rate))) return
      inParts.set(id, meta)
      return { ...meta, rate, frames: framesAtRate(meta, rate) }
    },
    async readRange(id, from, count) {
      const meta = inParts.get(id)
      const { sampleRate } = context
      if (meta.rate === sampleRate) return store.sampleRange(id, from, count)
      const { at, length, skip } = partNeeded(meta, sampleRate, from, count)
      const sample = await store.sampleRange(id, at, length)
      if (sample?.channels[0].length !== length) return
      const result = await decodeWithWorker({ sample, part: { skip, count } }, sampleRate)
      if (!result.ok) throw Error(result.error)
      return result.sample
    },
    load: (id, soon) => load(id, context.sampleRate, soon),
    request,
    playing: () => playing,
    playhead: () => playing ? position : startsAt ?? position,
    changed: () => onLoading(),
    makeRoom(id) {
      for (const other of uploads.ids()) if (other !== id && !used.has(other)) drop(other)
    },
    readers: READERS,
  })
  // Playback clock time when it last looked for recordings that are late, and how often in a row it found one.
  let looked = -Infinity
  let late = 0
  const waiting = []
  // Count-ins that wait for an answer, by their transport number.
  const counts = new Map()
  // Launches that wait for an answer, by their own number.
  const launches = new Map()
  let launched = 0
  // Parts of a loop that the engine is reading, by a number.
  const loops = new Map()
  let loopParts = 0
  // What gave way since the song was last at rest, so that each is said once.
  const gave = new Set()

  // The driver can supply a song clock while the context still plays previews.
  const clock = () => driver?.clock ?? ensureContext()

  function ensureContext() {
    if (context) return context
    const made = (context = new AudioContext({ latencyHint: 'interactive', sampleRate: rate }))
    if (driver && bridge) bridge.openBeside(made, driver).catch(error => report(error.message))
    // After that, which puts the way to the driver in place of the speakers.
    prepareEars(made)
    made.addEventListener('statechange', () => {
      if (made !== context) return
      // The page never closes it, so this was the browser or the system.
      if (made.state === 'closed') return driver ? useDriver(null) : renew()
      resume()
      onSound()
    })
    return made
  }

  /** Use the same restart as a device change, including giving the engine its samples again. */
  async function useDriver(settings) {
    const mine = ++switchNumber
    const back = why => {
      if (mine !== switchNumber) return
      useDriver(null)
      report(output ? 'The driver stopped, so sound is playing through the browser again.' : why)
      settings.onGone?.(why)
    }
    if (driver) {
      driver.close()
      driver = null
      renew(undefined, true)
    }
    if (!settings) return null
    // Other sounds use a worklet in this context, even when the driver runs the engine.
    bridge ??= await import(new URL('./beside.js', import.meta.url)).catch(() => null)
    if (mine !== switchNumber) return null
    let output
    try {
      output = await openDriverOutput({ ...settings, onGone: back,
        onReset: () => settings.onReset ? settings.onReset() : back('The driver asked to be restarted.') })
    } catch (error) {
      back(error.message)
      return null
    }
    if (mine !== switchNumber) { output.close(); return null }
    driver = output
    renew(output.clock.sampleRate, true)
    return output
  }

  /** Lets go of an output that is of no use any more and opens a new one, at `wanted` Hz if given. The song stops where it was. */
  function renew(wanted, switching = false) {
    const old = context
    if (!old && !driver) return
    rate = driver?.clock.sampleRate ?? wanted
    preview.stop()
    letGo()
    input = null
    songTo = null
    secondTo = null
    lead = 0
    context = null
    if (old && old.state !== 'closed') old.close().catch(() => {})
    onRenew(switching)
    silence()
    open().catch((error) => report(error.message))
    resume()
    onSound()
  }

  /** Starts output again after autoplay blocking, a phone call or a device change. Harmless when it runs. */
  function resume() {
    if (context && context.state !== 'running' && context.state !== 'closed' && !document.hidden) {
      // Refused until the next gesture or the end of the interruption; both call this again.
      context.resume().catch((error) => console.info('Sound is waiting:', error.message))
    }
  }

  function open() {
    if (opening) return opening
    const mine = (opening = start().catch((error) => {
      if (opening === mine) opening = null
      throw error
    }))
    onLoading()
    mine.catch(() => {}).then(onLoading)
    return mine
  }

  async function start() {
    const target = ensureContext()
    if (!driver && !target.audioWorklet) throw Error('Audio needs a secure address: use https or localhost')
    const parts = Promise.all([
      // Without the instruments of blood-sound, which a plan asks for. Compiling them here would hold up the sound.
      loadModule('./engine.wasm', 'The audio engine'),
      !driver && arrive(() => target.audioWorklet.addModule(new URL('./worklet.js', import.meta.url))),
    ])
    // Whatever becomes of an output that was replaced meanwhile, the new one counts.
    const [wasm] = await parts.catch((error) => {
      if (target === context) throw error
      return []
    })
    if (target !== context) return open()
    const makeNode = driver ? driver.node : (name, options) => new AudioWorkletNode(target, name, options)
    const node = makeNode('bloodline-engine', {
      // The input of the recorder. The worklet gets its channels as they are.
      numberOfInputs: 1,
      channelCount: 32,
      channelCountMode: 'clamped-max',
      channelInterpretation: 'discrete',
      // The second output has what is recorded of the song, a pair of channels for each source.
      // The third has what only the player hears. It is connected while there is a second output.
      numberOfOutputs: 3,
      outputChannelCount: [2, SONG_CHANNELS, 2],
      processorOptions: { wasm },
    })
    node.onprocessorerror = (event) => fail(node, event?.error ?? Error('The audio processor stopped'))
    node.port.onmessage = ({ data }) => {
      if (node.port === port) receive(node, data)
    }
    node.connect(target.destination)
    port = node.port
    if (families) clearRetry()
    families = undefined
    engineNode = node
    if (!driver) input?.connect(node)
    if (songTo) node.connect(songTo, 1, 1)
    if (outlets) port.postMessage(outlets)
    if (secondTo) node.connect(secondTo, 2)
    if (second) port.postMessage(second)
    if (skipping) port.postMessage({ type: 'skipLate', on: true })
    if (clicks) port.postMessage(clicks)
    if (watching) port.postMessage({ type: 'watch', device: watching })
    if (holding >= 0) port.postMessage({ type: 'watchHeld', place: holding })
    if (showLoad) port.postMessage({ type: 'showLoad', on: true })
    if (views.length) port.postMessage({ type: 'view', sources: views })
    if (ears) port.postMessage({ type: 'ears', way: ears })
    if (room) port.postMessage({ type: 'evenOut', sides: room })
    if (!guarded) port.postMessage({ type: 'guard', on: false })
    if (hearing.length) port.postMessage({ type: 'hear', inputs: hearing })
    if (reach.length) port.postMessage({ type: 'reach', list: reach })
    if (turning) port.postMessage(turning)
    if (repeating) port.postMessage(repeating)
    if (layering) port.postMessage(layering)
    // One that takes the place of another goes on at the same place in the song.
    if (position) port.postMessage({ type: 'seek', at: position, seq })
    if (failed) {
      failed = false
      onSound()
    }
    // It may still be waiting to send a plan when its engine fails, and must not send that to the next one.
    sender = planSender(readPlan, (words, serial) => {
      if (node.port === port) sendPlan(words, serial)
    })
    if (changed) sender.update()
  }

  function receive(node, message) {
    if (message.type === 'midiKey') {
      if (message.midi === midi) onMidiKey(message.track, message.pitch, message.velocity, message.on)
    } else if (message.type === 'layerKey') onLayerKey(message.track, message.pitch, message.velocity, message.on)
    else if (message.type === 'played') {
      lead = message.lead - 1
      for (const [track, id] of played) if (message.id === id) endPlayed(track)
    } else if (message.type === 'tooLoud' && guarded) onTooLoud(true)
    else if (message.type === 'held') onHeld(message.place, message.values)
    else if (message.type === 'hits') onHits(message.track, message.hits)
    else if (message.type === 'late') onLate(message.device, message.times)
    else if (message.type === 'answer') waiting.shift()?.(message)
    else if (message.type === 'failed') fail(node, Error(message.message))
    else if (message.type === 'families') {
      if (message.error) {
        modules.delete('./families.wasm')
        whole = undefined
        return noFamilies()
      }
      families = 'here'
      clearRetry()
      sender.whole()
      onLoading()
    }
    else if (message.type === 'count') {
      counts.get(message.seq)?.(message)
      counts.delete(message.seq)
    }
    else if (message.type === 'launch') {
      launches.get(message.seq)?.(message)
      launches.delete(message.seq)
    }
    else if (message.type === 'loop') {
      loops.get(message.id)?.(message)
      loops.delete(message.id)
    }
    else if (message.type === 'shed') {
      if (!message.what) gave.clear()
      else if (!gave.has(message.what)) {
        gave.add(message.what)
        report(SHED[message.what])
      }
    }
    else if (message.type === 'refused') {
      if (message.code === 11 && sender.recover(message.serial)) return
      report(`The audio engine refused the arrangement (code ${message.code}). You are hearing an older version.`)
    } else if (message.seq === seq) {
      position = message.position
      made = message.made
      playing = message.playing
      uploads.advance()
      heardAt = message.time ?? clock().currentTime
      if (playing) listenForLate()
      else {
        late = 0
        looked = -Infinity
      }
      onState(message)
    }
  }

  /** Says so when the song has come to a recording that has not arrived. One that is a moment late is not worth a word. */
  function listenForLate() {
    if (heardAt - looked < LATE_S) return
    looked = heardAt
    late = uploads.missing(position, 0).length ? late + 1 : 0
    if (late === 2) report(LATE)
  }

  /**
   * Gives up on an engine. The next gesture or command starts a new one, which gets the plan and samples again. Only the
   * processor itself can declare a fatal error. Device changes may pause the context.
   */
  function fail(node, error) {
    if (node.port !== port) return
    letGo()
    failed = true
    onEngineError(error)
    silence()
    onSound()
  }

  /** Nothing of the engine is left, and nobody waits for it. */
  function letGo() {
    engineNode?.disconnect()
    input?.disconnect()
    port = opening = engineNode = null
    playing = false
    onTooLoud(false)
    uploads.clear()
    gave.clear()
    for (const answer of loops.values()) answer({ total: 0, parts: [] })
    loops.clear()
    endPlayed()
    for (const resolve of waiting.splice(0)) resolve({ ok: false })
    for (const resolve of counts.values()) resolve({ frame: -1, latency: 0 })
    counts.clear()
    for (const resolve of launches.values()) resolve(NO_ENGINE)
    launches.clear()
  }

  function endPlayed(track) {
    for (const one of track ? [track] : [...played.keys()]) if (played.delete(one)) onPlayed(one)
  }

  // Send keys and wheels in order, including those played while the worklet starts.
  function sendLive(message, transfer = []) {
    // While a new engine is on its way, it gets what waits.
    if (failed && !opening) return endPlayed()
    if (port) return port.postMessage(message, transfer)
    open()
      .then(() => failed || (message.midi && message.midi !== midi) || port.postMessage(message, transfer))
      .catch((error) => {
        endPlayed()
        report(error.message)
      })
  }

  /** For the engine that is there or on its way, but no reason to start one. */
  function whenOpen(message, transfer) {
    if (port) port.postMessage(message, transfer)
    else opening?.then(() => port?.postMessage(message, transfer), () => {})
  }

  function silence() {
    onState({ position, playing: false, peaks: new Float32Array(0) })
  }

  function command(type, at) {
    const mine = ++seq
    if (at !== undefined) {
      position = made = startsAt = at
      uploads.advance(true)
    }
    open()
      .then(() => {
        resume()
        port?.postMessage({ type, at, seq: mine })
      })
      .catch((error) => {
        report(error.message)
        silence()
      })
  }

  function request(message, transfer = []) {
    if (!port) return Promise.resolve({ ok: false })
    return new Promise((resolve) => {
      waiting.push(resolve)
      port.postMessage(message, transfer)
    })
  }

  /** Gives the engine the instruments of blood-sound, which play from the next plan on. */
  async function sendFamilies() {
    const target = port
    // A background retry must not put Play on hold again.
    families = families === 'missing' ? 'retrying' : 'coming'
    if (families === 'coming') onLoading()
    try {
      const wasm = await loadFamilies()
      const ready = heat(wasm, context?.sampleRate ?? 48000)
      // At rest nobody hears the audio thread work, so a song need not wait for it to open.
      if (playing) await ready
      if (port === target) target.postMessage({ type: 'families', wasm })
    } catch {
      if (port === target) noFamilies()
    }
  }

  function clearRetry() {
    clearTimeout(retryTimer)
    globalThis.removeEventListener?.('online', retry)
    retryDelay = 2000
    onMissingFamilies([])
  }

  function retry() {
    clearTimeout(retryTimer)
    if (families === 'missing' && familyIds.length && port && globalThis.navigator?.onLine !== false) sendFamilies()
  }

  function noFamilies() {
    families = familyIds.length ? 'missing' : undefined
    onLoading()
    if (!familyIds.length) return
    onMissingFamilies(familyIds)
    // Also recover from an interrupted transfer that did not change the browser's online state.
    globalThis.addEventListener?.('online', retry)
    if (globalThis.navigator?.onLine !== false) {
      retryTimer = setTimeout(retry, retryDelay)
      retryDelay = Math.min(60_000, retryDelay * 2)
    }
  }

  function sendPlan(plan, serial) {
    if (wholePlan(plan) && families !== 'here') {
      familyIds = familyTracks(plan)
      if (!familyIds.length) {
        if (families) clearRetry()
        if (families === 'missing') families = undefined
      } else if (!families) sendFamilies()
      else if (families === 'missing' || families === 'retrying') onMissingFamilies(familyIds)
    }
    // Read before it is sent, because sending may hand its memory over.
    loop = plan[4] ? { start: plan[5], end: plan[6] } : null
    const places = wholePlan(plan) && planPlaces(plan)
    const hasCells = plan[19] > 0
    const waitForRooms = !!places && plan[11] > 0
    const transfer = plan.buffer instanceof ArrayBuffer && plan.byteLength === plan.buffer.byteLength ? [plan.buffer] : []
    port.postMessage({ type: 'plan', words: plan, serial, waitForRooms }, transfer)
    if (!places) return uploads.advance(true)
    if (cells !== hasCells) {
      cells = !cells
      // It may ask for another plan.
      queueMicrotask(() => onCells(cells))
    }
    used = new Set(places.keys())
    const soon = uploads.want(places, (error, id) => {
      // The sound of a plugin track was made anew before this one was read. A plan with the new one follows.
      if (error.missing && id >= FIRST_RENDER) return
      report(`An audio file could not be loaded: ${error.message}`)
    })
    // Otherwise every recording that was deleted this evening stays. What makes the others lets go of them itself.
    for (const id of uploads.unused()) if (id < FIRST_RENDER) drop(id)
    if (uploads.arriving().length) onLoading()
    // Keep the old room while a newly selected file is being read from storage.
    const target = port
    if (waitForRooms) soon.then(() => target.postMessage({ type: 'roomsReady', serial }))
  }

  /** The audio thread keeps what still sounds with it until that ends. */
  function drop(id) {
    if (uploads.drop(id) && port && !failed) port.postMessage({ type: 'drop', id })
  }

  /** The sample at the engine's rate. Of a long one it may give only a part with the seconds `soon`; see `createUploads`. */
  async function load(id, rate, soon) {
    const made = processed(id)
    const part = !made && soon && store.samplePart && (await store.samplePart(id, soon[0], soon[1] + EDGE_S, CHUNK))
    if (part) {
      const start = await convertStart(part, rate, soon[1])
      if (start) return start
    }
    const sample = made ?? (await store.sample(id))
    return sample && convert(sample, rate)
  }

  const preview = createPreview({ context: ensureContext, store, report, onState: onPreview })

  return {
    preview,
    /** Call on every user gesture: browsers allow sound only after one. */
    gesture() {
      open().catch((error) => report(error.message))
      resume()
    },
    resume,
    renew,

    play(at) {
      preview.stop()
      command('play', at)
    },
    stop: () => command('stop'),

    /**
     * Plays from `at` seconds after a count-in. Resolves to `{ frame, latency }`: the context's frame at which the song
     * starts, or -1 if it will not, and the frames from there until it leaves the engine. With `until` it stops at that second.
     */
    async count(at, beats, until) {
      preview.stop()
      const mine = ++seq
      position = made = startsAt = at
      uploads.advance(true)
      await open()
      resume()
      if (failed) return { frame: -1, latency: 0 }
      return new Promise((resolve) => {
        counts.set(mine, resolve)
        port.postMessage({ type: 'count', at, beats, until, seq: mine })
      })
    },

    /**
     * Launches a cell (`go`) or a `row`, stops a track or gives it `back` to the song, does that to all of them
     * (`stopAll`, `backAll`), or takes back what track `id` waits for if that is still launch `expected`. `grid` is
     * `now`, `beat` or `bar`. A song at rest starts at `at` seconds. Resolves to `{ seq, code, frame, beat }`: 0 or why not,
     * as in `bl_launch`, the context's frame of the switch and the beat of the song there.
     */
    async launch(asked) {
      return (await this.launchAll([asked]))[0]
    },

    /** Does that for several, which the engine gets before the same block, in their order. */
    async launchAll(list) {
      const starts = list.some(({ action }) => action === 'go' || action === 'row')
      if (starts) preview.stop()
      const all = list.map(({ action, id = 0, grid = 'bar', expected = 0, at = position }) => ({ seq: ++launched, action: LAUNCHES[action], id, expected, grid: LAUNCH_GRIDS[grid], at }))
      await open()
      if (starts) resume()
      if (failed) return all.map(({ seq }) => ({ seq, ...NO_ENGINE }))
      const answers = all.map(({ seq }) => new Promise((resolve) => launches.set(seq, resolve)))
      port.postMessage({ type: 'launches', all })
      return Promise.all(answers)
    },

    /** Starts or ends a note played by hand, in the next block of the engine. See `bl_live`. `past` skips the effects on notes. */
    live(track, pitch, velocity, on, outside = false, past = false) {
      sendLive({ type: 'live', track, pitch, velocity, on, midi: outside ? midi : 0, ...(past && { past }) })
    },

    /** Says that a synth outside the computer plays a note, for the effects that take their notes from its track. */
    lead(track, pitch, velocity, on) {
      port?.postMessage({ type: 'lead', track, pitch, velocity, on })
    },

    /** Forget pending hardware keys, including the notes held by an arpeggiator. */
    clearMidi(track) {
      midi++
      if (port && track && turning?.track === track && turning.words.length) {
        port.postMessage({ type: 'noteEffects', track, words: new Float64Array(0) })
        port.postMessage(turning)
      }
    },

    /** Has the keys for a track go through effects on notes, as `bl_note_effects` takes them. */
    noteEffects(track, words) {
      turning = { type: 'noteEffects', track, words }
      port?.postMessage(turning)
    },

    /** Has keys repeat every `step` beats while they are held, or not any more for 0. See `bl_repeat`. */
    repeat(step) {
      repeating = { type: 'repeat', step }
      port?.postMessage(repeating)
    },

    /** Holds a key that repeats, or lets go of it. `onHits` hears what it plays. */
    repeatKey(track, pitch, velocity, on) {
      sendLive({ type: 'repeatKey', track, pitch, velocity, on })
    },

    /** How hard a repeating key is pressed, from 0 to 1. */
    repeatPress(pitch, pressure) {
      port?.postMessage({ type: 'repeatPress', pitch, pressure })
    },

    /** Has other tracks sound with the keys for a track, as `app_layers` writes them, and some through effects of their own, from `layerChains`. */
    layers(track, words, chains = []) {
      layering = { type: 'layers', track, words, chains }
      port?.postMessage(layering)
    },

    /** Moves the finger on one key. See `bl_express`. */
    express(track, pitch, bend, brightness, pressure) {
      sendLive({ type: 'express', track, pitch, bend, brightness, pressure })
    },

    /** A pedal can go down before the first key opens the stream. */
    pedal(track, value) {
      pedal = { type: 'pedal', track, value }
      sendLive(pedal)
    },

    /** Moves a controller of an instrument in the companion, from 0 to 1. */
    control(track, setting, value) {
      sendLive({ type: 'control', track, setting, value })
    },

    wheels(track, bend, modulation, pressure) {
      sendLive({ type: 'wheels', track, bend, modulation, pressure })
    },

    /**
     * Until `onPlayed`, `live` plays this track through a stream of the companion: `{ track, port, bpm, beatsPerBar, held, wheels, lanes }`,
     * as in `PlayedStream`. There is one at a time for each track.
     */
    playStream(stream) {
      played.set(stream.track, ++streams)
      lead = Math.max(lead, this.blocks())
      sendLive({ type: 'played', id: streams, lead, ...stream }, [stream.port])
      if (pedal?.track === stream.track && pedal.value) sendLive({ ...pedal, streamOnly: true })
    },

    /** How many blocks the browser asks for at once. None of them can wait for the companion. */
    blocks() {
      const { baseLatency = 0, sampleRate } = ensureContext()
      return Math.max(2, Math.ceil((baseLatency * sampleRate) / 128))
    },

    /** Holds the song back for groups, returns and the main track whose sound goes through plugins: rows of `{ device, frames }`. */
    reach(list) {
      reach = list
      if (!port) return
      port.postMessage({ type: 'reach', list })
      sender?.whole()
    },

    /** Sends what leaves at the place of a device through a stream of the companion, as in `BusStream`, until `closeBus`. */
    openBus(stream) {
      whenOpen({ type: 'openBus', ...stream }, [stream.port])
    },

    /** Gives a stream other lanes, of an instrument played by hand by its `track` or of `openBus` by its `device`. */
    streamLanes(change) {
      port?.postMessage({ type: 'streamLanes', ...change })
    },

    /** Has the stream of `playStream` on a track play the notes of the song too, as in `PlayedStream.sing`, or no longer with null. */
    streamNotes(track, song) {
      sendLive({ type: 'streamNotes', track, song })
    },

    closeBus(device) {
      whenOpen({ type: 'closeBus', device })
    },

    /** Takes the node with the sound of an input that was just opened, which `hear` sends through a track. */
    connectInput(node) {
      input = node
      if (!driver && engineNode) input.connect(engineNode)
    },

    /** Sends channels of the input through the effects of tracks: `{ track, left, right }` for each, or none. */
    hear(inputs) {
      hearing = inputs
      if (port) return port.postMessage({ type: 'hear', inputs })
      open().catch((error) => report(error.message))
    },

    /** Sets how the metronome sounds: `level` in dB, `sound`, clicks in a beat, and whether the song has them too. */
    clicks({ level, sound, parts, song }) {
      clicks = { type: 'clicks', level: 10 ** (level / 20), sound, parts, song }
      port?.postMessage(clicks)
    },

    /** Gives a node of the recorder the sound of `outlets` at its second input, and no other node any more. */
    connectSong(node) {
      if (engineNode && songTo) engineNode.disconnect(songTo, 1, 1)
      songTo = node
      if (engineNode && node) engineNode.connect(node, 1, 1)
    },

    /**
     * What is recorded of the song: `{ track, after }` for each source, with track 0 for the main track and `after` for the
     * sound after its volume. Each gets two channels, in this order. They come `later` frames after they are heard.
     */
    outlets(sources, later = 0) {
      outlets = { type: 'outlets', sources, later }
      if (port) return port.postMessage(outlets)
      open().catch((error) => report(error.message))
    },

    /** Gives a node the second output, and no other node any more. */
    connectSecond(node) {
      if (engineNode && secondTo) engineNode.disconnect(secondTo, 2)
      secondTo = node
      if (engineNode && node) engineNode.connect(node, 2)
    },

    /** What the second output has: `what` as in `bl_second`, and the ids of the tracks and cells that only it has. */
    second({ what, marks }) {
      if (!what && !second) return
      second = what ? { type: 'second', what, marks } : null
      port?.postMessage(second ?? { type: 'second', what, marks: [] })
    },

    /** Leaves out the effects that look ahead, from the next whole plan on. */
    skipLate(on) {
      skipping = on
      port?.postMessage({ type: 'skipLate', on })
    },

    clock,

    /** The AudioContext, for the recorder. */
    context: ensureContext,

    /** The same if there is one already, else null. */
    opened: () => context,

    seek: (at) => command('seek', at),

    /** Transfers only the selected reference to the speaker path. */
    reference(settings) {
      if (!settings && !port) return
      const buffers = settings?.channels?.map((side) => side.buffer) ?? []
      sendLive({ type: 'reference', settings }, [...new Set(buffers)])
    },

    /** Starts (1) or ends (0) the measurement of what plays. See `bl_measure`. */
    measure(action) {
      open()
        .then(() => port?.postMessage({ type: 'measure', action }))
        .catch((error) => report(error.message))
    },

    /** Measures what this effect does, or none for 0. The reports then have `effect`. See `bl_watch`. */
    watch(device) {
      watching = device
      port?.postMessage({ type: 'watch', device })
    },

    /** Has `onHeld` hear what the Hold at this place among the effects on played notes holds, each time that changes, or not any more for −1. */
    watchHeld(place) {
      holding = place
      port?.postMessage({ type: 'watchHeld', place })
    },

    /** Has that Hold end a key, its bass note for 128, or everything for 129. See `bl_let_held_go`. */
    letHeldGo(key) {
      if (holding >= 0) port?.postMessage({ type: 'letGo', place: holding, key })
    },

    /** One round of what a looper plays, as `{ rate, channels }`, or null if it has nothing. It is read in parts, so that the sound goes on. */
    async readLoop(device) {
      await open()
      resume()
      if (failed || !device) return null
      const from = port
      const channels = []
      for (let at = 0, total = 1; at < total; at += LOOP_PART) {
        const id = ++loopParts
        const answer = await new Promise((resolve) => {
          loops.set(id, resolve)
          port.postMessage({ type: 'readLoop', id, device, at, frames: LOOP_PART })
        })
        if (!answer.total || port !== from || (at && answer.total !== total)) return null
        total = answer.total
        answer.parts.forEach((part, i) => (channels[i] ??= new Float32Array(total)).set(part, at))
      }
      return { rate: context.sampleRate, channels }
    },

    /** What a looper has as `read` of web/loop-layers.js, all its parts together, with `rate`. Null if there is nothing or it changed meanwhile. */
    async readLayers(device) {
      await open()
      resume()
      if (failed) return null
      const from = port
      let all = null
      for (let at = 0; !all || at * 1024 < all.frames; at += LAYER_PARTS) {
        const id = ++loopParts
        const { read } = await new Promise((resolve) => {
          loops.set(id, resolve)
          port.postMessage({ type: 'readLayers', id, device, from: at, count: LAYER_PARTS })
        })
        if (!read || port !== from || (all && (all.edits !== read.edits || all.half !== read.half || all.backwards !== read.backwards))) return null
        if (all) all.parts.push(...read.parts)
        else all = read
      }
      return { ...all, rate: context.sampleRate }
    },

    /** Presses a looper past its settings; see `bl_loop_press`. */
    pressLoop(device, which) {
      open()
        .then(() => (resume(), port?.postMessage({ type: 'pressLoop', device, which })))
        .catch((error) => report(error.message))
    },

    /** Include the engine's current load in the usual meter reports. */
    showLoad(on) {
      showLoad = on
      port?.postMessage({ type: 'showLoad', on })
    },

    /** Measures these tracks, 0 for the main track, `anew` from nothing. The reports then have `views`. See `bl_view`. */
    view(sources, anew) {
      views = sources
      port?.postMessage({ type: 'view', sources, anew })
    },

    /** What the ears get, by its place in web/ears.js. Exports and recordings stay as they are. */
    listenAs(way) {
      ears = way
      port?.postMessage({ type: 'ears', way })
    },

    /** Whether a sound that is far too loud fades out on its way to the speakers. Off also brings back one that did. */
    guard(on) {
      guarded = on
      guardPreviews(on, () => report('This preview was far too loud, so it was faded out.'),
        () => report('Previews are silent, because the guard against loud noise could not be loaded. Load the page again, or switch off “Loud noise fades out” in Preferences, Audio.'))
      port?.postMessage({ type: 'guard', on })
    },
    /** Brings the sound back after `onTooLoud`. */
    goOn: () => port?.postMessage({ type: 'goOn' }),

    /** Evens out the room for the ears, in the song and in previews, with the bands of `roomBands`, or not at all for null. As `listenAs`, it changes no export or recording. */
    evenOut(sides) {
      room = sides
      evenPreviews(sides)
      port?.postMessage({ type: 'evenOut', sides })
    },

    /** Replaces the arrangement and loads the samples it is the first to use. */
    planChanged() {
      changed = true
      if (port) return sender.update()
      // The engine, the plan and the samples are there before the first Play. An error is reported by the gesture that tries again.
      if (!prepared) open().catch(() => {})
      prepared = true
    },

    /**
     * What a song that starts at `at` seconds still needs: the engine while it starts, and recordings on their way to it, as `{ key }`.
     * With `whole` also a plan that is held back, in which something may only just have become ready.
     */
    loading(at, whole) {
      startsAt = at
      uploads.advance()
      if (opening && !port) return [{ key: 'engine' }]
      const list = familyIds.length && families === 'coming' ? [{ key: 'families', name: 'the instruments' }] : []
      for (const { id, there } of uploads.missing(at)) list.push({ key: `sample ${id}`, steps: there })
      if (whole && sender?.waits()) list.push({ key: 'plan' })
      return list
    },

    /** Whether the engine still gets recordings, also those that Play does not wait for. */
    arriving: () => uploads.arriving().length > 0,

    /** The ids of the recordings that the engine still gets, and of those that it cannot get. */
    recordings() {
      const own = (id) => id < FIRST_RENDER
      return { coming: uploads.arriving().filter(own), gone: uploads.lost().filter(own) }
    },

    /** Where the engine is in the song now, in seconds. What is heard may be a little behind. Without reports it stands still. */
    playhead: () => ({ position: made + (playing ? Math.min(LONGEST_GUESS, Math.max(0, clock().currentTime - heardAt)) : 0), playing }),

    /** Sends a sample to the engine before a plan needs it. While the sound is off, nothing waits for that. */
    async provide(id) {
      if (!port || failed || uploads.has(id)) return
      const done = uploads.provide(id).catch((error) => report(`A processed track could not be loaded: ${error.message}`))
      if (context.state === 'running') await done
    },

    /** Replaces a part of a sample that the engine has or is getting. Resolves to where the song was, in seconds, when it arrived. */
    async patch(id, at, channels) {
      if (!port || failed || !uploads.has(id)) return
      let last
      for (const { at: into, parts } of chunks(channels)) {
        const copies = parts.map((data) => data.slice())
        last = request({ type: 'write', id, at: at + into, parts: copies }, copies.map((data) => data.buffer))
      }
      return (await last)?.position
    },

    load: (id) => load(id, ensureContext().sampleRate),

    /** Release any copy already sent to the engine and cancel an upload still in progress. */
    dropSample: drop,

    /** Forgets every sample, for a new project. */
    dropSamples() {
      for (const id of uploads.ids()) port.postMessage({ type: 'drop', id, now: true })
      uploads.clear()
    },

    running: () => (driver?.clock ?? context)?.state === 'running' && !failed,
    useDriver,
    driver: () => driver,

    context: ensureContext,

    sampleRate: () => ensureContext().sampleRate,

    /** Decodes a WAV file at this rate, which may be its own. */
    async decodeAt(file, rate) {
      const result = await decodeWithWorker({ file }, rate)
      if (!result?.ok) throw Error('it could not be read')
      return result.sample
    },

    /**
     * Decodes an audio file to the output's sample rate and at most two channels, or to the single channel `pick`, which is `picked` then.
     * `pieces`, as `{ frames, take }`, gets a long recording in pieces of so many frames, and the result has no `channels`; see
     * `decodeWaveBlob`. An error of `take` ends it.
     */
    async decode(file, pick = -1, pieces, status) {
      // For an empty file WebKit never answers, and then decodes nothing after it either.
      if (!file.size) throw Error('it is empty')
      const kind = await sniffFormat(file, !!pieces)
      const compressed = kind && kind !== 'wav' && kind !== 'aiff' ? kind : undefined
      if (kind && typeof Worker !== 'undefined') {
        const rate = ensureContext().sampleRate
        let refused
        const take = pieces && ((piece) => pieces.take(piece).catch((error) => { throw (refused = error) }))
        const job = { file, pick, compressed, pieceFrames: pieces?.frames }
        const result = await decodeWithWorker(job, rate, take, pieces?.signal).catch((error) => ({ ok: false, error: error.message }))
        pieces?.signal?.throwIfAborted()
        if (refused) throw refused
        if (result.ok) return result.sample
        if (kind === 'aiff' || (compressed && result.error)) throw Error(result.error ?? 'it could not be read as AIFF')
      }
      if (status && typeof Audio !== 'undefined') await warnWhole(file, ensureContext().sampleRate, status)
      pieces?.signal?.throwIfAborted()
      const channels = []
      let rate
      for await (const part of monoFiles(await file.arrayBuffer())) {
        const decoded = fromBuffer(await ensureContext().decodeAudioData(part))
        channels.push(...decoded.channels)
        rate = decoded.rate
      }
      if (!channels[0]?.length) throw Error('it has no audio')
      if (pick >= 0) {
        if (!channels[pick]) throw Error('it does not have this channel')
        return { rate, channels: [channels[pick]], picked: true }
      }
      return convert({ rate, channels }, rate)
    },

    /** Renders the arrangement as fast as it can. `missing` counts samples that could not be found. */
    async bounce(words, span) {
      try {
        const rate = ensureContext().sampleRate
        const engine = new Engine(await WebAssembly.compile(await loadEngine(words)), rate)
        let missing = 0
        for (const id of planSamples(mixPlan(words))) {
          const sample = await load(id, rate)
          if (!sample) {
            missing++
            continue
          }
          if (!engine.begin(id, sample.channels.length, sample.channels[0].length)) {
            throw Error('The project holds too much audio to export')
          }
          for (const { at, parts } of chunks(sample.channels)) {
            engine.write(id, at, parts)
            await breathe()
          }
        }
        const mix = await renderMix(engine, words, rate, span)
        return { wav: new Blob(await encodeWav(mix, rate), { type: 'audio/wav' }), peak: mix.peak, missing }
      } catch (error) {
        // This engine is separate from playback. Keep the live worklet running.
        if (!(error instanceof WebAssembly.RuntimeError)) throw error
        onEngineError(error)
        throw Error('The audio engine stopped while exporting the mix.', { cause: error })
      }
    },
  }
}
