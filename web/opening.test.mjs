// Run after `node tools/build.mjs engine`: node --test web/opening.test.mjs
// Play starts as soon as the beginning of the song is there, and the rest of long recordings follows.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { convertStart, createAudio } from './audio.js'
import { crcUpdate, packProject, unpackProject } from './bundle.js'
import { compressAndVerify, decodeFlacSample, idleUnless } from './flac-storage.js'
import { CHUNK, instantiate } from './wasm.js'
import { sampleAtRate } from './wav.js'

const engine = instantiate(new WebAssembly.Module(await readFile(new URL('../dist/engine.wasm', import.meta.url))))
const RATE = 48000
const saved = {}
const settled = () => new Promise((resolve) => setTimeout(resolve, 5))
const takes = [1, 2, 3, 4, 5, 6]
const SECONDS = 90
/** A whole plan in which each sample is heard once, from its start on. */
const plan = (clips) => Float64Array.from([2, 120, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, clips.length, 0, 0, 0, 0, ...clips.flatMap(([sample, start, seconds]) => [0, sample, start, 0, seconds, 1, 0, 0, 1]), 0])

let port
before(() => {
  for (const name of ['document', 'AudioContext', 'AudioWorkletNode', 'fetch', 'Worker']) saved[name] = globalThis[name]
  globalThis.document = { hidden: false }
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })
  globalThis.AudioContext = class {
    sampleRate = RATE
    state = 'running'
    destination = {}
    audioWorklet = { addModule: async () => {} }
    addEventListener() {}
    async resume() {}
    createGain() { return { connect() {}, disconnect() {} } }
  }
  // The guard of the previews has a port of its own.
  globalThis.AudioWorkletNode = class {
    constructor(_, name) { if (name === 'bloodline-engine') port = this.port }
    // Every write waits here until the test lets it arrive.
    port = { writes: [], arrived: [], postMessage(message) {
      if (message.type === 'begin') queueMicrotask(() => this.onmessage({ data: { type: 'answer', ok: true } }))
      if (message.type === 'write') this.writes.push(message)
      if (message.type === 'play') this.seq = message.seq
    } }
    connect() {}
    disconnect() {}
  }
  globalThis.Worker = class {
    async postMessage({ sample, rate }) {
      this.onmessage({ data: { ok: true, sample: await sampleAtRate(engine, sample, rate) } })
    }
    terminate() {}
  }
})
after(() => Object.assign(globalThis, saved))

/** An app with long recordings that are all heard from the start. The first frame of a chunk says which one it is. */
async function open() {
  const it = { reports: [], reads: [] }
  const frames = SECONDS * RATE
  const chunk = (from, count) => Float32Array.from({ length: count }, (_, i) => (from + i) % CHUNK ? 0 : (from + i) / CHUNK)
  it.audio = createAudio({
    store: {
      async sample(id) {
        it.reads.push([id, 'whole'])
        return { rate: RATE, channels: [chunk(0, frames)] }
      },
      async samplePart(id, from, to, block) {
        const at = Math.floor(from * RATE / block) * block, end = Math.min(frames, Math.ceil(to * RATE / block) * block)
        it.reads.push([id, 'part'])
        return { rate: RATE, frames, at, channels: [chunk(at, end - at)] }
      },
    },
    readPlan: () => plan(takes.map((id) => [id, 0, SECONDS])),
    onState() {}, onSound() {}, onEngineError: (error) => { throw error },
    report: (text) => it.reports.push(text),
  })
  it.audio.gesture()
  it.audio.planChanged()
  await settled()
  /** Lets writes arrive until `done` or until none is left. */
  it.arrive = async (done = () => false) => {
    while (!done()) {
      if (!port.writes.length) await settled()
      if (!port.writes.length) return
      port.arrived.push(port.writes.shift())
      port.onmessage({ data: { type: 'answer', ok: true } })
      await null
      await null
    }
  }
  it.at = (position) => port.onmessage({ data: { seq: port.seq, position, made: position, playing: true } })
  return it
}

test('Play waits for the first ten seconds of every recording, not for the last one whole, and all of it follows once', async () => {
  const { audio, arrive, reports, reads } = await open()
  assert.equal(audio.loading(0).length, takes.length)
  await arrive(() => !audio.loading(0).length)
  assert.deepEqual(audio.loading(0), [])
  const has = (id, second) => port.arrived.some((x) => x.id === id && x.at === Math.floor(second * RATE / CHUNK) * CHUNK)
  for (const id of takes) for (let second = 0; second < 10; second++) assert(has(id, second), `${id} is silent at ${second} s`)
  assert(!takes.some((id) => has(id, 60)), 'the end of a recording held Play up')
  // Another place is not ready yet.
  assert.equal(audio.loading(60).length, takes.length)
  await arrive()
  assert.deepEqual([audio.arriving(), audio.loading(60), reports], [false, [], []])
  const every = takes.flatMap((id) => Array.from({ length: Math.ceil(SECONDS * RATE / CHUNK) }, (_, i) => `${id}:${i * CHUNK}`))
  assert.deepEqual(port.arrived.map((x) => `${x.id}:${x.at}`).sort(), every.sort())
  assert(port.arrived.every(({ at, parts: [data] }) => data[0] === at / CHUNK), 'a part lies at the wrong place')
  assert.deepEqual(takes.map((id) => reads.filter(([x]) => x === id).map(([, what]) => what)), takes.map(() => ['part', 'whole']))
})

