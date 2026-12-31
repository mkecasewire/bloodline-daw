// Sets up the real modules the way web/main.js does and gives the tests `bl` to drive them.
// `?rate=48000` stands for a device with that sample rate. `?play` starts playback without waiting for a click.
const query = new URLSearchParams(location.search)
const NativeContext = AudioContext
const NativeNode = AudioWorkletNode
const contexts = []
const nodes = []
// Sample id to the frames the engine has not confirmed yet, and the messages it has still to answer.
const missing = new Map()
const unanswered = []
globalThis.AudioContext = class extends NativeContext {
  constructor(options) {
    // Read again, because a test may give the next one another rate.
    const rate = new URLSearchParams(location.search).get('rate')
    super(rate ? { ...options, sampleRate: Number(rate) } : options)
    contexts.push(this)
  }
}
globalThis.AudioWorkletNode = class extends NativeNode {
  constructor(...args) {
    super(...args)
    if (args[1] !== 'bloodline-engine') return
    nodes.push(this)
    const { port } = this
    const post = port.postMessage.bind(port)
    port.postMessage = (message, transfer) => {
      const { type, id, frames, parts } = message
      if (type === 'begin') missing.set(id, frames)
      // Of a long recording the engine only holds pieces, so the first one counts as all of it.
      if (type === 'beginPaged') missing.set(id, 1)
      if (['begin', 'write'].includes(type)) unanswered.push([id, parts?.[0].length ?? 0])
      if (['beginPaged', 'writePiece', 'dropPiece'].includes(type)) unanswered.push([id, 0])
      if (type === 'readyPiece') unanswered.push([id, Infinity])
      post(message, transfer)
    }
    port.addEventListener('message', ({ data }) => {
      if (data.type !== 'answer') return
      const [id, frames] = unanswered.shift()
      missing.set(id, Math.max(0, missing.get(id) - frames))
      changed()
    })
    changed()
  }
}

const { createAudio } = await import('./audio.js')
const { openStore } = await import('./store.js')

const reports = []
const states = []
const watchers = new Set()
function changed() {
  for (const watcher of watchers) watcher()
}

const report = (text) => {
  reports.push(text)
  changed()
}
const store = await openStore(report)
let arrangement
const audio = createAudio({
  store,
  // Like the app: only the mixer settings while the clips are the ones the engine already has.
  readPlan: (material) => (material === arrangement[MATERIAL] ? withoutClips(arrangement) : arrangement.slice()),
  report,
  onSound: changed,
  onEngineError: (error) => report(`engine: ${error.message}`),
  onState(state) {
    states.push(state)
    changed()
  },
})
for (const type of ['pointerdown', 'pointerup', 'keydown']) addEventListener(type, audio.gesture, { capture: true })

/** Resolves with the first true answer of `check`, which is asked again after every report or change of state. */
function until(check) {
  return new Promise((resolve) => {
    const watcher = () => {
      const answer = check()
      if (!answer) return
      watchers.delete(watcher)
      resolve(answer)
    }
    watchers.add(watcher)
    watcher()
  })
}

/** Values between -0.5 and 0.5 that never repeat, so any stretch of them shows where it came from. */
function noise(frames, seed = 1) {
  const data = new Float32Array(frames)
  for (let i = 0; i < frames; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    data[i] = seed / 2 ** 32 - 0.5
  }
  return data
}

const sine = (frames, rate, hz = 440, level = 0.5) =>
  Float32Array.from({ length: frames }, (_, i) => level * Math.sin((2 * Math.PI * hz * i) / rate))

/** The frequency, from the first to the last upward zero crossing. */
function pitch(data, rate) {
  const ups = []
  for (let i = 1; i < data.length; i++) {
    if (data[i - 1] < 0 && data[i] >= 0) ups.push(i - data[i] / (data[i] - data[i - 1]))
  }
  return ((ups.length - 1) * rate) / (ups.at(-1) - ups[0])
}

/** How loud a frequency is in `data`, which must hold whole waves of it. */
function level(data, rate, hz) {
  let [re, im] = [0, 0]
  for (let i = 0; i < data.length; i++) {
    const turn = (2 * Math.PI * hz * i) / rate
    re += data[i] * Math.cos(turn)
    im += data[i] * Math.sin(turn)
  }
  return (2 * Math.hypot(re, im)) / data.length
}

const peak = (data) => data.reduce((most, value) => Math.max(most, Math.abs(value)), 0)

const [TRACKS, MATERIAL, WHOLE, CLIPS] = [8, 13, 14, 15]
let material = 0

/** One clip of a plan, in seconds. */
const clip = (sample, start, dur, { offset = 0, track = 0 } = {}) => [track, sample, start, offset, dur, 1, 0, 0, 1]

/** Clips on `tracks` plain tracks. `loop` is `[start, end]` in seconds. */
function plan(clips, { loop, tracks = 1 } = {}) {
  const transport = [2, 120, 4, 0, loop ? 1 : 0, ...(loop ?? [0, 0]), 1]
  const counts = [tracks, 0, 0, 0, 0, ++material, 1, clips.length, 0, 0, 0, 0]
  const rows = Array.from({ length: tracks }, (_, i) => [i + 1, 1, 0, 1, 0, tracks])
  return Float64Array.from([...transport, ...counts, ...rows.flat(), ...clips.flat(), ...Array(tracks).fill(0)])
}

