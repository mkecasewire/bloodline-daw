// Recording without a browser: its parts, then the page and the audio thread together on a fake AudioContext.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { beforeEach, test } from 'node:test'
import { SONG, createRecorder, explain, findDelay, findTakes, recordSynth, startTake, Take, testSound } from './recorder.js'
import { createSoundWait, stackTakes } from './wait-sound.js'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { chunks } from './wasm.js'
import { madeUpDriver } from '../tools/driver_stand_in.mjs'
import { createCellTake } from './cell-take.js'

const RATE = 48000
const BLOCK = 128

/** A different value for every frame, and never exactly silent. */
const value = (frame) => ((frame * 7919) % 20011) / 40000 + 0.1
const signal = (from, frames) => Float32Array.from({ length: frames }, (_, i) => value(from + i))

function assertSame(got, want, message) {
  assert.equal(got.length, want.length, message)
  const at = got.findIndex((x, i) => x !== want[i])
  assert.ok(at < 0, `${message ?? 'the sound'} differs at frame ${at}: ${got[at]}, not ${want[at]}`)
}

/** Numbers without a pattern, the same in every run. */
function random(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2 ** 32
  }
}

// --- Take

/** Adds `signal` in chunks on time; `clock` can move them. Returns everything reported lost. */
function feed(take, from, frames, { chunk = 1024, clock = (at) => (at / RATE) * 1000, sound = signal } = {}) {
  const lost = []
  for (let at = from; at < from + frames; at += chunk) {
    const count = Math.min(chunk, from + frames - at)
    lost.push(...take.add(at, [sound(at, count)], clock(at + count)))
  }
  return lost
}

test('chunks of any size become one array, across blocks', async () => {
  const take = new Take(5000, 2, RATE)
  const frames = 1_300_000
  const lost = []
  for (let at = 5000, chunk = 1; at < 5000 + frames; at += chunk, chunk = 4001) {
    const count = Math.min(chunk, 5000 + frames - at)
    const left = signal(at, count)
    lost.push(...take.add(at, [left, left.map((x) => -x)], ((at + count) / RATE) * 1000))
  }
  assert.deepEqual([lost, take.end(5000 + frames)], [[], []])
  const [left, right] = await take.join()
  assertSame(left, signal(5000, frames))
  assertSame(right, left.map((x) => -x))
})

test('a recording ends exactly where asked', async () => {
  const take = new Take(100, 1, RATE)
  feed(take, 100, 4096)
  assert.deepEqual(take.end(1100), [])
  const [data] = await take.join()
  assertSame(data, signal(100, 1000))
})

test('missing frames are reported and stay silent, so what follows is in time', async () => {
  const take = new Take(0, 1, RATE)
  feed(take, 0, 2048)
  assert.deepEqual(feed(take, 700_000, 1024), [{ at: 2048, frames: 697_952 }])
  assert.deepEqual(take.end(701_524), [{ at: 701_024, frames: 500 }])
  const [data] = await take.join()
  assert.equal(data.length, 701_524)
  assertSame(data.subarray(0, 2048), signal(0, 2048))
  assert.ok(data.subarray(2048, 700_000).every((x) => x === 0))
  assertSame(data.subarray(700_000, 701_024), signal(700_000, 1024))
  assert.ok(data.subarray(701_024).every((x) => x === 0))
})

test('sound cut to exact silence is a dropout; a pause that fades out is not', () => {
  const hole = (at, frames) => signal(at, frames).map((x, i) => (at + i >= 3000 && at + i < 5000 ? 0 : x))
  assert.deepEqual(feed(new Take(0, 1, RATE), 0, 10_240, { sound: hole }), [{ at: 3000, frames: 2000, silent: true }])

  const gate = (at, frames) => hole(at, frames).map((x, i) => x * Math.min(1, Math.max(0, (3000 - at - i) / 480)))
  assert.deepEqual(feed(new Take(0, 1, RATE), 0, 10_240, { sound: gate }), [])
})

test('sound that stops and does not come back is reported once, after a second', () => {
  const dead = (at, frames) => signal(at, frames).map((x, i) => (at + i >= 3000 ? 0 : x))
  const take = new Take(0, 1, RATE)
  assert.deepEqual(feed(take, 0, 48_000, { sound: dead }), [])
  assert.deepEqual(feed(take, 48_000, RATE * 5, { sound: dead }), [{ at: 3000, frames: Infinity, silent: true }])
  assert.deepEqual(feed(take, 48_000 + RATE * 5, RATE), [])
})

test('audio time falling behind the clock is a loss; a slow page is not', () => {
  // Chunks finish in bursts of four and with some jitter, as with a large hardware buffer.
  const noise = random(1)
  const onTime = (at) => (Math.ceil(at / 4096) * 4096 * 1000) / RATE + noise() * 8
  assert.deepEqual(feed(new Take(0, 1, RATE), 0, RATE * 20, { clock: onTime }), [])

  const slow = (at) => onTime(at) + (at > RATE * 5 ? 250 : 0)
  const lost = feed(new Take(0, 1, RATE), 0, RATE * 20, { clock: slow })
  assert.equal(lost.length, 1)
  assert.ok(Math.abs(lost[0].frames - RATE / 4) < RATE / 100, `${lost[0].frames} frames`)
  assert.ok(Math.abs(lost[0].at - RATE * 5) < RATE * 1.1, `at ${lost[0].at}`)
})

test('running out of memory at the end loses nothing', async () => {
  const take = new Take(0, 1, RATE)
  feed(take, 0, 600_000)
  const { Float32Array: Real } = globalThis
  globalThis.Float32Array = class {
    constructor() {
      throw RangeError('Array buffer allocation failed')
    }
  }
  try {
    await assert.rejects(take.join(), /not enough memory.*not lost/)
  } finally {
    globalThis.Float32Array = Real
  }
  assertSame((await take.join())[0], signal(0, 600_000))
})

// --- The latency test

const TEST_FRAMES = Math.round(2.5 * RATE)

/** What the input hears: noise of a level, plus the test sound at each `[delay, gain]`. */
function heard(paths, noise, seed, rate = RATE) {
  const next = random(seed)
  const data = Float32Array.from({ length: Math.round(2.5 * rate) }, () => (next() + next() + next() - 1.5) * 2 * noise)
  const sound = testSound(rate)
  for (const [delay, gain] of paths) {
    for (let i = 0; i < sound.length && i + delay < data.length; i++) data[i + delay] += sound[i] * gain
  }
  return data
}

test('the test sound is quiet', () => {
  const peak = testSound(RATE).reduce((max, x) => Math.max(max, Math.abs(x)), 0)
  assert.ok(peak > 0.03 && peak <= 0.05, `peak ${peak}`)
})

test('finds the delay to the frame through a clean cable, also upside down and at other rates', () => {
  for (const rate of [44100, 48000, 96000]) {
    for (const [delay, gain] of [[0, 1], [1234, 0.5], [Math.round(0.599 * rate), -1]]) {
      assert.equal(findDelay([heard([[delay, gain]], 0, 1, rate)], rate), delay, `${delay} frames at ${rate} Hz`)
    }
  }
})

test('finds the delay in noise louder than the sound, and past echoes', () => {
  for (let seed = 1; seed <= 5; seed++) {
    const delay = 1000 + seed * 4321
    const echoes = [[delay, 0.5], [delay + 300, 0.3], [delay + 1711, -0.25], [delay + 5003, 0.2]]
    const got = findDelay([heard(echoes, 0.06, seed)], RATE)
    assert.ok(Math.abs(got - delay) <= 2, `${got}, not ${delay}`)
  }
})

test('uses the channel that has the sound', () => {
  assert.equal(findDelay([heard([], 0.01, 1), heard([[2000, 1]], 0.01, 2)], RATE), 2000)
})

test('gives no delay when the sound is missing, incomplete or too late', () => {
  for (let seed = 1; seed <= 5; seed++) assert.equal(findDelay([heard([], 0.1, seed)], RATE), null, `noise ${seed}`)
  assert.equal(findDelay([new Float32Array(TEST_FRAMES)], RATE), null, 'silence')
  const hum = Float32Array.from({ length: TEST_FRAMES }, (_, i) => Math.sin(i / 50))
  assert.equal(findDelay([hum], RATE), null, 'hum')
  const cut = heard([[2000, 1]], 0.001, 3).fill(0.0001, RATE)
  assert.equal(findDelay([cut], RATE), null, 'only the first sweep')
  const skipped = heard([[2000, 1]], 0.001, 3).copyWithin(RATE * 1.4, RATE * 1.4 + 500)
  assert.equal(findDelay([skipped], RATE), null, 'sound lost between the sweeps')
  for (const delay of [0.62, 0.8, 0.95, 1.1]) {
    assert.equal(findDelay([heard([[delay * RATE, 1]], 0.001, 4)], RATE), null, `${delay} s late`)
  }
})

// --- Error texts

