// The instruments of blood-sound come in a file of their own, only for songs that have one. Needs dist/engine.wasm and dist/families.wasm.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { createAudio, loadEngine } from './audio.js'
import { Engine } from './engine.js'
import { heatFamilies, withFamilies } from './families.js'
import { stepWork } from '../tools/family_steps.mjs'
import { renderMix } from './wav.js'

const RATE = 48000
const BLOCK = 128
const ORGANS = 148
const DRUM_KITS = 149
const files = { 'engine.wasm': await readFile(new URL('../dist/engine.wasm', import.meta.url)), 'families.wasm': await readFile(new URL('../dist/families.wasm', import.meta.url)) }
const bytes = ({ buffer, byteOffset, length }) => buffer.slice(byteOffset, byteOffset + length)
const both = withFamilies(bytes(files['engine.wasm']), bytes(files['families.wasm']))
const settle = (done) => new Promise((resolve, reject) => {
  const end = Date.now() + 20000
  const look = () => done() ? resolve() : Date.now() > end ? reject(Error('It took too long')) : setTimeout(look, 5)
  look()
})

const posted = []
let Player
globalThis.sampleRate = RATE
globalThis.currentFrame = 0
globalThis.AudioWorkletProcessor = class {
  port = { postMessage: (message) => posted.push(message) }
}
globalThis.registerProcessor = (name, type) => { Player = type }
await import('./worklet.js')

/** Four seconds of sample 5 on the right side and, with `settings` of an organ or `kind`, a note on the left every half second. */
function song(settings, kind = ORGANS) {
  const head = [2, 120, 4, 0, 0, 0, 0, 1, 2, settings ? 1 : 0, settings?.length ?? 0, 0, 0, 1, 1, 1, settings ? 8 : 0, 0, 0, 0]
  return Float64Array.from([
    ...head, 1, 1, -1, 1, 0, 2, 2, 1, 1, 1, 0, 2,
    ...(settings ? [10, 0, 1, kind, settings.length, 0, ...settings] : []),
    1, 5, 0, 0, 4, 1, 0, 0, 1,
    settings ? 8 : 0, 0, ...(settings ? Array.from({ length: 8 }, (_, i) => [i / 2, i / 2 + 0.4, 60, 0.8]).flat() : []),
  ])
}

// How many settings the organs have grows with new ones.
const ORGAN = Array.from({ length: 64 }, (_, i) => [0, 0.5, ...Array(i).fill(0)])
  .find((settings) => new Engine(new WebAssembly.Module(both), RATE).plan(song(settings)) === 0)

const loudest = (data) => data.reduce((most, x) => Math.max(most, Math.abs(x)), 0)
const sample = new Float32Array(4 * RATE).fill(0.25)

test('a song that plays goes on while its first instrument of blood-sound loads, which then sounds too', async () => {
  const player = new Player({ processorOptions: { wasm: files['engine.wasm'] } })
  const send = (data) => player.port.onmessage({ data })
  const render = (blocks) => {
    const sides = [0, 1].map(() => new Float32Array(blocks * BLOCK))
    for (let i = 0; i < blocks; i++) {
      const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)]
      player.process([[]], [out])
      sides.forEach((side, k) => side.set(out[k], i * BLOCK))
    }
    return sides
  }
  send({ type: 'begin', id: 5, channels: 1, frames: sample.length })
  send({ type: 'write', id: 5, at: 0, parts: [sample] })
  send({ type: 'plan', words: song() })
  send({ type: 'play', at: 0, seq: 1 })
  const level = render(100)[1].at(-1)
  assert.ok(level > 0.2)
  send({ type: 'plan', words: song(ORGAN) })
  const [organ, rest] = render(200)
  assert.equal(loudest(organ), 0)
  assert.ok(rest.every((x) => Math.abs(x - level) < 1e-6), 'the other track has no gap')
  send({ type: 'families', wasm: files['families.wasm'] })
  await settle(() => posted.some(({ type }) => type === 'families'))
  assert.deepEqual(posted.filter(({ type }) => type === 'families' || type === 'refused' || type === 'failed'), [{ type: 'families' }])
  send({ type: 'plan', words: song(ORGAN) })
  const [heard, still] = render(200)
  assert.ok(loudest(heard) > 0.01)
  assert.ok(still.every((x) => Math.abs(x - level) < 1e-6), 'the other track has no gap')
})

