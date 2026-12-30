import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { afterEach, test } from 'node:test'
import { Worker as Thread } from 'node:worker_threads'
import { collection } from './effects/collection.js'
import { processClip } from './effects/worker.js'

// Supply the browser worker API while compiling and rendering the shipped bytes on separate threads.
const bridge = new URL('data:text/javascript,' + encodeURIComponent(`
  import { parentPort, workerData } from 'node:worker_threads'
  globalThis.postMessage = (message, transfers) => parentPort.postMessage(message, transfers)
  await import(workerData)
  parentPort.on('message', data => {
    if (data.hang) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0)
    globalThis.onmessage({ data })
  })
`))
const active = new Set()
class Worker extends Thread {
  constructor(url) {
    assert.equal(url.href, new URL('./effects/daisy.js', import.meta.url).href)
    super(bridge, { workerData: url.href })
    active.add(this)
    this.on('message', data => this.onmessage?.({ data }))
    this.on('error', error => this.onerror?.(error))
  }
  terminate() {
    active.delete(this)
    return super.terminate()
  }
}

const original = { fetch: globalThis.fetch, Worker: globalThis.Worker }
afterEach(() => {
  Object.assign(globalThis, original)
  const leaked = active.size
  for (const thread of active) thread.terminate()
  assert.equal(leaked, 0)
})

function job(effect, rate = 48000) {
  globalThis.Worker = Worker
  globalThis.fetch = async url => new Response(await readFile(url))
  const input = new Float32Array(300).fill(0.01)
  input[0] = NaN // Outside the trim. Only the audible part goes through the effect.
  input[3] = 0.25
  const values = collection[effect].settings.map(s => s.default)
  return { rate, channels: [input, input.slice()], offset: 3 / rate, dur: 257 / rate, settings: { effect, values } }
}

test('all five checked effects run on the trimmed copy, including the final partial block', async () => {
  assert.deepEqual(collection.map(e => e.id), ['tremolo', 'autowah', 'soap', 'resonator', 'dcblock'])
  for (const effect of collection.keys()) {
    const input = job(effect)
    const original = structuredClone(input)
    const output = await processClip(input)
    const [left, right] = output.channels
    assert.equal(output.offset, 0)
    assert.equal(output.dur, input.dur)
    assert.equal(left.length, 257)
    assert.ok(left.every(Number.isFinite) && left.some(value => value !== 0))
    assert.notDeepEqual(left, original.channels[0].slice(3, 260))
    assert.deepEqual(left, right)
    assert.deepEqual(input, original)
  }
})

test('the tremolo depth changes the result on mono audio at another sample rate', async () => {
  const input = job(0, 44100)
  input.channels.pop()
  input.settings.values[1] = 0
  const dry = await processClip(input)
  assert.deepEqual(dry.channels, [input.channels[0].slice(3, 260)])
  input.settings.values[1] = 1
  assert.notDeepEqual((await processClip(input)).channels, dry.channels)
})

test('a changed module or invalid settings cannot be applied', async () => {
  const input = job(2)
  globalThis.fetch = async () => new Response(new Uint8Array(collection[2].bytes))
  await assert.rejects(processClip(input), /SHA-256/)
  input.settings.values[2] = 0.5
  await assert.rejects(processClip(input), /0 or 1/)
  input.settings.effect = 42
  await assert.rejects(processClip(input), /Unknown web effect/)
  const bad = job(0)
  bad.settings.values[0] = NaN
  await assert.rejects(processClip(bad), /out of range/)
  const loud = job(4)
  loud.channels[1][200] = 100
  await assert.rejects(processClip(loud), /unsafe audio/)
})

test('a hung render is terminated without modifying the original', async () => {
  const input = job(4)
  const before = structuredClone(input.channels)
  let rendering = false
  globalThis.Worker = class extends Worker {
    postMessage(message) {
      if (!message.module) return super.postMessage(message)
      rendering = true
      super.postMessage({ ...message, hang: true })
    }
  }
  await assert.rejects(processClip(input), /stopped responding/)
  assert.ok(rendering)
  assert.deepEqual(input.channels, before)
})
