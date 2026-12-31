import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { Worker as Thread } from 'node:worker_threads'
import { unmix } from './unmix.js'

// The browser's worker in its own thread, with real transfers and the built wasm.
const adapter = new URL('data:text/javascript,' + encodeURIComponent(`
  import { parentPort, workerData } from 'node:worker_threads'
  import { readFile } from 'node:fs/promises'
  globalThis.fetch = async () => new Response(await readFile(new URL('../dist/unmix.wasm', workerData)))
  globalThis.postMessage = (data, transfers) => parentPort.postMessage(data, transfers)
  await import(workerData)
  parentPort.on('message', (data) => globalThis.onmessage({ data }))
`))
let started = 0
const active = new Set()
globalThis.Worker = class extends Thread {
  constructor(url) {
    super(adapter, { workerData: url.href })
    started++
    active.add(this)
    this.on('message', (data) => this.onmessage?.({ data }))
    this.on('error', (error) => this.onerror?.(error))
  }
  terminate() {
    active.delete(this)
    return super.terminate()
  }
}
afterEach(() => assert.equal(active.size, 0, 'The worker must be gone after each job'))

const PLANE = 801 * 1025
const rate = 48000
const tone = (hz) => Float32Array.from({ length: 9 * rate + 5 }, (_, i) => 0.4 * Math.sin(2 * Math.PI * hz * i / rate))
/** A model that gives everything to the voice. */
const allVoice = () => new Float32Array(16 * PLANE).fill(1, 6 * PLANE, 8 * PLANE)

test('pieces go to the model one after another, and its answers become four parts of the same length', async () => {
  const channels = [tone(440), tone(660)]
  const seen = []
  let running = 0
  let pieces = 0
  const parts = await unmix({ rate, channels }, async (mel, spectrum) => {
    assert.equal(++running, 1)
    assert.deepEqual([mel.length, spectrum.length], [800 * 128, 4 * PLANE])
    await new Promise((resolve) => setTimeout(resolve, 5))
    running--
    pieces++
    return allVoice()
  }, (part) => seen.push(part))
  assert.equal(pieces, 4)
  assert.deepEqual(seen, [0, 0.25, 0.5, 0.75, 1])
  assert.equal(parts.length, 4)
  for (const part of parts) assert.deepEqual([part.rate, ...part.channels.map((c) => c.length)], [rate, channels[0].length, channels[0].length])
  for (const [side, song] of channels.entries()) {
    assert.ok(song.every((x, i) => Math.abs(parts.reduce((sum, part) => sum + part.channels[side][i], 0) - x) < 1e-6))
    const voice = parts[2].channels[side].subarray(4800, -4800)
    assert.ok(voice.every((x, i) => Math.abs(x - song[4800 + i]) < 3e-5))
  }
})

test('stopping while the model works ends at once, and what the model throws comes out', async () => {
  const stop = new AbortController()
  const before = started
  const job = unmix({ rate, channels: [tone(440)] }, () => {
    stop.abort()
    return new Promise(() => {})
  }, undefined, stop.signal)
  await assert.rejects(job, { name: 'AbortError' })
  await assert.rejects(unmix({ rate, channels: [tone(440)] }, async () => { throw Error('memory') }), { message: 'memory' })
  await assert.rejects(unmix({ rate, channels: [tone(440)] }, async () => new Float32Array(3)), /cannot be used/)
  assert.equal(started, before + 3)
  await assert.rejects(unmix({ rate: 7000, channels: [tone(440)] }, allVoice), RangeError)
  assert.equal(started, before + 3)
})