test('errors are explained in plain words', () => {
  const text = (name, message = '') => explain(new DOMException(message, name))
  assert.match(text('NotAllowedError', 'Permission denied'), /may not use the microphone.*browser's settings/)
  assert.match(text('NotAllowedError', 'Permission denied by system'), /Your system.*privacy settings/)
  assert.match(text('NotFoundError'), /No microphone or line input was found/)
  assert.match(text('OverconstrainedError'), /no longer there/)
  assert.match(text('NotReadableError'), /Another program may be using it/)
  assert.match(text('SomethingNew', 'odd'), /could not be opened: odd/)
})

// --- The recorder on a fake AudioContext, with the real audio-thread processor

let Processor
globalThis.sampleRate = RATE
globalThis.AudioWorkletProcessor = class {
  port = globalThis.nextPort
}
globalThis.registerProcessor = (_, type) => (Processor = type)
await import('./recorder-worklet.js')
// Finish registering both processors before a filtered test can open a recorder.
const RecorderProcessor = Processor
await import('./worklet.js')
const Player = Processor
Processor = RecorderProcessor
const wasm = await readFile(new URL('../dist/engine.wasm', import.meta.url))

class FakeNode {
  // Each node this one feeds, with the output it is connected to.
  targets = new Map()
  constructor() {
    nodes.push(this)
  }
  connect(target, output = 0) {
    this.targets.set(target, output)
    return target
  }
  disconnect() {
    this.targets.clear()
  }
}
globalThis.GainNode = class extends FakeNode {
  constructor(_, { gain }) {
    super()
    this.gain = { value: gain, setTargetAtTime: (value) => (this.gain.value = value) }
  }
}
globalThis.AudioBuffer = class {
  copyToChannel(data) {
    this.data = data
  }
}
globalThis.AudioBufferSourceNode = class extends FakeNode {
  constructor(_, { buffer }) {
    super()
    this.buffer = buffer
  }
  start(at) {
    this.from = Math.round(at * RATE)
  }
}
globalThis.AudioWorkletNode = class extends FakeNode {
  constructor(context, _, options) {
    super()
    // Messages arrive at once, or after `thaw` if the page is frozen. None get through once the audio thread is dead.
    this.port = { postMessage: (data) => context.alive && processor.port.onmessage({ data }) }
    const post = (message) => {
      const data = structuredClone(message)
      if (context.alive) context.frozen ? context.frozen.push([this.port, data]) : this.port.onmessage({ data })
    }
    globalThis.nextPort = { postMessage: post }
    const processor = new Processor(options)
    context.processor = processor
  }
}

let nodes
let context
let page
let track
let settings
let refuse
let problems
let levels
let recorder

beforeEach(() => {
  page = Object.assign(new EventTarget(), { hidden: false })
  globalThis.document = page
  nodes = []
  settings = { channelCount: 1 }
  refuse = null
  track = { label: 'Input 1', stopped: false, getSettings: () => settings, stop: () => (track.stopped = true) }
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        enumerateDevices: async () => [
          { kind: 'videoinput', deviceId: 'v', label: 'Camera' },
          { kind: 'audioinput', deviceId: 'a', label: 'Microphone' },
          { kind: 'audioinput', deviceId: '', label: '' },
        ],
        async getUserMedia({ audio }) {
          if (refuse) throw refuse
          track.asked = audio
          return { getTracks: () => [track], getAudioTracks: () => [track] }
        },
      },
    },
  })
  context = Object.assign(new EventTarget(), {
    sampleRate: RATE,
    state: 'running',
    frame: 0,
    alive: true,
    // The messages that wait for the page while it is frozen.
    frozen: null,
    destination: {},
    audioWorklet: { addModule: async () => {} },
    createMediaStreamSource: () => new FakeNode(),
  })
  Object.defineProperty(context, 'currentTime', { get: () => context.frame / context.sampleRate })
  problems = []
  levels = []
  recorder = createRecorder({
    context,
    onLevel: (peaks) => levels.push([...peaks]),
    onProblem: (text, ended) => problems.push([text, ended]),
  })
})

/**
 * Runs the audio thread over the next frames. `input(at, frames)` gives the channels, none for a dead source, and as `song` of
 * them those of the song.
 */
function render(frames, input = (at, count) => [signal(at, count)]) {
  for (const end = context.frame + frames; context.frame < end; context.frame += BLOCK) {
    globalThis.currentFrame = context.frame
    const channels = input(context.frame, BLOCK)
    context.processor.process([channels, channels.song ?? []], [[new Float32Array(BLOCK)]])
  }
}

/** Lets the page go on after a freeze: what the audio thread sent meanwhile arrives now, or only the first messages. */
function thaw(count = Infinity) {
  const waiting = context.frozen.splice(0, count)
  if (count === Infinity) context.frozen = null
  for (const [port, data] of waiting) port.onmessage({ data })
}

/** How loud the input is in the speakers. */
function monitored() {
  const monitor = nodes.findLast((node) => node instanceof GainNode)
  assert.ok(monitor.targets.has(context.destination))
  return monitor.gain.value
}

function setState(state) {
  context.state = state
  context.dispatchEvent(new Event('statechange'))
}

test('starts on the exact frame and stops on the earliest one asked for', async () => {
  await recorder.open()
  render(BLOCK * 5)
  recorder.start(1001 / RATE)
  const result = recorder.stop(6007 / RATE)
  recorder.stop(10)
  assert.equal(recorder.recording(), true)
  render(BLOCK * 60)
  assert.equal(recorder.recording(), false)
  const { rate, channels, startTime } = await result
  assert.deepEqual([rate, channels.length, startTime], [RATE, 1, 1001 / RATE])
  assertSame(channels[0], signal(1001, 5006))
  assert.deepEqual(problems, [])
})

test('a start time that has passed begins at once and says so', async () => {
  await recorder.open()
  render(BLOCK * 10)
  recorder.start(3 / RATE)
  render(BLOCK * 10)
  const { channels, startTime } = await recorder.stop()
  assert.equal(startTime, (BLOCK * 10) / RATE)
  assertSame(channels[0], signal(BLOCK * 10, BLOCK * 10))
})

test('an input that is still silent at the start leaves the start in place', async () => {
  await recorder.open()
  recorder.start(100 / RATE)
  render(BLOCK * 2, () => [])
  render(BLOCK * 2)
  const { channels, startTime } = await recorder.stop()
  assert.equal(startTime, 100 / RATE)
  assertSame(channels[0].subarray(156), signal(BLOCK * 2, BLOCK * 2))
  assert.ok(channels[0].subarray(0, 156).every((x) => x === 0))
})

test('the moment until a new input delivers is no lost sound, but a longer one is, and so is any later', async () => {
  for (const [first, blocks, told] of [[0, 8, 0], [0, 60, 1], [10, 8, 1]]) {
    problems.length = 0
    await recorder.open()
    render(BLOCK * first)
    recorder.start()
    render(BLOCK * blocks, () => [])
    render(BLOCK * 10)
    const { channels, gaps } = await recorder.stop()
    assert.equal(channels[0].length, BLOCK * (blocks + 10))
    assert.deepEqual([problems.length, gaps.length], [told, told])
  }
})

test('a second stop can end it sooner, and both give the same recording', async () => {
  await recorder.open()
  recorder.start(0)
  render(BLOCK * 10)
  const planned = recorder.stop(10)
  render(BLOCK * 10)
  const now = recorder.stop()
  assert.equal(await planned, await now)
  assert.equal((await now).channels[0].length, BLOCK * 20)
})

test('stopping during the count-in gives an empty recording, and the next one works', async () => {
  await recorder.open()
  recorder.start(1)
  render(BLOCK * 4)
  assert.deepEqual((await recorder.stop()).channels, [new Float32Array(0)])
  recorder.start()
  render(BLOCK)
  assert.equal((await recorder.stop()).channels[0].length, BLOCK)
  assert.deepEqual(problems, [])
})

test('a start and a stop that have both passed give an empty recording, not silence', async () => {
  await recorder.open()
  render(RATE)
  recorder.start(0)
  assert.equal((await recorder.stop()).channels[0].length, 0)
  recorder.start(0.25)
  assert.equal((await recorder.stop(0.5)).channels[0].length, 0)
  assert.deepEqual(problems, [])
})

/** Eight inputs with different sound: input `i` is ahead of the first by 1000 `i` frames. */
const band = (at, count) => Array.from({ length: 8 }, (_, i) => signal(at + 1000 * i, count))

test('eight inputs are recorded at the same frames, or only those that are wanted', async () => {
  settings = { channelCount: 8 }
  assert.deepEqual(await recorder.open(), { label: 'Input 1', channels: 8 })
  recorder.start(1001 / RATE)
  render(BLOCK * 60, band)
  const all = await recorder.stop(7000 / RATE)
  assert.equal(all.channels.length, 8)
  all.channels.forEach((data, i) => assertSame(data, signal(1001 + 1000 * i, 5999), `input ${i + 1}`))
  assert.deepEqual([...levels.at(-1)].length, 8)
  const pieces = []
  recorder.start(8000 / RATE, (frame, channels) => pieces.push([frame, channels]), [6, 1])
  render(RATE, band)
  const some = await recorder.stop()
  assertSame(some.channels[0], signal(8000 + 6000, some.channels[0].length))
  assertSame(some.channels[1], signal(8000 + 1000, some.channels[1].length))
  assert.equal(some.channels.length, 2)
  assertSame(pieces[0][1][1], signal(pieces[0][0] + 1000, pieces[0][1][1].length))
  assert.throws(() => recorder.start(0, null, [0, 8]), /There is no input 9 of this device, only 8/)
  assert.deepEqual(problems, [])
})