// Counted in instructions, which are the same on every computer. Seven million take about half a millisecond, and a block lasts 2.7.
test('no step that prepares one of the 64 instruments while a song plays is long, at any rate of the sound card', () => {
  for (const rate of [44100, RATE, 96000]) {
    const rows = stepWork(files['families.wasm'], rate)
    assert.equal(rows.length, 64)
    assert.deepEqual(rows.map(({ kind, index, steps }) => [kind, index, Math.max(...steps)]).filter(([, , most]) => most > 7e6), [], `at ${rate} Hz`)
  }
})

test('all instruments run once beside the audio thread', () => {
  assert.equal(heatFamilies(new WebAssembly.Module(files['families.wasm']), RATE), 64)
})

test('an ordinary export requires the instruments and is the same each time', async () => {
  const silent = new Engine(new WebAssembly.Module(files['engine.wasm']), RATE)
  assert.throws(() => silent.plan(song(ORGAN)), /not been loaded/)
  assert.equal(silent.plan(song()), 0)
  const mixes = []
  for (let i = 0; i < 2; i++) {
    const engine = new Engine(new WebAssembly.Module(both), RATE)
    engine.begin(5, 1, sample.length)
    const { blocks } = await renderMix(engine, song(ORGAN), RATE, { startSec: 0, endSec: 1, ringOut: false })
    mixes.push(blocks.map(([left]) => left.slice()))
  }
  assert.ok(Math.max(...mixes[0].map(loudest)) > 0.01)
  assert.deepEqual(mixes[0], mixes[1])
})

test('an export can leave a missing instrument silent only with permission for that job', async (t) => {
  const { exportEngine, loadEngine } = await import('./audio.js?no-network')
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.pathname.endsWith('families.wasm')) throw Error('offline')
    return new Response(files['engine.wasm'])
  })
  const plan = song(ORGAN)
  await assert.rejects(exportEngine(plan, () => false), { name: 'AbortError' })
  const wasm = await exportEngine(plan, ids => {
    assert.deepEqual(ids, [1])
    return true
  })
  const engine = new Engine(await WebAssembly.compile(wasm), RATE)
  assert.equal(engine.plan(plan), 0)
  await assert.rejects(loadEngine(plan), /Reconnect/)
  const core = new Engine(await WebAssembly.compile(await loadEngine(song())), RATE)
  assert.throws(() => core.plan(plan), /not been loaded/)
})

test('the drum kits come in the same file', async () => {
  // The electronic kit, whose drum on key 60 is a bongo.
  const kit = [3, 0.5, 0.8, 0, 0.8, 0, 0.8, 0, 0.8, 0, 0.8, 0, 0, 0.5, 1, 1]
  const engine = new Engine(new WebAssembly.Module(files['engine.wasm']), RATE)
  assert.throws(() => engine.plan(song(kit, DRUM_KITS)), /not been loaded/)
  engine.join(new WebAssembly.Module(files['families.wasm']))
  engine.begin(5, 1, sample.length)
  const { blocks } = await renderMix(engine, song(kit, DRUM_KITS), RATE, { startSec: 0, endSec: 1, ringOut: false })
  assert.ok(Math.max(...blocks.map(([left]) => loudest(left))) > 0.01)
})

