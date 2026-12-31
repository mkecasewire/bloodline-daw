import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { Worker as Thread } from 'node:worker_threads'
import { drums, harmony, melody, separate } from './listen.js'

// Run the browser worker in its own thread, with real transfers and the built wasm.
const adapter = new URL('data:text/javascript,' + encodeURIComponent(`
  import { parentPort, workerData } from 'node:worker_threads'
  import { readFile } from 'node:fs/promises'
  globalThis.fetch = async (url) => {
    if (url.href !== new URL('./listen.wasm', workerData).href) throw Error('Unexpected fetch ' + url)
    return new Response(await readFile(new URL('../dist/listen.wasm', workerData)))
  }
  globalThis.postMessage = (data, transfers) => parentPort.postMessage(data, transfers)
  await import(workerData)
  parentPort.on('message', (data) => globalThis.onmessage({ data }))
`))

const active = new Set()
globalThis.Worker = class extends Thread {
  constructor(url) {
    super(adapter, { workerData: url.href })
    active.add(this)
    this.on('message', (data) => this.onmessage?.({ data }))
    this.on('error', (error) => this.onerror?.(error))
  }
  terminate() {
    active.delete(this)
    return super.terminate()
  }
}
afterEach(() => {
  const count = active.size
  for (const worker of active) worker.terminate()
  assert.equal(count, 0, 'The worker must be released after each job')
})

const rate = 16000
const audio = (...channels) => ({ rate, channels })
const signal = (frames, sample) => Float32Array.from({ length: frames }, (_, i) => sample(i / rate, i))
const sine = (hz, t) => Math.sin(2 * Math.PI * hz * t)

async function run(job) {
  const seen = []
  const result = await job((fraction) => seen.push(fraction))
  assert.ok(seen.every((n, i) => n >= (seen[i - 1] ?? 0) && n <= 1))
  assert.equal(seen.at(-1), 1)
  return result
}

test('harmony identifies a held C major chord and reports its span in seconds', async () => {
  const notes = [261.63, 329.63, 392]
  const chord = signal(2 * rate, (t) => notes.reduce((sum, hz) => sum + 0.2 * sine(hz, t), 0))
  const { key, runnerUp, chords } = await run((progress) => harmony(audio(chord), progress))
  assert.deepEqual(key.slice(0, 2), [0, 0])
  assert.ok(key[2] > 0 && key[2] <= 1)
  assert.notDeepEqual(runnerUp.slice(0, 2), key.slice(0, 2))
  assert.ok(runnerUp[2] >= 0 && runnerUp[2] <= key[2])
  assert.deepEqual(chords, [[0, 2, 0, 0]])
})

test('melody follows a detuned A4 even with opposite stereo polarity', async () => {
  const tone = signal(rate, (t) => t < 0.2 || t >= 0.8 ? 0 : sine(445, t))
  const notes = await run((progress) => melody(audio(tone, tone.map((x) => -x)), progress))
  assert.equal(notes.length, 1)
  const [start, length, pitch, velocity, cents] = notes[0]
  assert.ok(Math.abs(start - 0.2) < 0.05 && Math.abs(length - 0.6) < 0.06)
  assert.equal(pitch, 69)
  assert.ok(velocity > 0 && velocity <= 127)
  assert.ok(Math.abs(cents - 1200 * Math.log2(445 / 440)) < 5)
})

test('drums places a bass attack off the grid', async () => {
  const kick = signal(rate, (t) => t < 0.31 ? 0 : Math.exp(-45 * (t - 0.31)) * sine(85, t - 0.31))
  const hits = await run((progress) => drums(audio(kick), progress))
  assert.equal(hits.length, 1)
  const [time, kind, strength] = hits[0]
  assert.ok(Math.abs(time - 0.31) < 0.01)
  assert.equal(kind, 0)
  assert.ok(strength > 0 && strength <= 1)
})