test('a device that disappears keeps what all eight inputs had', async () => {
  settings = { channelCount: 8 }
  await recorder.open()
  recorder.start(0)
  render(BLOCK * 100, band)
  track.onended()
  const { channels } = await recorder.stop()
  channels.forEach((data, i) => assertSame(data, signal(1000 * i, BLOCK * 100), `input ${i + 1}`))
  assert.match(problems[0][0], /unplugged.*What was recorded until then is kept/)
  assert.equal(problems[0][1], true)
})

test('the input is heard in the speakers only when asked', async () => {
  await recorder.open()
  assert.equal(monitored(), 0)
  recorder.monitor(true)
  assert.equal(monitored(), 1)
  await recorder.open()
  assert.equal(monitored(), 1)
  recorder.monitor(false)
  assert.equal(monitored(), 0)
})

test('the input goes where it is listened to, and is recorded bit for bit all the same', async () => {
  const heard = []
  recorder = createRecorder({ context, onLevel() {}, onProblem() {}, listen: (node) => heard.push(node) })
  await recorder.open()
  recorder.monitor(true)
  assert.equal(heard.length, 1)
  assert.deepEqual([heard[0].gain.value, heard[0].targets.size], [1, 0])
  const sung = Float32Array.from({ length: BLOCK * 40 }, (_, i) => Math.sin(i * 12.9898) / 3)
  recorder.start(0)
  render(sung.length, (at, count) => [sung.subarray(at, at + count)])
  assert.deepEqual((await recorder.stop()).channels[0], sung)
})

test('closing the input takes everything apart', async () => {
  await recorder.open()
  recorder.close()
  assert.deepEqual(nodes.map((node) => node.targets.size), [0, 0, 0])
  assert.equal(context.processor.process([[]], [[new Float32Array(BLOCK)]]), false)
})

test('adds up the delay the browser reports', async () => {
  Object.assign(context, { baseLatency: 0.25, outputLatency: 0.5 })
  settings = { channelCount: 1, latency: 0.125 }
  assert.deepEqual(recorder.latency(), { total: 0.75, output: 0.75, input: null })
  await recorder.open()
  assert.deepEqual(recorder.latency(), { total: 0.875, output: 0.75, input: 0.125 })
})

/** Runs a latency test; `loop(at, count, played)` is what comes back from the speakers. */
async function measure(loop) {
  const result = recorder.measureLatency()
  // The input would come back through the speakers as well.
  assert.equal(monitored(), 0)
  assert.throws(() => recorder.start(), /Wait until the delay is measured/)
  const played = nodes.findLast((node) => node instanceof AudioBufferSourceNode)
  assert.ok(played.targets.has(context.destination))
  render(RATE * 3, (at, count) => [loop(at, count, played)])
  return result
}

test('measures the delay, with monitoring off meanwhile', async () => {
  await recorder.open()
  recorder.monitor(true)
  const delay = await measure((at, count, { from, buffer }) =>
    Float32Array.from({ length: count }, (_, i) => buffer.data[at + i - from - 3000] ?? 0),
  )
  assert.equal(delay, 3000 / RATE)
  assert.equal(monitored(), 1)
  await assert.rejects(measure((_, count) => new Float32Array(count)), /not heard clearly/)
  assert.equal(monitored(), 1)
  assert.deepEqual(problems, [])
})

test('records in stereo, and reports levels only while the input is open', async () => {
  settings = { channelCount: 2 }
  assert.deepEqual(await recorder.open('a'), { label: 'Input 1', channels: 2 })
  assert.deepEqual(track.asked.deviceId, { exact: 'a' })
  for (const name of ['echoCancellation', 'noiseSuppression', 'autoGainControl']) assert.equal(track.asked[name], false)
  recorder.start(0)
  render(RATE, (at, count) => [new Float32Array(count).fill(0.5), new Float32Array(count).fill(-0.25)])
  const { channels } = await recorder.stop()
  assert.deepEqual([channels[0][9], channels[1][9]], [0.5, -0.25])
  assert.ok(levels.length >= 28 && levels.length <= 31, `${levels.length} levels in a second`)
  assert.deepEqual(levels.at(-1), [0.5, 0.25])
  recorder.close()
  assert.deepEqual(levels.at(-1), [])
  assert.ok(track.stopped)
})

test('gaps stay silent and in place, and are reported without flooding the user', async () => {
  await recorder.open()
  recorder.start(0)
  // Three gaps: a short one at the start, a long one, and one that is no longer than that.
  for (const gap of [6, 375, 375]) {
    render(BLOCK * 10)
    render(BLOCK * gap, () => [])
  }
  const { channels, gaps } = await recorder.stop()
  assert.equal(channels[0].length, BLOCK * 786)
  assert.deepEqual(gaps, [[10, 6], [26, 375], [411, 375]].map(([at, frames]) => ({ at: BLOCK * at, frames: BLOCK * frames })))
  assertSame(channels[0].subarray(BLOCK * 401, BLOCK * 411), signal(BLOCK * 401, BLOCK * 10))
  const place = 'at the start of the recording. What follows is in time.'
  assert.deepEqual(problems, [
    [`The computer was too busy and lost about 16 milliseconds of sound ${place}`, false],
    [`The computer was too busy and lost about 1.0 seconds of sound ${place}`, false],
    ['This recording has 3 gaps, about 2.0 seconds in all (at the start and after 1.1 seconds); try Freeze on tracks with heavy effects before you record again.', false],
  ])
})

test('one sentence is left after a recording with five gaps', async () => {
  const shown = new Set()
  recorder = createRecorder({ context, onLevel() {}, onProblem: (text) => shown.add(text), onSolved: (text) => shown.delete(text) })
  await recorder.open()
  recorder.start(0)
  for (const gap of [6, 40, 75, 75, 120]) {
    render(BLOCK * 100)
    render(BLOCK * gap, () => [])
  }
  render(BLOCK * 10)
  assert.ok(shown.size > 1)
  await recorder.stop()
  assert.deepEqual([...shown], ['This recording has 5 gaps, about 0.8 seconds in all; try Freeze on tracks with heavy effects before you record again.'])
})

test('a silence that may be intended is reported as such', async () => {
  await recorder.open()
  recorder.start(0)
  render(BLOCK * 400)
  render(BLOCK * 75, () => [new Float32Array(BLOCK)])
  render(BLOCK * 400)
  await recorder.stop()
  assert.equal(problems.length, 1)
  assert.match(problems[0][0], /completely silent for about 0.2 seconds, 1.1 seconds into .* If that was not you/)
})

for (const [name, event, text] of [
  ['unplugging the input', () => track.onended(), /unplugged, or permission/],
  ['pausing the sound', () => setState('suspended'), /paused the sound/],
]) {
  test(`${name} keeps what was recorded and says so`, async () => {
    await recorder.open()
    recorder.start(0)
    render(BLOCK * 9)
    event()
    assert.equal(problems.length, 1)
    assert.match(problems[0][0], text)
    assert.match(problems[0][0], /recorded until then is kept/)
    assert.equal(problems[0][1], true)
    const { channels } = await recorder.stop()
    assertSame(channels[0], signal(0, BLOCK * 9))
  })
}

test('closing the input while recording keeps the recording', async () => {
  await recorder.open()
  recorder.start(0)
  render(BLOCK * 9)
  recorder.close()
  assertSame((await recorder.stop()).channels[0], signal(0, BLOCK * 9))
  await assert.rejects(recorder.stop(), /Nothing is being recorded/)
})

test('an audio thread that no longer answers costs only its last chunk', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  await recorder.open()
  recorder.start(0)
  render(BLOCK * 20)
  context.alive = false
  const result = recorder.stop()
  for (let i = 0; i < 4; i++) t.mock.timers.tick(250)
  assertSame((await result).channels[0], signal(0, 2048))
  assert.deepEqual(problems, [['The last 11 milliseconds of the recording did not arrive.', false]])
})

for (const [freezes, between] of [[1, 0], [2, 0], [9, 1]]) {
  test(`a page that freezes ${freezes} times around a stop, ${between} messages apart, loses nothing`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    await recorder.open()
    recorder.start(0)
    render(BLOCK * 20)
    const result = recorder.stop((BLOCK * 200) / RATE)
    context.frozen = []
    render(BLOCK * 1000)
    // When the page wakes, the timer may run before the messages that are waiting.
    for (let i = 0; i < freezes; i++) {
      t.mock.timers.tick(3000)
      thaw(between)
    }
    thaw()
    assertSame((await result).channels[0], signal(0, BLOCK * 200))
    assert.deepEqual(problems, [])
  })
}