function withoutClips(words) {
  const short = words.slice(0, 20 + words[TRACKS] * 6)
  short[WHOLE] = short[CLIPS] = 0
  return short
}

function setPlan(words) {
  arrangement = words
  audio.planChanged()
}

/**
 * A WAV file. `bits` is 16, 24 or 32, and 32 means floating point. `extensible` is the longer header that says which
 * speakers the channels are for; 0 says nothing.
 */
function wav(channels, rate, bits, { extensible = false, speakers = 0 } = {}) {
  const width = bits / 8
  const extra = extensible ? 24 : 0
  const size = channels[0].length * channels.length * width
  const view = new DataView(new ArrayBuffer(44 + extra + size))
  const text = (at, word) => [...word].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  const code = bits === 32 ? 3 : 1
  text(0, 'RIFF')
  view.setUint32(4, 36 + extra + size, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16 + extra, true)
  view.setUint16(20, extensible ? 0xfffe : code, true)
  view.setUint16(22, channels.length, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * channels.length * width, true)
  view.setUint16(32, channels.length * width, true)
  view.setUint16(34, bits, true)
  if (extensible) {
    view.setUint16(36, 22, true)
    view.setUint16(38, bits, true)
    view.setUint32(40, speakers, true)
    view.setUint16(44, code, true)
    const guid = [0, 0, 0, 0, 0x10, 0, 0x80, 0, 0, 0xaa, 0, 0x38, 0x9b, 0x71]
    guid.forEach((byte, i) => view.setUint8(46 + i, byte))
  }
  text(36 + extra, 'data')
  view.setUint32(40 + extra, size, true)
  let at = 44 + extra
  for (let i = 0; i < channels[0].length; i++) {
    for (const data of channels) {
      const word = Math.round(data[i] * 2 ** (bits - 1))
      if (bits === 16) view.setInt16(at, word, true)
      else if (bits === 32) view.setFloat32(at, data[i], true)
      else {
        view.setUint16(at, word, true)
        view.setInt8(at + 2, word >> 16)
      }
      at += width
    }
  }
  return new Uint8Array(view.buffer)
}

const json = (value) => new TextEncoder().encode(JSON.stringify(value))

let tap
const bl = {
  audio,
  store,
  reports,
  states,
  until,
  noise,
  sine,
  wav,
  pitch,
  level,
  peak,
  clip,
  plan,
  setPlan,
  json,

  context: () => contexts[0],
  /** The newest engine node. */
  node: () => nodes.at(-1),
  /** How many times the engine has been started. */
  engines: () => nodes.length,
  /** Waits until the engine holds all of a sample. */
  loaded: (id) => until(() => missing.get(id) === 0),
  running: () => until(() => audio.running() && nodes.length > 0),

  /** A saved project that lists these samples. */
  project: (name, ids, more) =>
    json({ project: { name, bpm: 120, tracks: [], clips: [] }, samples: ids.map((id) => ({ id })), ...more }),

  /** The saved project, or null, with the ids of the samples it lists but storage does not have. */
  async onDisk() {
    const bytes = await store.project()
    if (!bytes) return null
    const { project, samples } = JSON.parse(new TextDecoder().decode(bytes))
    const lost = []
    for (const { id } of samples) if (!(await store.sample(id))) lost.push(id)
    return { name: project.name, ids: samples.map(({ id }) => id), lost }
  },

  /** Starts recording the newest engine node. Everything up to the next `heard` counts. */
  async listen() {
    const context = bl.context()
    if (!tap) await context.audioWorklet.addModule('./tap.js')
    tap = new NativeNode(context, 'tap', { outputChannelCount: [2] })
    nodes.at(-1).connect(tap).connect(context.destination)
    await bl.heard()
  },

  /** What was played since the last call: `{ left, right, stall }`, the longest hold-up in milliseconds. */
  async heard() {
    const { blocks, stall } = await new Promise((resolve) => {
      tap.port.onmessage = ({ data }) => resolve(data)
      tap.port.postMessage(0)
    })
    const join = (channel) => {
      const size = blocks[0]?.[0].length ?? 0
      const all = new Float32Array(blocks.length * size)
      blocks.forEach((block, i) => all.set(block[channel], i * size))
      return all
    }
    return { left: join(0), right: join(1), stall }
  },

  /** Where in `source` the audio at `heard[at]` comes from, or -1. */
  locate(source, heard, at) {
    const wanted = heard.subarray(at, at + 64)
    if (wanted.length < 64) return -1
    return source.findIndex((_, i) => wanted.every((value, k) => value === source[i + k]))
  },

  /** How many frames from `heard[at]` on are exactly `source` from `from` on. */
  same(source, from, heard, at) {
    let n = 0
    while (at + n < heard.length && from + n < source.length && heard[at + n] === source[from + n]) n++
    return n
  },
}
globalThis.bl = bl

if (query.has('play')) {
  const rate = audio.sampleRate()
  store.putSample(1, { rate, channels: [noise(rate)] })
  setPlan(plan([clip(1, 0, 1)]))
  audio.play(0)
  audio.resume()
  // Half a second is far longer than an allowed context needs to start.
  setTimeout(() => {
    const { state, currentTime } = contexts[0]
    console.info(`idle ${state}, sound ${audio.running() ? 'on' : 'off'}, at ${currentTime} and ${states.at(-1)?.position ?? 0} seconds`)
  }, 500)
}
console.info('ready')
