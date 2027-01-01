import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Worker } from 'node:worker_threads'
import { serveDriver } from '../tools/driver_stand_in.mjs'
import { createAudio } from './audio.js'
import { openDriverOutput } from './driver-output.js'
import { driverMargin } from './driver-worker.js'
import { Engine } from './engine.js'
import { createRecorder } from './recorder.js'
import { lend } from './wasm.js'

const settings = { id: '0'.repeat(32), rate: 48000, buffer: 128, inputs: [0, 1], outputs: [0, 1] }

test('driver margin needs two misses in ten seconds and stops at 40 ms', () => {
  const margin = driverMargin(48000, 128)
  assert.equal(margin.frames, 384)
  assert.equal(margin.late(1, 0), undefined)
  assert.equal(margin.late(1, 10001), undefined)
  assert.equal(margin.late(1, 10002), 512)
  assert.equal(margin.late(2, 11000), 640)
  for (let i = 0; i < 20; i++) margin.late(2, 12000 + i * 1000)
  assert.equal(margin.frames, 1920)
})

// Run the browser worker unchanged, using a spare local port instead of the companion's.
function browserWorker(port, socket = `class extends WebSocket { constructor() { super('ws://127.0.0.1:${port}/') } }`) {
  return class {
    constructor(url) {
      const code = `
        import { parentPort } from 'node:worker_threads'
        globalThis.WebSocket = ${socket}
        globalThis.postMessage = data => parentPort.postMessage(data)
        await import('${url}')
        parentPort.on('message', data => globalThis.onmessage({ data }))`
      this.worker = new Worker(new URL('data:text/javascript,' + encodeURIComponent(code)))
      this.worker.on('message', data => this.onmessage({ data }))
      this.worker.on('error', error => this.onerror(error))
    }
    postMessage(...args) { this.worker.postMessage(...args) }
    terminate() { this.worker.terminate() }
  }
}

test('40 tracks through the driver worker match the engine bit for bit, then the device disappears', { timeout: 20000 }, async t => {
  if (!globalThis.WebSocket) return t.skip('Run with Node 22+ or --experimental-websocket')
  const wasm = await readFile(new URL('../dist/engine.wasm', import.meta.url))
  const engine = new Engine(new WebAssembly.Module(wasm), settings.rate)
  const tracks = 40, blocks = 256, frames = blocks * settings.buffer
  const plan = [2, 120, 4, 0, 0, 0, 0, 1, tracks, 0, 0, 0, 0, 1, 1, tracks, 0, 0, 0, 0]
  for (let i = 0; i < tracks; i++) plan.push(i + 1, 1 / tracks, 0, 1, 0, tracks)
  for (let i = 0; i < tracks; i++) plan.push(i, 1, 0, 0, 1, 1, 0, 0, 1)
  const words = Float64Array.from([...plan, ...Array(tracks).fill(0)])
  const messages = [{ type: 'begin', id: 1, channels: 1, frames }]
  assert.ok(engine.begin(1, 1, frames))
  for (let at = 0; at < frames; at += 4096) {
    const parts = [Float32Array.from({ length: 4096 }, (_, i) => 0.1 * Math.sin((at + i) * 0.04))]
    messages.push({ type: 'write', id: 1, at, parts })
    assert.ok(engine.write(1, at, parts))
  }
  assert.equal(engine.plan(words), 0)
  engine.x.bl_play(engine.handle, 0)
  const expected = Array.from({ length: blocks }, () => {
    engine.render(settings.buffer, true)
    return [engine.left.slice(), engine.right.slice()]
  })
  const times = [], heard = []
  let socket, sent
  const server = serveDriver(0, {
    pace: 0,
    onOutput(at, pair) {
      if (!heard.length && !pair[0].some(Boolean)) return
      times.push(performance.now() - sent)
      heard.push(pair)
      if (heard.length === blocks) socket.destroy()
    },
  })
  server.on('upgrade', (_, connection) => {
    socket = connection
    const write = connection.write
    connection.write = function (...args) {
      sent = performance.now()
      return write.apply(this, args)
    }
  })
  t.after(() => { socket?.destroy(); server.close() })
  await once(server, 'listening')
  const original = globalThis.Worker
  globalThis.Worker = browserWorker(server.address().port)
  t.after(() => { globalThis.Worker = original })
  const gone = {}
  gone.promise = new Promise((resolve, reject) => Object.assign(gone, { resolve, reject }))
  const output = await openDriverOutput({ ...settings, onGone: gone.resolve })
  t.after(output.close)
  assert.equal(output.clock.outputLatency, (384 + 196) / settings.rate)
  const node = output.node('bloodline-engine', { processorOptions: { wasm } })
  node.port.onmessage = ({ data }) => {
    if (data.type === 'failed' || data.type === 'refused') gone.reject(Error(data.message ?? String(data.code)))
  }
  for (const message of messages) node.port.postMessage(message)
  node.port.postMessage({ type: 'plan', words })
  node.port.postMessage({ type: 'play', at: 0, seq: 1 })
  await gone.promise
  assert.equal(output.clock.state, 'closed')
  assert.equal(heard.length, blocks)
  for (let i = 0; i < blocks; i++) assert.deepEqual(heard[i], expected[i])
  times.sort((a, b) => a - b)
  t.diagnostic(`Stand-in to worker and back in ms, median ${times[128].toFixed(2)}, p99 ${times[253].toFixed(2)}, worst ${times.at(-1).toFixed(2)}`)
})

