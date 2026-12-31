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
    },
    AudioWorkletNode: class {
      port = { postMessage: (message) => messages.push(message.type) }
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
  assert.deepEqual(reports, ['no module'])
  works = true
  it.gesture()
  await settled()
  assert.deepEqual(messages, ['plan'])
})
