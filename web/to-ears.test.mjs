// Run after `node tools/build.mjs engine`: node --test web/to-ears.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { play } from './album.js'
import { createPreview } from './preview.js'
import { evenPreviews, guardPreviews, toEars } from './to-ears.js'
import { exportFiles } from './wav.js'

const BANDS = [[[63, -9, 4], [140, -5, 3]], []]

// Enough of an output to follow where a sound goes.
class Node {
  to = []
  gain = { value: 1, setValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {}, linearRampToValueAtTime() {} }
  frequency = {}
  Q = {}
  constructor(kind) { this.kind = kind }
  connect(node, from = 0, at = 0) { this.to.push({ node, from, at }); return node }
  disconnect(node) { this.to = node ? this.to.filter((way) => way.node !== node) : [] }
  start() {}
  stop() {}
}
class Output {
  currentTime = 0
  sampleRate = 48000
  destination = new Node('speakers')
  sources = []
  createGain = () => new Node('gain')
  createBiquadFilter = () => new Node('filter')
  createChannelSplitter = () => new Node('split')
  createChannelMerger = () => new Node('merge')
  createBuffer = (count, length, rate) => ({ duration: length / rate, copyToChannel() {} })
  createBufferSource = () => { this.sources.push(new Node('source')); return this.sources.at(-1) }
}
class Page extends Output {}
const old = globalThis.AudioContext
globalThis.AudioContext = Page
test.after(() => (globalThis.AudioContext = old))

// The filters that each way from a node to the speakers has, by the side it takes.
function ways(node, side = 'both', filters = []) {
  if (node.kind === 'speakers') return [[side, ...filters]]
  return node.to.flatMap(({ node: next, from }) =>
    ways(next, node.kind === 'split' ? from : side, node.kind === 'filter' ? [...filters, [node.frequency.value, node.gain.value, node.Q.value]] : filters))
}

test('previews and the album go through the bands of their side, also after a change and with a new output', async (t) => {
  // This stand-in has no guard, and without one only a person who switched it off hears previews.
  guardPreviews(false)
  t.after(() => guardPreviews(true))
  for (const context of [new Page(), new Page()]) {
    evenPreviews(null)
    createPreview({ context: () => context, store: {}, report() {}, onState() {} })
    play(context, [[new Float32Array(9), new Float32Array(9)]], new AbortController().signal)
    assert.deepEqual(ways(context.sources[0]), [['both']])
    evenPreviews(BANDS)
    // The old way fades out for a moment.
    await new Promise((resolve) => setTimeout(resolve, 450))
    assert.deepEqual(ways(context.sources[0]), [[0, ...BANDS[0]], [1]])
    assert.equal(toEars(context), toEars(context))
  }
})

test('an export is the same with and without the evened room', async () => {
  evenPreviews(null)
  const module = new WebAssembly.Module(await readFile(new URL('../dist/engine.wasm', import.meta.url)))
  const wave = Float32Array.from({ length: 48000 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 63 * i) / 48000))
  const plan = Float64Array.from([2, 120, 4, 1, 1, 0, 8, 1, 1, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1, 1, 0, 1, 0, 1, 0, 1, 1, 0, 1, 1, 0, 0, 1, 0])
  const file = async () => {
    const { files } = await exportFiles({
      module, plan, samples: new Map([[1, { rate: 48000, channels: [wave, wave] }]]), projectRate: 48000,
      settings: { range: 'song', format: 'wav', bits: 24, rate: 48000 },
    })
    return Buffer.concat(files[0].parts)
  }
  const without = await file()
  evenPreviews(BANDS)
  assert.ok((await file()).equals(without))
  assert.ok(without.some((x, i) => i > 100 && x))
  // Whatever the browser renders into a file has its own end and never the way to the ears.
  const offline = new Output()
  assert.equal(toEars(offline), offline.destination)
  assert.equal(offline.sources.length, 0)
})