async function split(method, ...channels) {
  const original = structuredClone(channels)
  const parts = await run((progress) => separate(audio(...channels), method, progress))
  assert.deepEqual(channels, original)
  assert.equal(parts.length, method === 'four' ? 4 : method === 'hits' ? 3 : 2)
  for (const part of parts) {
    assert.equal(part.rate, rate)
    assert.equal(part.channels.length, channels.length)
    for (const samples of part.channels) assert.equal(samples.length, channels[0].length)
  }
  for (const [c, input] of channels.entries()) {
    const sum = new Float32Array(input.length)
    for (const part of parts) part.channels[c].forEach((x, i) => { sum[i] += x })
    assert.ok(sum.every((x, i) => Math.abs(x - input[i]) < 1e-6), 'Parts must add back to the source')
  }
  return parts.map((p) => p.channels[0])
}

test('hits separates a click from a steady tone across piece boundaries', async () => {
  const tone = signal(3 * rate + 7, (t) => 0.25 * sine(375, t))
  tone[rate] += 1
  const [hits, tones] = await split('hits', tone)
  assert.ok(hits[rate] > 0.7)
  assert.ok(tones[2 * rate + 10] > 0.2)
})

test('centre keeps shared sound apart from the stereo difference', async () => {
  // Fade both tones to zero to avoid broadband clicks at the ends.
  const tone = (hz) => signal(2 * rate, (t) => 0.4 * sine(hz, t) * sine(0.25, t) ** 2)
  const mid = tone(250)
  const side = tone(750)
  const [centre] = await split('centre', mid.map((x, i) => x + side[i]), mid.map((x, i) => x - side[i]))
  assert.ok(centre.every((x, i) => Math.abs(x - mid[i]) < 0.01))
})

test('repeat separates a one-off high tone from a repeated bass pulse', async () => {
  const loop = signal(3 * rate, (t) => t % 0.5 < 0.2 ? 0.5 * sine(125, t) : 0)
  const voice = signal(3 * rate, (t) => t > 1 && t < 1.4 ? 0.4 * sine(750, t) : 0)
  const [backing] = await split('repeat', loop.map((x, i) => x + voice[i]))
  const error = backing.reduce((sum, x, i) => sum + (x - loop[i]) ** 2, 0)
  assert.ok(error < 0.25 * voice.reduce((sum, x) => sum + x * x, 0))
})

test('one frame is valid, but empty, unequal and non-finite audio is refused', async () => {
  const tiny = audio(Float32Array.of(0.1))
  const quiet = await harmony(tiny)
  assert.equal(quiet.key, null)
  assert.equal(quiet.runnerUp, null)
  assert.deepEqual(await melody(tiny), [])
  assert.deepEqual(await drums(tiny), [])
  await split('hits', ...tiny.channels)
  await assert.rejects(separate(tiny, 'centre'))
  await assert.rejects(drums(audio(new Float32Array(0))))
  await assert.rejects(harmony(audio(Float32Array.of(1), Float32Array.of(1, 2))))
  await assert.rejects(melody(audio(Float32Array.of(NaN))))
  await assert.rejects(separate(audio(Float32Array.of(Infinity)), 'repeat'))
})

test('a second job is refused until cancellation releases the worker', async () => {
  const stop = new AbortController()
  const input = audio(new Float32Array(4 * rate))
  const job = separate(input, 'hits', (p) => {
    if (p >= 0.4 && p < 1) stop.abort()
  }, stop.signal)
  await assert.rejects(drums(input))
  await assert.rejects(job, { name: 'AbortError' })
  assert.equal(active.size, 0)
  assert.deepEqual(await drums(input), [])
})

test('four parts sum across a partial hop in mono and stereo and follow a low note', async () => {
  const mix = signal(rate * 2 + 7, (t) => 0.4 * sine(93.75, t) + 0.2 * sine(240 + 35 * t, t))
  for (const input of [[mix], [mix, mix]]) {
    const [, bass] = await split('four', ...input)
    const error = bass.reduce((s, x, i) => s + (x - 0.4 * sine(93.75, i / rate)) ** 2, 0)
    assert.ok(error / mix.length < 0.01)
  }
})