/** Makes the clocks follow the audio, `slow()` ms behind, and the computer's clock be set forward by `set()` ms. */
function followClock(t, { set = () => 0, slow = () => 0 }) {
  const now = () => (context.frame / RATE) * 1000 + slow()
  t.mock.method(performance, 'now', now)
  t.mock.method(Date, 'now', () => 1e12 + now() + set())
}

test('after a stall Firefox on Linux gets its input opened again, but never during a recording', async (t) => {
  const inputs = () => nodes.filter((node) => node.source).length
  context.createMediaStreamSource = () => Object.assign(new FakeNode(), { source: true })
  let late = 0
  t.mock.timers.enable({ apis: ['setTimeout'] })
  // Opened at once, Firefox gives the old input with its lag.
  const wait = async (ms) => {
    t.mock.timers.tick(ms)
    await new Promise(setImmediate)
  }
  followClock(t, { slow: () => late })
  for (const [agent, opened] of [['(X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0', 2], ['(Windows NT 10.0; rv:162.0) Gecko/20100101 Firefox/162.0', 1]]) {
    Object.assign(navigator, { userAgent: agent })
    nodes.length = 0
    const first = (track = { ...track, stopped: false, stop: () => (first.stopped = true) })
    await recorder.open('a')
    render(RATE)
    recorder.start()
    render(RATE)
    late += 60
    render(RATE)
    assert.equal(inputs(), 1)
    assert.match(problems[0][0], opened > 1 ? /What follows can be up to 0.2 seconds late/ : /What follows is in time/)
    track = { ...track, stop() {} }
    assertSame((await recorder.stop()).channels[0], signal(context.frame - RATE * 2, RATE * 2))
    render(RATE)
    await wait(400)
    assert.deepEqual([inputs(), first.stopped], [1, opened > 1])
    await wait(100)
    assert.equal(inputs(), opened)
    if (opened > 1) assert.deepEqual(track.asked.deviceId, { exact: 'a' })
    // The next recording goes through the new one, and an old track that ends says nothing.
    recorder.start()
    render(RATE)
    assertSame((await recorder.stop()).channels[0], signal(context.frame - RATE, RATE))
    render(RATE * 3)
    await wait(500)
    assert.equal(inputs(), opened)
    assert.ok(recorder.opened())
    recorder.close()
    problems.length = 0
  }
  // An input that does not come back is gone.
  Object.assign(navigator, { userAgent: 'X11; Linux x86_64 Firefox/162.0' })
  await recorder.open()
  render(RATE * 2)
  refuse = new DOMException('', 'NotReadableError')
  late += 60
  render(RATE)
  await wait(500)
  assert.equal(recorder.opened(), false)
  assert.match(problems[0][0], /Another program may be using it/)
})

test('a stall that comes from opening the input does not open it again and again', async (t) => {
  let opened = 0
  context.createMediaStreamSource = () => (opened++, new FakeNode())
  let late = 0
  t.mock.timers.enable({ apis: ['setTimeout'] })
  followClock(t, { slow: () => late })
  Object.assign(navigator, { userAgent: 'X11; Linux x86_64 Firefox/162.0' })
  // Each opening holds the sound up for two seconds, as measured with Firefox 162 and PulseAudio, a little after the input is there.
  let heard = 0
  const go = async () => {
    for (let i = 0; i < 20; i++) {
      render(RATE / 4)
      if (opened > heard) [heard, late] = [opened, late + 1900]
      render(RATE / 4)
      t.mock.timers.tick(500)
      await new Promise(setImmediate)
    }
  }
  await recorder.open()
  await go()
  assert.equal(opened, 1)
  late += 60
  await go()
  assert.equal(opened, 2)
})

test('a stall while an input is opened again does not open it a second time beside the first', async (t) => {
  const sources = []
  context.createMediaStreamSource = () => (sources.push(new FakeNode()), sources.at(-1))
  let late = 0
  t.mock.timers.enable({ apis: ['setTimeout'] })
  followClock(t, { slow: () => late })
  Object.assign(navigator, { userAgent: 'X11; Linux x86_64 Firefox/162.0' })
  await recorder.open()
  const { mediaDevices } = navigator
  const ask = mediaDevices.getUserMedia
  const waiting = []
  mediaDevices.getUserMedia = async (wanted) => {
    await new Promise((resolve) => waiting.push(resolve))
    return ask(wanted)
  }
  const wait = async () => {
    t.mock.timers.tick(500)
    await new Promise(setImmediate)
  }
  render(RATE)
  late += 60
  render(RATE)
  await wait()
  // The device takes its time, and the computer is busy again.
  late += 60
  render(RATE)
  await wait()
  for (const go of waiting) go()
  await new Promise(setImmediate)
  render(RATE)
  await wait()
  assert.equal(waiting.length, 1)
  assert.deepEqual(sources.map((source) => source.targets.size), [0, 2])
})

test('setting the clock or a frozen page is not lost sound; falling behind is', async (t) => {
  const after = (ms) => () => (context.frame > RATE * 2 ? ms : 0)
  followClock(t, { set: after(100) })
  await recorder.open()
  recorder.start(0)
  render(RATE * 4)
  context.frozen = []
  render(RATE * 3)
  thaw()
  render(RATE)
  await recorder.stop()
  assert.deepEqual(problems, [])

  t.mock.restoreAll()
  context.frame = 0
  followClock(t, { slow: after(250) })
  recorder.start(0)
  render(RATE * 5)
  await recorder.stop()
  assert.equal(problems.length, 1)
  assert.match(problems[0][0], /too busy and lost about 0.3 seconds/)
})

test('a microphone that is unplugged keeps the recording and says so; one that is muted takes it back', async () => {
  const lost = []
  const solved = []
  recorder = createRecorder({
    context, onLevel() {}, onProblem: (text, ended) => problems.push([text, ended]), onSolved: (text) => solved.push(text), onLost: (cut) => lost.push([recorder.opened(), cut]),
  })
  await recorder.open()
  recorder.start(0)
  render(BLOCK * 20)
  track.onmute()
  track.onunmute()
  assert.deepEqual(solved, [problems[0][0]])
  track.onended()
  assert.deepEqual(lost, [[false, true]])
  assert.match(problems[1][0], /unplugged.*kept/)
  assert.equal(problems[1][1], true)
  render(BLOCK)
  const { channels } = await recorder.stop()
  assertSame(channels[0].subarray(0, BLOCK * 20), signal(0, BLOCK * 20), 'the recording')
  await recorder.open()
  assert.ok(recorder.opened())
  // Without a recording, its message may go once the input is back.
  track.onended()
  assert.deepEqual(lost[1], [false, false])
})

test('an input that hands over nothing any more is reported while you still play, and taken back when it returns', async () => {
  const solved = []
  recorder = createRecorder({ context, onLevel() {}, onProblem: (text, ended) => problems.push([text, ended]), onSolved: (text) => solved.push(text) })
  await recorder.open()
  recorder.start(0)
  render(RATE)
  render(RATE * 5, () => [])
  assert.equal(problems.length, 1)
  assert.match(problems[0][0], /completely silent 1.0 seconds into the recording. Check that it is still connected/)
  assert.equal(problems[0][1], false)
  render(RATE)
  assert.deepEqual(solved, [problems[0][0]])
  assert.match(problems[1][0], /lost about 5.0 seconds/)
  const { channels, gaps } = await recorder.stop()
  assert.equal(channels[0].length, context.frame)
  assert.deepEqual(gaps, [{ at: 48000, frames: 240_000 }])
})

test('an output that has gone keeps what had arrived', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  await recorder.open()
  recorder.start(0)
  render(BLOCK * 400)
  context.alive = false
  recorder.interrupt('Recording stopped because the audio device stopped.')
  assert.equal(problems.at(-1)[1], true)
  const stopped = recorder.stop()
  for (let i = 0; i < 8; i++) t.mock.timers.tick(300)
  const { channels } = await stopped
  assert.ok(channels[0].length > BLOCK * 350, `${channels[0].length} frames`)
  assertSame(channels[0], signal(0, channels[0].length), 'the recording')
})

test('audio time that stands still for seconds does not end the recording early', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  await recorder.open()
  recorder.start(0)
  const result = recorder.stop((BLOCK * 20) / RATE)
  t.mock.timers.tick(5000)
  render(BLOCK * 20)
  assertSame((await result).channels[0], signal(0, BLOCK * 20))
})

test('the screen stays on while something is recorded', async () => {
  const locks = []
  navigator.wakeLock = { request: async () => { const lock = { on: true, release: async () => (lock.on = false) }; locks.push(lock); return lock } }
  await recorder.open()
  recorder.start(0)
  await new Promise(setImmediate)
  assert.deepEqual(locks.map(({ on }) => on), [true])
  // The browser lets go of it with the page, and it is asked for again.
  page.dispatchEvent(new Event('visibilitychange'))
  await new Promise(setImmediate)
  assert.deepEqual(locks.map(({ on }) => on), [false, true])
  render(BLOCK)
  await recorder.stop()
  await new Promise(setImmediate)
  assert.ok(locks.every(({ on }) => !on))
})