test('channels 3 and 4 have exactly what the engine makes for the second output, and Main has nothing of it', { timeout: 20000 }, async t => {
  if (!globalThis.WebSocket) return t.skip('Run with Node 22+ or --experimental-websocket')
  const wasm = await readFile(new URL('../dist/engine.wasm', import.meta.url))
  const blocks = 100, frames = blocks * settings.buffer
  // Two tracks with a sound each. Only the second output has track 2.
  const plan = marked => Float64Array.from([2, 120, 4, 0, 0, 0, 0, 1, 2, 0, 0, 0, 0, 1, 1, marked ? 2 : 1, 0, 0, 0, 0, 1, 1, 0, 1, 0, 2, 2, 1, 0, 1, 0, 2,
    ...[0, 1, 0, 0, 1, 1, 0, 0, 1], ...(marked ? [1, 2, 0, 0, 1, 1, 0, 0, 1] : []), 0, 0])
  const sounds = [1, 2].map(id => [id, Float32Array.from({ length: frames }, (_, i) => 0.1 * id * Math.sin(i * 0.03 * id))])
  const render = (marks, words) => {
    const engine = new Engine(new WebAssembly.Module(wasm), settings.rate)
    for (const [id, sound] of sounds) assert.ok(engine.begin(id, 1, frames) && engine.write(id, 0, [sound]))
    if (marks) lend(engine.x, [Uint32Array.from(marks)], (ptr, length) => engine.x.bl_second(engine.handle, 1, ptr, length))
    assert.equal(engine.plan(words), 0)
    engine.x.bl_play(engine.handle, 0)
    return Array.from({ length: blocks }, () => {
      const second = [new Float32Array(128), new Float32Array(128)]
      engine.render(128, true)
      if (marks) engine.second(...second)
      return [engine.left.slice(), engine.right.slice(), ...second]
    })
  }
  const expected = render([2], plan(true))
  assert.ok(expected.some(block => block[2].some(Boolean)))
  const heard = []
  const done = {}
  done.promise = new Promise(resolve => { done.resolve = resolve })
  const server = serveDriver(0, { pace: 0, onOutput(at, channels) {
    if (heard.length === blocks || (!heard.length && !channels.flatMap(channel => [...channel]).some(Boolean))) return
    if (heard.push(channels) === blocks) done.resolve()
  } })
  let socket
  server.on('upgrade', (_, connection) => { socket = connection })
  t.after(() => { socket?.destroy(); server.close() })
  await once(server, 'listening')
  const original = globalThis.Worker
  globalThis.Worker = browserWorker(server.address().port)
  t.after(() => { globalThis.Worker = original })
  const output = await openDriverOutput({ ...settings, outputs: [0, 1, 2, 3], onGone: assert.fail })
  t.after(output.close)
  const node = output.node('bloodline-engine', { processorOptions: { wasm } })
  for (const [id, sound] of sounds) {
    node.port.postMessage({ type: 'begin', id, channels: 1, frames })
    node.port.postMessage({ type: 'write', id, at: 0, parts: [sound] })
  }
  node.port.postMessage({ type: 'second', what: 1, marks: [2] })
  node.port.postMessage({ type: 'plan', words: plan(true) })
  node.port.postMessage({ type: 'play', at: 0, seq: 1 })
  await done.promise
  output.close()
  const alone = render(null, plan(false))
  for (let i = 0; i < blocks; i++) {
    assert.deepEqual(heard[i], expected[i])
    assert.deepEqual(heard[i].slice(0, 2), alone[i].slice(0, 2))
  }
})

