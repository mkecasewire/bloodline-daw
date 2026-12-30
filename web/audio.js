// Audio output, decoding and export. Owns the AudioContext and the worklet that runs engine.wasm.
import { Engine } from './engine.js'
import { breathe, chunks, planMaterial, planSamples, wholePlan } from './wasm.js'
import { encodeWav, monoFiles, renderMix } from './wav.js'

// Chunks on their way to the audio thread at once: enough to load quickly, few enough not to disturb playback.
const CHUNKS_IN_FLIGHT = 8
// Browsers mix these channel counts down to stereo. Of any other they keep the first two and drop the rest.
const MIXED_BY_BROWSER = [1, 2, 4, 6]

let engineBytes
/** The bytes of engine.wasm, fetched once. */
export function loadEngine() {
  engineBytes ??= fetch(new URL('./engine.wasm', import.meta.url)).then((response) => {
    if (!response.ok) throw Error(`The audio engine could not be loaded (HTTP ${response.status})`)
    return response.arrayBuffer()
  })
  engineBytes.catch(() => (engineBytes = undefined))
  return engineBytes
}

/** Whether a sample must be converted before an engine running at `rate` can play it. */
export function needsConversion(sample, rate) {
  return sample.rate !== rate || sample.channels.length > 2
}

/** The sample at another rate and with at most two channels. */
async function convert(sample, rate) {
  if (!needsConversion(sample, rate)) return sample
  const { channels } = sample
  const frames = Math.max(1, Math.round((channels[0].length * rate) / sample.rate))
  const offline = new OfflineAudioContext(Math.min(2, channels.length), frames, rate)
  const buffer = offline.createBuffer(channels.length, channels[0].length, sample.rate)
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
    post(words, ++serial)
    material = planMaterial(words)
    if (wholePlan(words)) {
      lastWhole = serial
      earliest = now() + words.length / 2000
    }
  }

  return {
    update,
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
 * `store` holds the samples, `onState({ position, playing, peaks })` hears from the engine, `onSound()` hears when output
 * starts or stops and `report(text)` tells the user about problems.
 */
export function createAudio({ store, readPlan, onState, onSound, report }) {
  let context = null
  let opening = null
  let port = null
  let failed = false
  let sender = null
  let changed = false
  let seq = 0
  let position = 0
  // Sample id to a token for that upload; a dropped or replaced upload loses its token and stops.
  const sent = new Map()
  let uploads = Promise.resolve()
  const waiting = []

  function ensureContext() {
    if (context) return context
    context = new AudioContext({ latencyHint: 'interactive' })
    context.addEventListener('statechange', () => {
      resume()
      onSound()
    })
    return context
  }

  /** Starts output again after autoplay blocking, a phone call or a device change. Harmless when it runs. */
  function resume() {
    if (context && context.state !== 'running' && context.state !== 'closed' && !document.hidden) {
      // Refused until the next gesture or the end of the interruption; both call this again.
      context.resume().catch((error) => console.info('Sound is waiting:', error.message))
    }
  }

  function open() {
    opening ??= start().catch((error) => {
      opening = null
      throw error
    })
    return opening
  }

  async function start() {
    const target = ensureContext()
    if (!target.audioWorklet) throw Error('Audio needs a secure address: use https or localhost')
    const [wasm] = await Promise.all([
      loadEngine(),
      target.audioWorklet.addModule(new URL('./worklet.js', import.meta.url)),
    ])
    const node = new AudioWorkletNode(target, 'bloodline-engine', {
      numberOfInputs: 0,
      outputChannelCount: [2],
      processorOptions: { wasm },
    })
    node.onprocessorerror = () => fail(node, 'unexpected error')
    node.port.onmessage = ({ data }) => {
      if (node.port === port) receive(node, data)
    }
    node.connect(target.destination)
    port = node.port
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
    if (message.type === 'answer') waiting.shift()?.(message.ok)
    else if (message.type === 'failed') fail(node, message.message)
    else if (message.type === 'refused') {
      if (message.code === 11 && sender.recover(message.serial)) return
      report(`The audio engine refused the arrangement (code ${message.code}). You are hearing an older version.`)
    } else if (message.seq === seq) {
      position = message.position
      onState(message)
    }
  }

  /** Gives up on an engine. The next gesture or command starts a new one, which gets the plan and samples again. */
  function fail(node, reason) {
    if (node.port !== port) return
    node.disconnect()
    port = opening = null
    failed = true
    sent.clear()
    for (const resolve of waiting.splice(0)) resolve(false)
    report(`Audio has stopped: ${reason}. Press play to start it again.`)
    silence()
    onSound()
  }

  function silence() {
    onState({ position, playing: false, peaks: new Float32Array(0) })
  }

  function command(type, at) {
    const mine = ++seq
    if (at !== undefined) position = at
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
    if (!port) return Promise.resolve(false)
    return new Promise((resolve) => {
      waiting.push(resolve)
      port.postMessage(message, transfer)
    })
  }

  function sendPlan(plan, serial) {
    port.postMessage({ type: 'plan', words: plan, serial })
    if (!wholePlan(plan)) return
    for (const id of planSamples(plan)) {
      if (sent.has(id)) continue
      const token = {}
      sent.set(id, token)
      uploads = uploads
        .then(() => upload(id, () => sent.get(id) === token))
        .catch((error) => report(`An audio file could not be loaded: ${error.message}`))
    }
  }

  async function upload(id, current) {
    if (!current()) return
    const sample = await load(id, context.sampleRate)
    if (!current()) return
    if (!sample) throw Error('it is missing from storage, so its clips are silent')
    const { channels } = sample
    const accepted = await request({ type: 'begin', id, channels: channels.length, frames: channels[0].length })
    if (!accepted && current()) throw Error('the project holds too much audio')
    const flying = []
    for (const { at, parts } of chunks(channels)) {
      if (!current()) return
      const copies = parts.map((data) => data.slice())
      flying.push(request({ type: 'write', id, at, parts: copies }, copies.map((data) => data.buffer)))
      if (flying.length >= CHUNKS_IN_FLIGHT) await flying.shift()
    }
  }

  async function load(id, rate) {
    const sample = await store.sample(id)
    return sample && convert(sample, rate)
  }

  return {
    /** Call on every user gesture: browsers allow sound only after one. */
    gesture() {
      open().catch((error) => report(error.message))
      resume()
    },
    resume,

    play: (at) => command('play', at),
    stop: () => command('stop'),
    seek: (at) => command('seek', at),

    /** Replaces the arrangement and loads the samples it is the first to use. */
    planChanged() {
      changed = true
      if (port) sender.update()
    },

    /** Forgets every sample, for a new project. */
    dropSamples() {
      for (const id of sent.keys()) port.postMessage({ type: 'drop', id })
      sent.clear()
    },

    running: () => context?.state === 'running' && !failed,

    sampleRate: () => ensureContext().sampleRate,

    /** Decodes an audio file to the output's sample rate and at most two channels. */
    async decode(file) {
      // For an empty file WebKit never answers, and then decodes nothing after it either.
      if (!file.size) throw Error('it is empty')
      const channels = []
      let rate
      for await (const part of monoFiles(await file.arrayBuffer())) {
        const decoded = fromBuffer(await ensureContext().decodeAudioData(part))
        channels.push(...decoded.channels)
        rate = decoded.rate
      }
      if (!channels[0]?.length) throw Error('it has no audio')
      return convert({ rate, channels }, rate)
    },

    /** Renders the arrangement as fast as it can. `missing` counts samples that could not be found. */
    async bounce(words) {
      const rate = ensureContext().sampleRate
      const engine = new Engine(await WebAssembly.compile(await loadEngine()), rate)
      let missing = 0
      for (const id of planSamples(words)) {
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
      const mix = await renderMix(engine, words, rate)
      return { wav: new Blob(await encodeWav(mix, rate), { type: 'audio/wav' }), peak: mix.peak, missing }
    },
  }
}