test('a recording that the song reaches before it is there is said once, and one that is a moment late is not', async () => {
  const { audio, arrive, reports, at } = await open()
  await arrive(() => !audio.loading(0).length)
  audio.play(0)
  await settled()
  for (const position of [0.3, 0.6, 5, 9]) at(position)
  assert.deepEqual(reports, [])
  at(70)
  assert.deepEqual(reports, [])
  for (const position of [70.3, 70.6, 71]) at(position)
  assert.deepEqual(reports, ['Some recordings are still loading, so you do not hear them yet.'])
  await arrive()
  at(80)
  at(80.3)
  assert.equal(reports.length, 1)
})

const noise = (frames, sides = 1) => ({ rate: RATE, channels: Array.from({ length: sides }, (_, side) => Float32Array.from({ length: frames }, (_, i) => ((i * 7919 + side * 31) % 20011 - 10000) / 32768)) })

test('the start of a recording sounds the same at another rate as in the whole recording', async () => {
  const sample = noise(8 * RATE, 2)
  const whole = (await sampleAtRate(engine, sample, 44100)).channels
  const part = { rate: RATE, frames: 8 * RATE, at: 0, channels: sample.channels.map((data) => data.slice(0, 3.5 * RATE)) }
  const start = await convertStart(part, 44100, 3)
  assert.equal(start.frames, whole[0].length)
  const [{ length }] = start.channels
  assert(length > 2.5 * 44100 && length % CHUNK === 0)
  start.channels.forEach((data, side) => assert.deepEqual(data, whole[side].slice(0, length)))
  assert.equal(await convertStart({ ...part, at: CHUNK }, 44100, 3), undefined)
})

test('a part of a FLAC recording is the same as in the whole one', () => {
  for (const sides of [1, 2]) {
    const sample = noise(3 * RATE + 77, sides)
    const record = compressAndVerify(engine, sample)
    for (const [at, count] of [[0, CHUNK], [2 * CHUNK, 3 * CHUNK], [8 * CHUNK, 3 * RATE + 77 - 8 * CHUNK]]) {
      for (const kept of [record, { ...record, frameSizes: undefined }]) {
        const got = decodeFlacSample(engine, { ...kept, part: { at, count } })
        assert.deepEqual([got.frames, got.at], [3 * RATE + 77, at])
        got.channels.forEach((data, side) => assert.deepEqual(data, sample.channels[side].slice(at, at + count)))
      }
    }
  }
})

test('opening a file reads its recordings once, and a damaged one is still refused', async () => {
  const samples = new Map([[1, noise(3 * 1024 * 1024 + 5)], [2, noise(1024 * 1024 + 1, 2)]])
  const file = await packProject(new TextEncoder().encode('{}'), samples)
  function counted(bytes) {
    const blob = new Blob([bytes])
    return { size: blob.size, read: 0, slice(from, to) { this.read += to - from; return blob.slice(from, to) } }
  }
  const bytes = new Uint8Array(await file.arrayBuffer())
  const whole = counted(bytes)
  const got = await unpackProject(whole)
  for (const [id, { channels }] of samples) assert.deepEqual(got.samples.get(id).channels, channels)
  assert(whole.read < 1.1 * bytes.length, `read ${whole.read} of ${bytes.length} bytes`)
  bytes[bytes.length >> 1] ^= 1
  await assert.rejects(unpackProject(counted(bytes)), /failed its checksum/)
})

test('a checksum does not depend on where its bytes lie or how they are divided', () => {
  const bytes = Uint8Array.from({ length: 200 }, (_, i) => i * 73)
  // The check value that the ZIP format gives for CRC-32.
  assert.equal((crcUpdate(0xffffffff, new TextEncoder().encode('123456789')) ^ 0xffffffff) >>> 0, 0xcbf43926)
  let one = 0xffffffff
  for (const byte of bytes) one = crcUpdate(one, Uint8Array.of(byte))
  for (let shift = 0; shift < 9; shift++) for (const cut of [0, 1, 7, 8, 100]) {
    const moved = new Uint8Array(200 + shift)
    moved.set(bytes, shift)
    const all = moved.subarray(shift)
    assert.equal(crcUpdate(crcUpdate(0xffffffff, all.subarray(0, cut)), all.subarray(cut)) | 0, one | 0)
  }
})

test('work that can wait does not start before the song has loaded', async () => {
  let busy = true, runs = 0
  const looks = []
  const idle = idleUnless(() => busy, (run) => { run(); return () => {} }, (look) => looks.push(look))
  idle(() => runs++)
  looks.shift()()
  assert.equal(runs, 0)
  busy = false
  looks.shift()()
  assert.deepEqual([runs, looks.length], [1, 0])
  busy = true
  idle(() => runs++)()
  looks.shift()()
  assert.deepEqual([runs, looks.length], [1, 0])
})