for (const old of [false, true]) test(old ? 'an older companion still records' : 'three lost blocks are silence at their frames in a recording, with a mark there', { timeout: 20000 }, async t => {
  if (!globalThis.WebSocket) return t.skip('Run with Node 22+ or --experimental-websocket')
  const sound = (at, input) => Math.fround(0.5 + at / 2 ** 20 + input / 8)
  const from = 4096, lost = [12800, 3 * 128], to = 24000
  const server = serveDriver(0, { input: sound, losses: old ? [] : [lost], old })
  await once(server, 'listening')
  t.after(() => server.close())
  const original = globalThis.Worker
  globalThis.Worker = browserWorker(server.address().port)
  t.after(() => { globalThis.Worker = original })
  const output = await openDriverOutput({ ...settings, onGone: assert.fail })
  t.after(output.close)
  const page = globalThis.document
  globalThis.document = { addEventListener() {}, hidden: false }
  t.after(() => { globalThis.document = page })
  const problems = []
  const recorder = createRecorder({ context: { currentTime: 0 }, driver: output, onLevel() {}, onProblem: text => problems.push(text) })
  await recorder.open()
  recorder.start(from / settings.rate, null)
  const { channels, startTime, gaps } = await recorder.stop(to / settings.rate)
  assert.equal(Math.round(startTime * settings.rate), from)
  // On a busy computer an answer can be late. Only the older companion then has a mark for it, though the recording is whole.
  if (!old) {
    assert.deepEqual(gaps, [{ at: lost[0] - from, frames: lost[1] }])
    assert.equal(problems.length, 1)
  }
  channels.forEach((channel, c) => {
    assert.equal(channel.length, to - from)
    const missing = at => !old && at >= lost[0] && at < lost[0] + lost[1]
    assert.deepEqual(channel, Float32Array.from({ length: to - from }, (_, i) => missing(from + i) ? 0 : sound(from + i, c)))
  })
})

test('a 192-frame buffer marks a partial-block gap at frame 192 and keeps intact song audio', { timeout: 20000 }, async t => {
  if (!globalThis.WebSocket) return t.skip('Run with Node 22+ or --experimental-websocket')
  const buffer = 192, SONG = 32
  const sound = (at, input) => Math.fround(0.4 + at / 2 ** 20 + input / 8)
  const from = 4096, lost = [4416, 3 * buffer], to = 8192
  const server = serveDriver(0, { input: sound, losses: [lost] })
  await once(server, 'listening')
  t.after(() => server.close())
  const port = server.address().port
  const original = globalThis.Worker
  // Wrap the stand-in reply so 192 is offered without changing tools/driver_stand_in.mjs.
  const socket = `class extends WebSocket {
    constructor() {
      super('ws://127.0.0.1:${port}/')
      let handler
      Object.defineProperty(this, 'onmessage', {
        get: () => handler,
        set: fn => {
          handler = fn
          super.onmessage = event => {
            if (typeof event.data === 'string' && event.data.includes('"buffers"')) {
              const msg = JSON.parse(event.data)
              msg.buffers.push(192)
              return fn({ data: JSON.stringify(msg) })
            }
            return fn(event)
          }
        },
      })
    }
  }`
  globalThis.Worker = browserWorker(port, socket)
  t.after(() => { globalThis.Worker = original })
  const output = await openDriverOutput({ ...settings, buffer, onGone: assert.fail })
  t.after(output.close)
  const page = globalThis.document
  globalThis.document = { addEventListener() {}, hidden: false }
  t.after(() => { globalThis.document = page })
  const problems = []
  const recorder = createRecorder({ context: { currentTime: 0 }, driver: output, onLevel() {}, onProblem: text => problems.push(text) })
  await recorder.open()
  await recorder.song(2)
  recorder.start(from / settings.rate, null, [0, SONG])
  const { channels, gaps } = await recorder.stop(to / settings.rate)
  assert.deepEqual(gaps, [{ at: lost[0] - from, frames: lost[1] }])
  assert.equal(problems.length, 1)
  const missing = at => at >= lost[0] && at < lost[0] + lost[1]
  assert.deepEqual(channels[0], Float32Array.from({ length: to - from }, (_, i) => missing(from + i) ? 0 : sound(from + i, 0)))
  assert.equal(channels[1].length, to - from)
})

