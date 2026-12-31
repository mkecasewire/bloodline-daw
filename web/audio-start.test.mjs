import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import { createAudio } from './audio.js'

const settled = () => new Promise((resolve) => setTimeout(resolve, 5))
const names = ['AudioContext', 'AudioWorkletNode', 'fetch', 'document']
const before = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name))
let messages, resumed, works

beforeEach(() => {
  messages = []
  resumed = 0
  works = true
  const stubs = {
    document: { hidden: false },
    fetch: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }),
    AudioContext: class extends EventTarget {
      sampleRate = 48000
      state = 'suspended'
      destination = {}
      audioWorklet = { addModule: async () => { if (!works) throw Error('no module') } }
      async resume() { resumed++ }
      createGain() { return { connect() {}, disconnect() {} } }
    },
    AudioWorkletNode: class {
      // The guard of the previews is a node of its own.
      constructor(_, name) { this.port = { postMessage: (message) => name === 'bloodline-engine' && messages.push(message.type) } }
      connect() {}
      disconnect() {}
    },
  }
  for (const name of names) Object.defineProperty(globalThis, name, { value: stubs[name], configurable: true, writable: true })
})
afterEach(() => names.forEach((name, i) => (before[i] ? Object.defineProperty(globalThis, name, before[i]) : delete globalThis[name])))

function audio(reports = []) {
  const plan = new Float64Array(20)
  plan[1] = 120
  plan[14] = 1
  return createAudio({
    store: {}, readPlan: () => plan, onState() {}, onSound() {}, onPreview() {}, onEngineError: assert.fail, report: (text) => reports.push(text),
  })
}

test('the engine has the song before the first gesture, and sound starts only with it', async () => {
  const it = audio()
  it.planChanged()
  await settled()
  assert.deepEqual([messages, resumed], [['plan'], 0])
  it.play(0)
  await settled()
  assert.deepEqual(messages, ['plan', 'play'])
  assert(resumed > 0)
})

test('an engine that does not start before a gesture is tried again by it, which reports the reason', async () => {
  works = false
  const reports = []
  const it = audio(reports)
  it.planChanged()
  await settled()
  assert.deepEqual(reports, [])
  it.gesture()
  await settled()
  assert.deepEqual(reports, ['A part of Bloodline could not be loaded. Check the connection and try again, or reload the page.'])
  works = true
  it.gesture()
  await settled()
  assert.deepEqual(messages, ['plan'])
})

test('a hundred recordings that come and go again do not stay in the engine', async (t) => {
  let time = 0
  t.mock.method(performance, 'now', () => time)
  const held = new Set()
  let most = 0
  AudioWorkletNode = class {
    connect() {}
    disconnect() {}
    port = {
      postMessage: ({ type, id }) => {
        if (type === 'begin') held.add(id)
        if (type === 'drop') held.delete(id)
        most = Math.max(most, held.size)
        if (type === 'begin' || type === 'write') queueMicrotask(() => this.port.onmessage({ data: { type: 'answer', ok: true } }))
      },
    }
  }
  // A whole plan whose only sample is that of an instrument.
  let sample = 0
  const readPlan = () => Float64Array.from({ length: 21 }, (_, i) => ({ 1: 120, 11: 1, 14: 1, 20: sample })[i] ?? 0)
  const store = { sample: async () => ({ rate: 48000, channels: [new Float32Array(100)] }) }
  const it = createAudio({ store, readPlan, onState() {}, onSound() {}, onPreview() {}, onEngineError: assert.fail, report: assert.fail })
  for (sample = 1; sample <= 100; sample++) {
    time += 20_000
    it.planChanged()
    await settled()
    assert(held.has(sample))
  }
  // Undo soon after a change finds the one from before still there.
  assert.equal(most, 3)
  assert.deepEqual([...held], [98, 99, 100])
  sample = 1
  time += 1000
  it.planChanged()
  await settled()
  assert(held.has(1))
})