test('a hidden page keeps recording and warns', async () => {
  await recorder.open()
  recorder.start(0)
  page.hidden = true
  page.dispatchEvent(new Event('visibilitychange'))
  assert.deepEqual([problems.length, problems[0][1], recorder.recording()], [1, false, true])
  render(BLOCK)
  await recorder.stop()
})

test('a muted input is reported, also when it was muted before the recording', async () => {
  await recorder.open()
  track.muted = true
  track.onmute()
  assert.deepEqual(problems, [])
  recorder.start(0)
  assert.match(problems[0][0], /system muted the input/)
  track.onmute()
  assert.equal(problems.length, 2)
  await recorder.stop()
})

test('a recorder that cannot be loaded is not blamed on the input', async () => {
  const { addModule } = context.audioWorklet
  context.audioWorklet.addModule = async () => {
    throw new DOMException('Unable to load a worklet', 'AbortError')
  }
  await assert.rejects(recorder.open(), /recorder could not be loaded/)
  context.audioWorklet.addModule = addModule
  await recorder.open()
})

test('refuses to record when it cannot', async () => {
  assert.throws(() => recorder.start(), /Choose an input/)
  await assert.rejects(recorder.stop(), /Nothing is being recorded/)
  refuse = new DOMException('Permission denied', 'NotAllowedError')
  await assert.rejects(recorder.open(), /may not use the microphone/)
  refuse = null
  await recorder.open()
  recorder.start(0)
  assert.throws(() => recorder.start(), /Stop the last recording/)
  await assert.rejects(recorder.open(), /Stop recording/)
  await recorder.stop()
  setState('suspended')
  assert.throws(() => recorder.start(), /Sound is paused/)
  navigator.mediaDevices = undefined
  await assert.rejects(recorder.open(), /secure address/)
  await assert.rejects(recorder.inputs(), /secure address/)
})

test('a secure page without microphone support offers to import a recording', async (t) => {
  globalThis.isSecureContext = true
  t.after(() => { delete globalThis.isSecureContext })
  const help = /microphone.*Import audio/
  refuse = new DOMException('', 'NotSupportedError')
  await assert.rejects(recorder.open(), help)
  navigator.mediaDevices = {}
  await assert.rejects(recorder.open(), help)
  assert.deepEqual(await recorder.inputs(), [])
  navigator.mediaDevices = undefined
  await assert.rejects(recorder.open(), help)
  await assert.rejects(recorder.inputs(), help)
})

test('closing while the browser asks for permission lets go of the input', async () => {
  const opening = recorder.open()
  recorder.close()
  await assert.rejects(opening, /closed/)
  assert.ok(track.stopped)
  assert.throws(() => recorder.start(), /Choose an input/)
})

test('lists the inputs, with a number where the browser hides the name', async () => {
  assert.deepEqual(await recorder.inputs(), [
    { id: 'a', label: 'Microphone' },
    { id: '', label: 'Input 2' },
  ])
})

// --- A take of the song, with the real engine on the same audio thread

// 137 beats per minute with the metronome on, so that every beat clicks, and nothing else.
const CLICKS = Float64Array.from([2, 137, 4, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0])
const FROM = 60 / 137

/** The engine as the page sees it: `count` for a take, and `block()` for the next frames of its output. */
function engine(rate, words = CLICKS) {
  globalThis.sampleRate = rate
  let answer
  globalThis.nextPort = { postMessage: (message) => message.type === 'count' && answer(message) }
  const player = new Player({ processorOptions: { wasm } })
  const send = (data) => player.port.onmessage({ data })
  send({ type: 'plan', words })
  return {
    send,
    count: () => new Promise((resolve) => {
      answer = resolve
      send({ type: 'count', at: FROM, beats: 2, seq: 1 })
    }),
    block() {
      const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)]
      player.process([], [out])
      return out[0]
    },
  }
}

for (const [rate, delay] of [[44100, 1234], [48000, 3001]]) {
  test(`clicks fed back in land on their beat to the frame, at ${rate} Hz and ${delay} frames late`, async (t) => {
    t.after(() => (globalThis.sampleRate = RATE))
    context.sampleRate = rate
    const song = engine(rate)
    recorder = createRecorder({ context, onLevel() {}, onProblem: (...problem) => problems.push(problem) })
    await recorder.open('', 1)
    const played = []
    // Everything the engine plays comes back `delay` frames later.
    const loop = () => {
      globalThis.currentFrame = context.frame
      played.push(...song.block())
      return [Float32Array.from({ length: BLOCK }, (_, i) => played[context.frame + i - delay] ?? 0)]
    }
    render(BLOCK * 7, loop)
    const take = startTake(recorder, rate, song.count, () => delay / rate)
    render(rate * 3, loop)
    await take.started
    // Unplugging ends the recording but keeps it.
    track.onended()
    assert.equal(problems[0][1], true)
    const { channels, offset } = await take.stop()

    const alone = engine(rate)
    alone.send({ type: 'play', at: FROM, seq: 1 })
    const want = Array.from({ length: Math.floor(rate / BLOCK) }, () => [...alone.block()]).flat()
    const first = Math.round(offset * rate)
    assert.ok(Math.abs(offset * rate - first) < 1e-6)
    // Compared only where both click: playing from a stop fades in, a counted start does not.
    const onsets = (sound) => sound.flatMap((x, i) => (x && !sound.slice(Math.max(0, i - 500), i).some(Boolean) ? [i] : []))
    const beat = (60 / 137) * rate
    const got = onsets([...channels[0].subarray(first, first + want.length)])
    assert.ok(got.length >= 2)
    got.forEach((at, n) => assert.ok(at - 1 === Math.round(n * beat), `click ${n} is at ${at}`))
    assert.deepEqual(got, onsets(want))
  })
}

test('a hardware return cuts off Talk before recording, even outside the transport', async () => {
  let talking = true
  recorder = createRecorder({ context, onLevel() {}, onProblem() {}, beforeRecord() {
    assert.equal(recorder.recording(), false)
    talking = false
  } })
  await recorder.open()
  assert.equal(talking, true)
  const take = startTake(recorder, RATE, async () => ({ frame: 0, latency: 0 }), () => 0, { use: [0] })
  assert.equal(talking, false)
  await take.started
  render(BLOCK)
  await take.stop()
})

test('a song that does not start is no take', async () => {
  await recorder.open()
  const take = startTake(recorder, RATE, async () => ({ frame: -1, latency: 0 }), () => 0)
  await assert.rejects(take.started, /could not start/)
  render(BLOCK)
  assert.equal((await take.stop()).offset, Infinity)
})

test('twenty rounds of a loop lie a whole number of frames apart, and pieces hold the same sound', async (t) => {
  const rate = 44100
  t.after(() => (globalThis.sampleRate = RATE))
  context.sampleRate = rate
  // A loop of one beat, which is 19313.87 frames, begins at beat 1. The loop of the engine has whole frames.
  const loop = { start: FROM, end: 2 * FROM }
  const words = CLICKS.slice()
  words.set([1, loop.start, loop.end], 4)
  const song = engine(rate, words)
  recorder = createRecorder({ context, onLevel() {}, onProblem: (...problem) => problems.push(problem) })
  await recorder.open('', 1)
  const back = () => {
    globalThis.currentFrame = context.frame
    return [song.block()]
  }
  const infos = []
  const pieces = []
  const keep = { begin: (info) => infos.push(info), piece: (at, channels) => pieces.push([at, channels[0]]) }
  const take = startTake(recorder, rate, song.count, () => 0, { loop, keep })
  render(rate * 9.6, back)
  await take.started
  const { channels, offset, pass, takes, take: heard } = await take.stop()
  // 9.6 s less the count-in of two beats: 19 whole rounds and most of the next, which silence fills up.
  assert.deepEqual([takes, heard], [20, 18])
  const first = Math.round(offset * rate)
  const step = Math.round(pass * rate)
  assert.ok(Math.abs(pass * rate - step) < 1e-6 && Math.abs(channels[0].length - first - 20 * step) <= 1)
  const click = channels[0].findIndex((x, i) => i >= first && x) - first
  for (let n = 0; n < 20; n++) {
    const at = first + n * step
    assert.equal(channels[0].subarray(at, at + step).findIndex(Boolean), click, `round ${n}`)
  }
  assert.equal(infos.length, 1)
  // One each half second.
  assert.equal(pieces.length, 18)
  for (const [at, sound] of pieces) assertSame(sound, channels[0].subarray(at - infos[0].played + first, at - infos[0].played + first + sound.length))
})

test('takes are counted by whole rounds and what is worth keeping after them', () => {
  const loop = { start: 1, end: 3 }
  const find = (seconds) => {
    const { offset, pass, takes, take, end } = findTakes({ from: 1000, end: 1500 + seconds * 1000, played: 1500, loop, rate: 1000 })
    return [offset, pass, takes, take, end]
  }
  assert.deepEqual(find(1.9), [0.5, 0, 1, 0, 3400])
  // A stop just after the turn is not a take of its own.
  assert.deepEqual(find(2.2), [0.5, 0, 1, 0, 3500])
  assert.deepEqual(find(2.5), [0.5, 2, 2, 0, 5500])
  assert.deepEqual(find(4), [0.5, 2, 2, 1, 5500])
  // Of more than a clip can have, the last ones stay.
  assert.deepEqual(find(2000), [2.5, 2, 999, 998, 2001500])
})