test('recorder-worklet preserves non-zero song audio while zeroing missing driver input in a mixed-source gap', async () => {
  const saved = { AudioWorkletProcessor: globalThis.AudioWorkletProcessor, registerProcessor: globalThis.registerProcessor, sampleRate: globalThis.sampleRate, currentFrame: globalThis.currentFrame }
  let Processor
  const sent = []
  try {
    globalThis.sampleRate = 48000
    globalThis.currentFrame = 0
    globalThis.AudioWorkletProcessor = class { port = { onmessage: null, postMessage: (msg) => sent.push(msg) } }
    globalThis.registerProcessor = (name, type) => { if (name === 'bloodline-recorder') Processor = type }
    await import(`./recorder-worklet.js?mixed-gap=${Date.now()}`)
    const proc = new Processor({ processorOptions: { channels: 1 } })
    proc.receive({ type: 'start', id: 1, at: 0, use: [0, 32], spare: [] })
    const input = [new Float32Array(128).fill(0.5)]
    const song = [new Float32Array(128).fill(0.25)]
    const out = [new Float32Array(128)]
    // Partial gap covering [64, 128) inside block [0, 128).
    globalThis.currentFrame = 0
    proc.lost = [64, 128]
    proc.process([input, song], [out])
    proc.lost = null
    proc.receive({ type: 'stop', id: 1, at: 128 })
    assert.deepEqual(sent.filter((m) => m.type === 'gap'), [{ type: 'gap', id: 1, at: 64, frames: 64 }])
    const audio = sent.find((m) => m.type === 'audio')
    assert.ok(audio)
    for (let i = 0; i < 64; i++) assert.equal(audio.parts[0][i], 0.5)
    for (let i = 64; i < 128; i++) assert.equal(audio.parts[0][i], 0)
    for (let i = 0; i < 128; i++) assert.equal(audio.parts[1][i], 0.25)
  } finally {
    Object.assign(globalThis, saved)
  }
})

test('a lost driver opens a fresh browser engine and reports it once', async t => {
  const saved = Object.fromEntries(['Worker', 'AudioWorkletNode', 'AudioContext', 'document', 'fetch'].map(name => [name, globalThis[name]]))
  t.after(() => Object.assign(globalThis, saved))
  let worker, browser
  globalThis.Worker = class {
    constructor() { worker = this }
    postMessage(data) {
      if (data.type === 'start') this.onmessage({ data: { type: 'ready', info: { margin: 384, out: 196 } } })
    }
    terminate() {}
  }
  globalThis.AudioContext = class {
    state = 'running'
    destination = {}
    audioWorklet = { async addModule() {} }
    addEventListener() {}
    removeEventListener() {}
    // Previews go through this one to the driver; see beside.js.
    createGain() { return { connect() {}, disconnect() {} } }
    async close() { this.state = 'closed' }
  }
  globalThis.AudioWorkletNode = class {
    port = { postMessage() {} }
    constructor(context, name) { this.name = name }
    connect() { if (this.name === 'bloodline-engine') browser = this }
    disconnect() {}
  }
  globalThis.document = { hidden: false }
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) })
  const notices = []
  const audio = createAudio({ onState() {}, onSound() {}, report: text => notices.push(text) })
  const output = await audio.useDriver(settings)
  const previous = audio.context()
  assert.equal(audio.clock(), output.clock)
  await new Promise(setImmediate)
  assert.equal(browser, undefined)
  worker.onmessage({ data: { type: 'gone', why: 'unplugged' } })
  await new Promise(setImmediate)
  assert.equal(previous.state, 'closed')
  assert.equal(audio.clock(), audio.context())
  assert.ok(browser)
  assert.equal(notices.length, 1)
  assert.match(notices[0], /browser/)
})