test('an interrupted instrument download releases Play and resumes without an edit on reconnect', async (t) => {
  const asked = []
  const sent = []
  const notices = []
  const events = new EventTarget()
  let interrupted = false
  let arrive
  let port
  let heater
  const stubs = {
    Worker: class {
      constructor(url) { if (url.pathname.endsWith('/families-worker.js')) heater = this }
      postMessage() {}
    },
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    document: { hidden: false },
    fetch: async (url) => {
      const name = new URL(url).pathname.split('/').pop()
      asked.push(name)
      if (name === 'families.wasm') {
        await new Promise((resolve) => (arrive = resolve))
        if (!interrupted) {
          interrupted = true
          throw Error('connection lost')
        }
      }
      return { ok: true, arrayBuffer: async () => bytes(files[name]) }
    },
    AudioContext: class extends EventTarget {
      sampleRate = RATE
      state = 'running'
      destination = {}
      audioWorklet = { addModule: async () => {} }
      async resume() {}
      createGain() { return { connect() {}, disconnect() {} } }
    },
    AudioWorkletNode: class {
      constructor(_, name) {
        this.port = { postMessage: (message) => {
          if (name === 'bloodline-engine') sent.push(message.type)
          if (message.type === 'begin' || message.type === 'write') queueMicrotask(() => this.port.onmessage({ data: { type: 'answer', ok: true } }))
        } }
        if (name === 'bloodline-engine') port = this.port
      }
      connect() {}
      disconnect() {}
    },
  }
  for (const [name, value] of Object.entries(stubs)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
    t.after(() => before ? Object.defineProperty(globalThis, name, before) : delete globalThis[name])
  }
  let plan = song()
  const audio = createAudio({
    store: { sample: async () => ({ rate: RATE, channels: [sample] }) }, readPlan: () => plan.slice(),
    onState() {}, onSound() {}, onPreview() {}, onLoading() {}, onMissingFamilies: ids => notices.push(ids), onEngineError: assert.fail, report: assert.fail,
  })
  const named = () => audio.loading(0).filter(({ key }) => key === 'families')
  audio.planChanged()
  await settle(() => sent.includes('plan'))
  const plain = await loadEngine(plan)
  assert.equal(plain.byteLength, files['engine.wasm'].length)
  assert.deepEqual([asked, named()], [['engine.wasm'], []])

  plan = song(ORGAN)
  audio.planChanged()
  await settle(() => arrive)
  assert.equal(named().length, 1)
  arrive()
  await settle(() => notices.length)
  assert.deepEqual(notices, [[1]])
  assert.equal(named().length, 0)
  arrive = undefined
  events.dispatchEvent(new Event('online'))
  await settle(() => arrive)
  let whole
  const render = loadEngine(plan).then((got) => (whole = got))
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(whole, undefined, 'an export waits')
  const plans = sent.filter((type) => type === 'plan').length
  port.onmessage({ data: { type: 'state', seq: 0, position: 0, made: 0, playing: true, peaks: new Float32Array(2) } })
  arrive()
  await settle(() => heater)
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.ok(!sent.includes('families'), 'while a song plays the instruments run beside the audio thread first')
  heater.onmessage({ data: 'done' })
  await settle(() => sent.includes('families'))
  assert.equal(named().length, 0, 'a retry does not block Play')
  port.onmessage({ data: { type: 'families' } })
  await settle(() => sent.filter((type) => type === 'plan').length > plans)
  assert.equal(named().length, 0)
  await render
  assert.ok(new Engine(await WebAssembly.compile(whole), RATE).families)
  assert.deepEqual(notices, [[1], []])
  assert.deepEqual(asked, ['engine.wasm', 'families.wasm', 'families.wasm'])
})

test('the other module answers anything that is asked, and a removed instrument gives its memory back', () => {
  const other = new WebAssembly.Instance(new WebAssembly.Module(files['families.wasm']), {}).exports
  other.__wasm_call_ctors()
  const handle = (kind, rate) => new BigInt64Array(Float64Array.of(other.family_ask(0n, 100, kind, rate, 0)).buffer)[0]
  const hostile = [0, 1, -1, 0.5, 60, 142, 148, 4096, 4097, 65536, 2 ** 32, 1e9, 1e308, -1e308, 5e-324, NaN, Infinity, -Infinity]
  for (const kind of hostile) for (const rate of hostile) other.family_ask(handle(kind, rate), 101, 0, 0, 0)
  const organ = handle(ORGANS, RATE)
  assert.notEqual(organ, 0n)
  for (const from of [0n, -1n, 1n, organ]) {
    for (const what of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 102, 103, 104, 2 ** 32 - 1]) {
      for (const a of hostile) for (const b of hostile) other.family_ask(from, what, a, b, b)
    }
  }
  assert.equal(other.family_ask(organ, 101, 0, 0, 0), 1)
  assert.equal(other.family_ask(organ, 101, 0, 0, 0), 0)

  const engine = new Engine(new WebAssembly.Module(files['engine.wasm']), RATE)
  engine.x.families.set(engine.x.families.length - 1, other.family_ask)
  engine.families = true
  const turn = () => {
    for (const words of [song(ORGAN), song()]) {
      assert.equal(engine.plan(words), 0)
      for (let i = 0; i < 100; i++) engine.render(BLOCK)
    }
  }
  for (let i = 0; i < 5; i++) turn()
  const room = other.memory.buffer.byteLength
  for (let i = 0; i < 200; i++) turn()
  assert.equal(other.memory.buffer.byteLength, room)
})