test('between marks a round counts once it is past the first and is whole at the second', () => {
  // Rounds of four seconds, with the marks at one and three.
  const find = (seconds, loop = { start: 2, end: 6 }) => {
    const { offset, pass, takes, take, end } = findTakes({ from: 1000, end: 1500 + seconds * 1000, played: 1500, loop, rate: 1000, marks: { start: 1, end: 3 } })
    return [offset, pass, takes, take, end]
  }
  // Stopped in the lead-in: the recording ends where the take starts, which is no take.
  for (const loop of [null, undefined]) assert.deepEqual(find(0.9, loop), [0.5, 0, 1, 0, 1500])
  // Stopped in the part, then long after it.
  for (const loop of [null, undefined]) assert.deepEqual(find(2, loop), [0.5, 0, 1, 0, 3500])
  assert.deepEqual(find(60, null), [0.5, 0, 1, 0, 5500])
  // In the second round: in its lead-in, in the part and after the second mark.
  assert.deepEqual(find(4.5), [0.5, 0, 1, 0, 5500])
  assert.deepEqual(find(6), [0.5, 4, 2, 0, 9500])
  assert.deepEqual(find(7.5), [0.5, 4, 2, 1, 9500])
  // Three rounds and a little of the lead-in of the next.
  assert.deepEqual(find(12.4), [0.5, 4, 3, 2, 13900])
  assert.deepEqual(find(4 * 1001), [8.5, 4, 999, 998, 4005500])
})

for (const delay of [0, 0.03]) {
  test(`between marks the first and the last sample are those heard there, with a delay of the input of ${delay * 1000} ms`, async () => {
    // Clicks a beat apart: the song starts at beat 1 and the marks are at beats 3 and 5.
    const song = engine(RATE)
    const marks = { start: 2 * FROM, end: 4 * FROM }
    await recorder.open('', 1)
    const played = []
    const late = Math.round(delay * RATE)
    const loop = () => {
      globalThis.currentFrame = context.frame
      played.push(...song.block())
      return [Float32Array.from({ length: BLOCK }, (_, i) => played[played.length - BLOCK + i - late] ?? 0)]
    }
    const take = startTake(recorder, RATE, song.count, () => delay, { marks })
    render(RATE * 6, loop)
    await take.started
    const { channels, offset, takes } = await take.stop()
    assert.equal(takes, 1)
    const at = (seconds) => Math.round((offset + seconds) * RATE)
    // A click begins one frame after its beat, which lies between two frames: at each mark, not earlier and no later.
    for (const mark of [marks.start, marks.end]) {
      const click = channels[0].subarray(at(mark) - 100, at(mark) + 100).findIndex(Boolean) - 100
      assert.ok(click === 0 || click === 1, `the click is ${click} frames after the mark`)
    }
    assert.ok(channels[0].length >= at(marks.end + 0.9) && channels[0].length <= at(marks.end + 1.1))
  })
}

// --- The song itself as what is recorded, with the real engine

// `LIMITER` in catalog/catalog.blood, and its settings as they are at first.
const LIMITER = 5
const LIMITS = [-0.3, 100]

/** Noise of half a minute in stereo, quiet enough for a limiter to leave it alone. */
const noise = [1, 2].map((seed) => {
  const next = random(seed)
  return Float32Array.from({ length: RATE * 10 }, () => (next() - 0.5) * 0.02)
})

/** A song with one clip of sample 1 from `offset` seconds in it, with a limiter on the main track or without. */
const songOf = (offset, late) => Float64Array.from([
  2, 137, 4, 0, 0, 0, 0, 1, 1, late ? 1 : 0, late ? LIMITS.length : 0, 0, 0, 1, 1, 1, 0, 0, 0, 0,
  1, 1, 0, 1, 0, 1,
  ...(late ? [100, 1, 0, LIMITER, LIMITS.length, 0, ...LIMITS] : []),
  0, 1, FROM, offset, 8, 1, 0, 0, 1, 0,
])

/** The engine with the given sound as sample 1. `block()` renders and gives both outputs. */
function player(words, sound) {
  globalThis.sampleRate = RATE
  let answer
  globalThis.nextPort = { postMessage: (message) => message.type === 'count' && answer(message) }
  const node = new Player({ processorOptions: { wasm } })
  const send = (data) => node.port.onmessage({ data })
  send({ type: 'plan', words })
  const frames = sound[0].length
  send({ type: 'begin', id: 1, channels: 2, frames })
  for (const { at, parts } of chunks(sound)) send({ type: 'write', id: 1, at, parts: parts.map((part) => part.slice()) })
  return {
    send,
    count: () => new Promise((resolve) => {
      answer = resolve
      send({ type: 'count', at: FROM, beats: 0, seq: 1 })
    }),
    block(input = []) {
      const outputs = [2, 32].map((count) => Array.from({ length: count }, () => new Float32Array(BLOCK)))
      node.process([input], outputs)
      return outputs
    },
  }
}

/** Has the recorder hear the engine, and an input that hears it `delay` frames later. Collects the output in `heard`. */
function wire(song, delay = 0) {
  const heard = [[], []]
  const run = () => {
    globalThis.currentFrame = context.frame
    const [out, outlets] = song.block()
    out.forEach((data, i) => heard[i].push(...data))
    const device = delay ? [Float32Array.from({ length: BLOCK }, (_, i) => heard[0][context.frame + i - delay] ?? 0)] : []
    return Object.assign(device, { song: outlets.slice(0, 2) })
  }
  return { heard, run }
}

test('Main is recorded without an input, sample for sample, and sounds the same when it is played back', async () => {
  const song = player(songOf(0, true), noise)
  const { heard, run } = wire(song)
  await recorder.song(2)
  assert.equal(recorder.opened(), false)
  song.send({ type: 'outlets', sources: [{ track: 0, after: true }], later: 0 })
  render(BLOCK * 7, run)
  const take = startTake(recorder, RATE, song.count, () => 0, { use: [SONG, SONG + 1] })
  // The song starts once the recording has begun.
  render(BLOCK, run)
  await new Promise(setImmediate)
  render(RATE * 4, run)
  await take.started
  const { channels, offset } = await take.stop()
  const first = Math.round(offset * RATE)
  // That block, one frame until the song starts, and two milliseconds of the limiter.
  assert.equal(first, BLOCK + 97)
  channels.forEach((data, i) => assertSame(data, Float32Array.from(heard[i].slice(BLOCK * 7, BLOCK * 7 + data.length))))
  assert.deepEqual(problems, [])
  assert.deepEqual(levels.at(-1), [])

  // The original from the same beat, and the recording in its place.
  const original = player(songOf(0, false), noise)
  const again = player(songOf(offset, false), channels)
  for (const one of [original, again]) one.count()
  let furthest = 0
  let loudest = 0
  for (let at = 0; at < RATE * 3; at += BLOCK) {
    const [[a], [b]] = [original.block()[0], again.block()[0]]
    // The first five milliseconds of a clip that begins inside its sound fade in.
    if (at > RATE / 50) a.forEach((x, i) => ((furthest = Math.max(furthest, Math.abs(x - b[i]))), (loudest = Math.max(loudest, Math.abs(x)))))
  }
  assert.ok(loudest > 0.005 && furthest < 1e-6, `${20 * Math.log10(furthest)} dBFS apart`)
})

test('an input and Main in one take lie on the same frame', async () => {
  const delay = 3001
  const song = player(songOf(0, true), noise)
  const { run } = wire(song, delay)
  await recorder.open()
  await recorder.song(2)
  song.send({ type: 'outlets', sources: [{ track: 0, after: true }], later: delay })
  render(BLOCK * 7, run)
  const take = startTake(recorder, RATE, song.count, () => delay / RATE, { use: [0, SONG, SONG + 1] })
  render(BLOCK, run)
  await new Promise(setImmediate)
  render(RATE * 2, run)
  await take.started
  const { channels, offset } = await take.stop()
  const first = Math.round(offset * RATE)
  assert.ok(first >= delay && channels[0].subarray(first).some(Boolean))
  assertSame(channels[0].subarray(delay), channels[1].subarray(delay))
})