test('with a driver, previews do not come out of the speakers of the computer, also without their guard', async t => {
  const saved = Object.fromEntries(['Worker', 'AudioWorkletNode', 'AudioContext', 'document', 'fetch'].map(name => [name, globalThis[name]]))
  const wrong = []
  const speakers = {}
  const audio = createAudio({ onState() {}, onSound() {}, report: assert.fail })
  t.after(async () => {
    audio.guard(true)
    // The browser's engine starts again, and needs these until it has.
    await audio.useDriver(null)
    await new Promise(setImmediate)
    Object.assign(globalThis, saved)
  })
  globalThis.Worker = class {
    postMessage(data) { if (data.type === 'start') this.onmessage({ data: { type: 'ready', info: { margin: 384, out: 196 } } }) }
    terminate() {}
  }
  globalThis.AudioContext = class {
    state = 'running'
    destination = speakers
    audioWorklet = { async addModule() {} }
    addEventListener() {}
    removeEventListener() {}
    async close() {}
    createGain() { return { connect: (to) => { if (to === speakers) wrong.push('a preview') }, disconnect() {} } }
  }
  globalThis.AudioWorkletNode = class {
    port = { postMessage() {} }
    connect() {}
    disconnect() {}
  }
  globalThis.document = { hidden: false }
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) })
  audio.guard(false)
  assert.ok(await audio.useDriver(settings))
  assert.notEqual(audio.context().destination, speakers)
  await new Promise(setImmediate)
  assert.deepEqual(wrong, [])
})

test('a driver offering a buffer beyond the 40 ms limit leaves browser sound alone', async t => {
  const { Worker, AudioContext, AudioWorkletNode } = globalThis
  t.after(() => Object.assign(globalThis, { Worker, AudioContext, AudioWorkletNode }))
  globalThis.AudioWorkletNode = class { port = { postMessage() {} }; connect() {} disconnect() {} }
  globalThis.AudioContext = class { audioWorklet = { async addModule() {} }; addEventListener() {} createGain() { return { connect() {}, disconnect() {} } } }
  globalThis.Worker = browserWorker(0, `class {
    constructor() { queueMicrotask(() => this.onopen()) }
    send(text) {
      const [re, word, verb] = text.split(' ')
      const reply = word === 'hello' ? { version: 1, paired: true, drivers: true }
        : verb === 'open' ? { rates: [48000], buffers: [2048, 1000], listening: true, inputs: ['A', 'B'], outputs: ['A', 'B'] }
        : { error: 'The worker should never start this driver.' }
      queueMicrotask(() => this.onmessage({ data: JSON.stringify({ re: Number(re), ...reply }) }))
    }
    close() {}
  }`)
  const notices = []
  const audio = createAudio({ report: text => notices.push(text) })
  const previous = audio.context()
  for (const buffer of [2048, 1000]) {
    assert.equal(await audio.useDriver({ ...settings, buffer }), null)
    assert.equal(audio.clock(), previous)
    assert.match(notices.pop(), /smaller driver buffer/)
  }
  assert.equal(driverMargin(48000, 1024).frames, 1024)
  assert.equal(driverMargin(48000, 480).frames, 960)
})

test('blocks that come late while the engine starts do not raise the margin', async t => {
  const { Worker } = globalThis
  t.after(() => Object.assign(globalThis, { Worker }))
  globalThis.Worker = browserWorker(0, `class {
    constructor() { queueMicrotask(() => this.onopen()) }
    tell(data) { this.onmessage({ data: JSON.stringify(data) }) }
    send(text) {
      const [re, word, verb] = text.split(' ')
      const reply = word === 'hello' ? { version: 1, paired: true, drivers: true }
        : verb === 'open' ? { rates: [48000], buffers: [128], listening: true, inputs: ['A', 'B'], outputs: ['A', 'B'] }
        : { rate: 48000, buffer: 128, in: 0, out: 0 }
      queueMicrotask(() => this.tell({ re: Number(re), ...reply }))
      if (verb !== 'start') return
      setTimeout(() => this.tell({ event: 'driver', late: 30 }), 900)
      setTimeout(() => this.tell({ event: 'driver', late: 2 }), 2500)
    }
    close() {}
  }`)
  const heard = []
  const output = await openDriverOutput({ ...settings, onLate: (late, { margin }) => heard.push([late, margin]) })
  output.node('bloodline-recorder', { processorOptions: { channels: 1 } })
  await new Promise(done => setTimeout(done, 2800))
  output.close()
  assert.deepEqual(heard, [[2, 512]])
})