test('without a guard nothing reaches the speakers: not while it loads, and not if it cannot be loaded', async (t) => {
  t.after(() => delete globalThis.AudioWorkletNode)
  globalThis.AudioWorkletNode = class extends Node {
    port = { postMessage() {} }
    constructor() { super('guard') }
  }
  t.mock.method(console, 'warn', () => {})
  evenPreviews(null)
  const speakers = (node) => ways(node).length
  let missing = 0
  guardPreviews(true, () => {}, () => missing++)
  for (const works of [true, false]) {
    const context = new Page()
    let settle
    context.audioWorklet = { addModule: () => new Promise((resolve, reject) => (settle = works ? resolve : () => reject(Error('blocked')))) }
    const preview = createPreview({ context: () => context, store: { sample: async () => ({ channels: [new Float32Array(9)], rate: 48000 }) }, report() {}, onState() {} })
    t.after(() => preview.stop())
    preview.select(1)
    await preview.play()
    await new Promise((resolve) => setTimeout(resolve))
    assert.deepEqual([context.sources.length, speakers(toEars(context))], [0, 0], 'it waits for the guard')
    settle()
    await new Promise((resolve) => setTimeout(resolve))
    assert.equal(context.sources.length, 1)
    assert.equal(speakers(toEars(context)), works ? 1 : 0)
    assert.equal(missing, works ? 0 : 1)
    preview.stop()
  }
  // Whoever switches the guard off hears previews again.
  const context = new Page()
  context.audioWorklet = { addModule: async () => { throw Error('blocked') } }
  toEars(context)
  await new Promise((resolve) => setTimeout(resolve))
  guardPreviews(false)
  assert.equal(speakers(toEars(context)), 1)
  guardPreviews(true)
  assert.equal(speakers(toEars(context)), 0)
})

test('absent audioWorklet or synchronous addModule throw clears ready without looping', async (t) => {
  t.mock.method(console, 'warn', () => {})
  evenPreviews(null)
  const speakers = (node) => ways(node).length
  const { earsReady } = await import('./to-ears.js')
  for (const setup of [() => {}, (ctx) => { ctx.audioWorklet = { addModule() { throw Error('sync') } } }]) {
    let missing = 0
    guardPreviews(true, () => {}, () => missing++)
    const context = new Page()
    setup(context)
    const preview = createPreview({ context: () => context, store: { sample: async () => ({ channels: [new Float32Array(9)], rate: 48000 }) }, report() {}, onState() {} })
    t.after(() => preview.stop())
    preview.select(1)
    await preview.play()
    await new Promise((resolve) => setTimeout(resolve, 10))
    assert.equal(earsReady(context), null)
    assert.equal(speakers(toEars(context)), 0)
    assert.equal(missing, 1)
    assert.equal(context.sources.length, 1)
    // With protection off, playback proceeds normally.
    guardPreviews(false)
    assert.equal(speakers(toEars(context)), 1)
    preview.stop()
  }
})

test('an output that was replaced before its guard came says nothing', async (t) => {
  t.after(() => guardPreviews(true, () => {}, () => {}))
  t.mock.method(console, 'warn', () => {})
  let missing = 0
  guardPreviews(true, () => {}, () => missing++)
  const first = new Page(), second = new Page()
  let closed
  first.audioWorklet = { addModule: () => new Promise((_, reject) => (closed = () => reject(Error('closed')))) }
  second.audioWorklet = { addModule: () => new Promise(() => {}) }
  toEars(first)
  toEars(second)
  closed()
  await new Promise((resolve) => setTimeout(resolve))
  assert.equal(missing, 0)
})

test('a preview that is far too loud fades out, and the next one is heard', async (t) => {
  let Guard
  Object.assign(globalThis, {
    sampleRate: 48000,
    AudioWorkletProcessor: class { port = { postMessage: (message) => this.tell(message) } },
    registerProcessor: (name, made) => (Guard = made),
  })
  await import('./guard-worklet.js')
  let guard
  globalThis.AudioWorkletNode = class extends Node {
    constructor() {
      super('guard')
      guard = new Guard()
      this.port = { postMessage: (data) => guard.port.onmessage({ data }) }
      guard.tell = (data) => this.port.onmessage({ data })
    }
  }
  t.after(() => delete globalThis.AudioWorkletNode)
  // The end of a second of sound, as the speakers get it.
  const hear = (value) => {
    const out = [new Float32Array(128), new Float32Array(128)]
    for (let i = 0; i < 375; i++) guard.process([[new Float32Array(128).fill(value), new Float32Array(128).fill(value)]], [out])
    return out[0].at(-1)
  }
  let told = 0
  guardPreviews(true, () => told++)
  const context = new Page()
  context.audioWorklet = { addModule: async () => {} }
  toEars(context)
  await new Promise((resolve) => setTimeout(resolve))
  const last = (node) => (node.to[0].node.kind === 'speakers' ? [node.kind, node.to.length] : last(node.to[0].node))
  assert.deepEqual(last(toEars(context)), ['guard', 1])
  assert.deepEqual([hear(100), hear(0.5), told], [0, 0, 1])
  toEars(context)
  assert.equal(hear(0.5), 0.5)
  guardPreviews(false)
  assert.equal(hear(100), 100)
})