test('a take can wait for the first sound of a song at rest', async () => {
  const song = player(songOf(0, false), noise)
  const { heard, run } = wire(song)
  await recorder.song(2)
  song.send({ type: 'outlets', sources: [{ track: 0, after: true }], later: 0 })
  const kept = []
  const keep = { begin: (info) => kept.push(info), piece: (at) => kept.push(at) }
  const take = startTake(recorder, RATE, () => assert.fail('the song is left alone'), () => 9, { use: [SONG, SONG + 1], sound: true, keep })
  render(RATE * 3, run)
  assert.deepEqual(kept, [])
  song.send({ type: 'play', at: FROM, seq: 1 })
  render(RATE * 2, run)
  await take.started
  const { channels, offset } = await take.stop()
  const from = heard[0].findIndex((x, i) => x || heard[1][i])
  assert.equal(offset, 0)
  assertSame(channels[0], Float32Array.from(heard[0].slice(from)))
  assert.deepEqual([kept[0].played, kept[1]], [from, from])
  assert.deepEqual(problems, [])

  // Nothing at all is no take.
  const none = startTake(recorder, RATE, null, () => 0, { use: [SONG], sound: true })
  render(BLOCK * 4, () => Object.assign([], { song: [new Float32Array(BLOCK)] }))
  const left = await none.stop()
  assert.ok(left.channels[0].length <= left.offset * RATE)
})

/** A quiet room with sound in it from one second to another, all of its frames different. */
const phrases = (...times) => (from, frames) =>
  [Float32Array.from({ length: frames }, (_, i) => {
    const at = (from + i) / RATE
    return value(from + i) * (times.some(([begin, end]) => at >= begin && at < end) ? 1 : 0.01)
  })]

/** Waits for sound on `recorder`. Returns the pieces that came, what was told and what a crash would bring back. */
function waitFor(quiet, place = async () => true) {
  const log = { heard: [], pieces: [], kept: new Map(), info: null }
  const wait = createSoundWait({
    recorder: () => recorder,
    heard: (on) => log.heard.push(on),
    keep: {
      begin: (info) => (log.info = info),
      piece: (frame, channels) => log.kept.set(frame, channels[0]),
      async end(before = Infinity) {
        for (const frame of log.kept.keys()) if (frame < before) log.kept.delete(frame)
      },
    },
    place(recording, last) {
      log.pieces.push({ ...recording, last })
      return place(log.pieces.length)
    },
  })
  wait.begin({ use: [0], mark: 0.05, quiet, rate: RATE, info: { at: 3 } })
  return Object.assign(wait, { log })
}
const settled = () => new Promise(setImmediate)

test('three phrases become three recordings, each from half a second before it, and a click starts none', async () => {
  settings = { channelCount: 1 }
  await recorder.open()
  // Clicks of 20 ms in the quiet, then three phrases with two seconds of quiet as the end.
  const room = phrases([0.5, 0.52], [1.3, 1.32], [3, 4], [7, 9.5], [12, 12.4])
  const wait = waitFor(2)
  render(RATE * 2.5, room)
  assert.deepEqual(wait.log.heard, [])
  for (let i = 0; i < 14; i++) {
    render(RATE, room)
    await settled()
  }
  await wait.stop()
  assert.deepEqual(wait.log.heard, [true, false, true, false, true, false])
  const { pieces, kept, info } = wait.log
  assert.deepEqual(pieces.map(({ last }) => last), [false, false, false, true])
  assert.equal(pieces[3].channels[0].length, 0)
  for (const [i, [begin, end]] of [[3, 4], [7, 9.5], [12, 12.4]].entries()) {
    const { startTime, channels: [data] } = pieces[i]
    const from = Math.round(startTime * RATE)
    assert.ok(Math.abs(startTime - (begin - 0.5)) < 0.012, `phrase ${i + 1} begins at ${startTime}`)
    assert.ok(Math.abs(startTime + data.length / RATE - (end + 2)) < 0.02)
    assertSame(data, Float32Array.from(room(from, data.length)[0]), `phrase ${i + 1}`)
  }
  assert.deepEqual([info.waits, info.at, kept.size], [true, 3, 0])
  assert.deepEqual(problems, [])
})

test('a phrase that begins while the page is busy storing the last one is whole', async () => {
  await recorder.open()
  const room = phrases([1, 2], [4.4, 5.5])
  const wait = waitFor(2)
  render(RATE * 3.9, room)
  // The page hears of the end of the first phrase more than a second after the second one has begun.
  context.frozen = []
  render(RATE * 1.7, room)
  thaw()
  render(RATE * 3, room)
  await wait.stop()
  const [, second] = wait.log.pieces
  const from = Math.round(second.startTime * RATE)
  assert.ok(second.startTime < 4.4 && second.startTime + second.channels[0].length / RATE > 5.5)
  assertSame(second.channels[0], room(from, second.channels[0].length)[0])
})

test('what was recorded of a phrase stays for a crash until it is stored, and a failure keeps it and ends the waiting', async () => {
  await recorder.open()
  const room = phrases([1, 3], [6, 9])
  const wait = waitFor(2, (count) => (count === 1 ? Promise.reject(Error('no room')) : Promise.resolve(true)))
  render(RATE * 2.5, room)
  // The page could close here: all but the last half second is there, from before the beginning on.
  const frames = [...wait.log.kept].reduce((sum, [, data]) => sum + data.length, 0)
  assert.ok(Math.min(...wait.log.kept.keys()) < RATE && frames > 1.4 * RATE)
  render(RATE * 3, room)
  await settled()
  await settled()
  assert.equal(wait.active(), false)
  assert.deepEqual(wait.log.pieces.map(({ last }) => last), [false, true])
  assert.ok(wait.log.kept.size > 0)
})

test('an input that is unplugged in a phrase keeps it, and without an end it goes on until stopped', async () => {
  await recorder.open()
  const wait = waitFor(0)
  const room = phrases([1, 2], [9, 10])
  render(RATE * 11, room)
  track.onended()
  await wait.stop()
  assert.equal(problems[0][1], true)
  assert.equal(wait.log.pieces.length, 1)
  assertSame(wait.log.pieces[0].channels[0], room(Math.round(wait.log.pieces[0].startTime * RATE), wait.log.pieces[0].channels[0].length)[0])
  assert.ok(wait.log.pieces[0].channels[0].length > 10.4 * RATE)
})

/** All of the takes made of `pieces`, a list of channels each. */
async function stacked(pieces) {
  const { rate, sides, frames, pass, chunkFrames, readChunk } = stackTakes(pieces.map((channels, id) => ({ id: id + 1, rate: RATE, channels: channels.length, frames: channels[0].length })))
  assert.equal(rate, RATE)
  const whole = Array.from({ length: sides }, () => [])
  for (let at = 0; at * chunkFrames < frames; at++) {
    const parts = await readChunk(at, async (id) => ({ rate, channels: pieces[id - 1] }))
    parts.forEach((data, i) => whole[i].push(...data.subarray(0, frames - at * chunkFrames)))
  }
  return { whole, pass }
}

test('pieces of different lengths become takes of the length of the longest', async () => {
  const { whole, pass } = await stacked([[Float32Array.of(1, 2)], [Float32Array.of(3, 4, 5), Float32Array.of(6, 7, 8)]])
  assert.deepEqual([pass, whole], [3, [[1, 2, 0, 3, 4, 5], [1, 2, 0, 6, 7, 8]]])
  // Longer than the parts that they are made in, and beginning anywhere in them.
  const lengths = [20000, 50001, 1]
  const long = await stacked(lengths.map((n, k) => [Float32Array.from({ length: n }, (_, i) => k * 100000 + i + 1)]))
  assert.equal(long.pass, 50001)
  assert.deepEqual(long.whole[0], lengths.flatMap((n, k) => Array.from({ length: 50001 }, (_, i) => i < n ? k * 100000 + i + 1 : 0)))
})

test('takes out of an evening of pieces need less than 60 MB at once', async () => {
  setFlagsFromString('--expose_gc')
  const gc = runInNewContext('gc')
  // Three hours in 180 stereo pieces of a minute, 4 GB in all.
  const frames = 60 * 48000
  const takes = stackTakes(Array.from({ length: 180 }, (_, id) => ({ id: id + 1, rate: 48000, channels: 2, frames })))
  gc()
  const before = process.memoryUsage().arrayBuffers
  let most = 0
  let read = 0
  for (let at = 0; at * takes.chunkFrames < takes.frames; at += 20) {
    await takes.readChunk(at, async () => {
      read++
      const channels = [new Float32Array(frames), new Float32Array(frames)]
      gc()
      most = Math.max(most, process.memoryUsage().arrayBuffers - before)
      return { rate: 48000, channels }
    })
  }
  assert.equal(read, 180)
  assert(most < 60e6, `${Math.round(most / 1e6)} MB`)
})

test('a page that is busy for three seconds loses nothing of the song, and one that keeps up sends every chunk back', async () => {
  const song = player(songOf(0, false), noise)
  const { heard, run } = wire(song)
  await recorder.song(2)
  song.send({ type: 'outlets', sources: [{ track: 0, after: true }], later: 0 })
  song.send({ type: 'play', at: FROM, seq: 1 })
  recorder.start(undefined, null, [SONG, SONG + 1])
  const chunks = context.processor.spare.length
  render(1024 * 50, run)
  assert.equal(context.processor.spare.length, chunks)
  context.frozen = []
  render(RATE * 3, run)
  thaw()
  render(RATE, run)
  const { channels } = await recorder.stop()
  assertSame(channels[1], Float32Array.from(heard[1]))
  assert.deepEqual(problems, [])
})

test('the song goes on being there when an input is closed, and can be let go', async () => {
  await recorder.song(2)
  const alone = context.processor
  await recorder.open()
  assert.notEqual(context.processor, alone)
  recorder.close()
  await new Promise(setImmediate)
  recorder.start(undefined, null, [SONG])
  render(BLOCK * 4, () => Object.assign([], { song: [signal(context.frame, BLOCK)] }))
  assertSame((await recorder.stop()).channels[0], signal(0, BLOCK * 4))
  await recorder.song(0)
  assert.throws(() => recorder.start(undefined, null, [SONG]), /Choose an input/)
})

test('a failed node for the song alone waits for Record with the same sources or a new request', async () => {
  await recorder.song(2)
  const made = nodes.length
  nodes.at(-1).onprocessorerror()
  await new Promise(setImmediate)
  assert.equal(nodes.length, made)
  assert.deepEqual(problems, [['Recording stopped because of an unexpected error.', false]])
  recorder.start(undefined, null, [SONG, SONG + 1])
  assert.equal(nodes.length, made + 1)
  render(BLOCK * 4, (at, count) => Object.assign([], { song: [signal(at, count), signal(at + 1000, count)] }))
  const { channels } = await recorder.stop()
  assertSame(channels[0], signal(0, BLOCK * 4))
  assertSame(channels[1], signal(1000, BLOCK * 4))
  nodes.at(-1).onprocessorerror()
  await new Promise(setImmediate)
  assert.equal(nodes.length, made + 1)
  await recorder.song(2)
  assert.equal(nodes.length, made + 2)
})

test('the microphone check borrows just the chosen input for ten seconds, then restores monitoring', async () => {
  settings = { channelCount: 2, echoCancellation: true }
  await recorder.open()
  recorder.monitor(true)
  const result = recorder.checkInput([1], new AbortController().signal)
  assert.equal(monitored(), 0)
  render(RATE * 10.3, (_, count) => [new Float32Array(count), new Float32Array(count).fill(-0.25)])
  const sample = await result
  assert.equal(sample.settings.echoCancellation, true)
  assert.equal(sample.channels.length, 1)
  assert.equal(sample.channels[0].length, RATE * 10)
  assert.ok(sample.channels[0].every(x => x === -0.25))
  assert.equal(monitored(), 1)
  assert.equal(recorder.recording(), false)
})

// The driver worker's public contract. The real processors share the frame counter, and the stand-in feeds
// each output back to two inputs after both delays and the margin. The browser clock is deliberately different.
function driverDesk(t, buffer, listening = true) {
  let answer, block
  const source = madeUpDriver((data) => {
    if (typeof data === 'string') answer = JSON.parse(data)
    else block = data
  }, { pace: 0, listening, old: true })
  t.after(source.stop)
  source.message('1 drivers')
  source.message('2 driver open ' + answer.drivers[0].id)
  const info = { ...answer, margin: 512, late: 0 }
  source.message('3 driver start 48000 ' + buffer + ' 512 0,1,2,3 0,1')
  Object.assign(info, answer)
  const clock = { sampleRate: RATE, state: 'running', get currentTime() { return context.currentTime } }
  const driver = {
    clock, info,
    node(name, options) {
      assert.equal(name, 'bloodline-recorder')
      return new AudioWorkletNode(context, name, options)
    },
  }
  const device = createRecorder({ context: { currentTime: 500 }, driver, onLevel() {}, onProblem: (text) => problems.push(text) })
  // One answer for every buffer. Large buffers go through the engine in blocks of 128.
  async function run(frames, play) {
    for (const end = context.frame + frames; context.frame < end;) {
      if (!block) await new Promise(setImmediate)
      assert.equal(block.readDoubleLE(16), context.frame)
      const size = block.readUInt32LE(12)
      const reply = Buffer.alloc(48 + 8 * size)
      reply.writeUInt32LE(8, 0)
      reply.writeUInt32LE(size, 12)
      reply.writeDoubleLE(context.frame, 16)
      reply.writeUInt32LE(2, 40)
      const start = context.frame
      render(size, (at) => {
        const offset = at - start
        const input = Array.from({ length: block.readUInt32LE(40) }, (_, c) =>
          Float32Array.from({ length: BLOCK }, (_, i) => block.readFloatLE(48 + 4 * (c * size + offset + i))))
        const out = play(at, input)
        out.forEach((side, c) => side.forEach((sample, i) => reply.writeFloatLE(sample, 48 + 4 * (c * size + offset + i))))
        return input
      })
      block = null
      source.message(reply)
    }
  }
  return { device, clock, info, run, delay: () => device.latency().total }
}

for (const buffer of [64, 512]) test('driver inputs place the metronome on its frame with a buffer of ' + buffer, async (t) => {
  const { device, run, delay } = driverDesk(t, buffer)
  assert.deepEqual(await device.open(), { label: 'Made-up interface', channels: 4 })
  assert.deepEqual(device.channelNames, ['In 1', 'In 2', 'In 3', 'In 4'])
  assert.equal(track.asked, undefined)
  assert.equal(nodes.length, 1)
  await assert.rejects(device.measureLatency(), /No measurement/)
  const song = engine(RATE)
  const take = startTake(device, RATE, song.count, delay, { use: [0, 1, 2, 3] })
  await run(2 * RATE, () => {
    const click = song.block()
    return [click, click.map((x) => -x)]
  })
  await take.started
  const { channels, offset } = await take.stop()
  const frame = Math.round(offset * RATE)
  assert.equal(channels[0].subarray(frame).findIndex((x) => x !== 0), 1)
  assertSame(channels[2], channels[0])
  assertSame(channels[3], channels[1])
  assertSame(channels[1], channels[0].map((x) => -x))
})

test('driver inputs require permission in the companion, without a fallback to the browser', async (t) => {
  const { device } = driverDesk(t, 128, false)
  await assert.rejects(device.open(), /Allow inputs in the companion/)
  assert.equal(track.asked, undefined)
  assert.equal(nodes.length, 0)
})

test('driver inputs can be heard through a limiter while the dry loop is kept, with a mark near the late block of an older companion', async (t) => {
  const { device, info, run, delay } = driverDesk(t, 128)
  await device.open()
  const song = player(songOf(0, true), noise)
  song.send({ type: 'hear', inputs: [{ track: 1, left: 0, right: 1 }] })
  device.monitor(true)
  const take = startTake(device, RATE, async () => ({ frame: 0, latency: 0 }), delay, { loop: { start: 0, end: 0.1 }, use: [0] })
  await take.started
  let peak = 0
  await run(11008, (at, input) => {
    if (at === 4096) info.late++
    const [out] = song.block(input)
    for (const sample of out[0]) peak = Math.max(peak, Math.abs(sample))
    return [new Float32Array(BLOCK).fill(1.5), new Float32Array(BLOCK)]
  })
  const { channels, offset, pass, takes, gaps } = await take.stop()
  assert.ok(peak > 0 && peak < 1.5)
  assert.equal(channels[0][Math.round(offset * RATE)], 1.5)
  assert.deepEqual([pass, takes], [0.1, 2])
  assert.equal(gaps.length, 1)
  assert.equal(gaps[0].frames, 128)
})

test('driver inputs record four tracks into the launcher at the same frame', async (t) => {
  const { device, clock, run, delay } = driverDesk(t, 128)
  await device.open()
  let id = 0
  const stored = []
  const cell = createCellTake({
    audio: { sampleRate: () => RATE, count: async () => ({ frame: 0, latency: 0 }), launch: async () => ({ code: 0 }), patch() {} },
    recorder: () => device, delay, now: () => clock.currentTime, wait: async () => {},
    app: {
      request: () => [1, 0, 0, 0.25, 0, 2, 4, 0, 0, 0, 0.5],
      routes: () => [0, 1, 2, 3].map(i => ({ track: i + 1, channels: [i] })),
      began: () => true, accepted() {}, loop: (ids) => ids, done() {},
    },
    importSample: async () => ++id, plan() {}, again() {}, keep: { begin() {}, piece() {} },
    store: async (made) => stored.push(...made), report: assert.fail,
  })
  await cell.begin()
  const play = (at) => [signal(at, BLOCK), signal(at + 1000, BLOCK)]
  await run(6000, play)
  const done = cell.finish()
  await run(14000, play)
  await done
  assert.equal(stored.length, 4)
  stored.forEach(([, sample], i) => assertSame(sample.channels[0], signal((i % 2) * 1000, 12000)))
})

test('driver inputs place the return of an outside synth on the scheduled MIDI frame', async (t) => {
  const { device, clock, delay, run } = driverDesk(t, 512)
  await device.open()
  let note
  const made = await recordSynth({ hardware: 1, start: 0.25, end: 0.5 }, {
    recorder: device, context: clock, delay: delay(), channels: [2], signal: new AbortController().signal,
    midiOut: { record(_, start, at) { note = Math.round(at * RATE); return { step() {}, stop() {} } } },
    wait: () => run(2048, (at) => [Float32Array.from({ length: BLOCK }, (_, i) => at + i === note ? 1 : 0)]),
  })
  assert.equal(made.channels[0].indexOf(1), RATE / 4)
})
