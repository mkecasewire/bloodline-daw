import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { m4a, ogg } from './encode.js'
import { readMovie } from './mp4.js'
import { chooseFormat, createSound, FPS, lookOf, makeVideo, wordsAt } from './song-video.js'
import { readWebM } from './webm.js'

// A browser whose encoder writes the number of each picture. `order` gives the order in which it hands them out.
let encoders, frames, supports, order
function browser() {
  encoders = []
  frames = []
  supports = () => true
  order = (list) => list
  globalThis.document = { createElement: () => ({ getContext: () => ({ fillRect() {} }) }) }
  globalThis.VideoFrame = class {
    constructor(canvas, { timestamp }) { this.timestamp = timestamp; frames.push(this) }
    close() { this.closed = true }
  }
  globalThis.VideoEncoder = class {
    static async isConfigSupported(config) { return { supported: supports(config) } }
    state = 'unconfigured'
    encodeQueueSize = 0
    waiting = []
    constructor(use) { this.use = use; encoders.push(this) }
    configure() { this.state = 'configured' }
    encode({ timestamp }, { keyFrame }) { this.waiting.push({ timestamp, type: keyFrame ? 'key' : 'delta' }) }
    async flush() {
      for (const chunk of order(this.waiting)) {
        const data = Uint8Array.of(Math.round((chunk.timestamp * FPS) / 1e6) >> 8, Math.round((chunk.timestamp * FPS) / 1e6), 7)
        this.use.output({ ...chunk, byteLength: 3, copyTo: (to) => to.set(data) }, { decoderConfig: { description: Uint8Array.of(1, 100, 0, 40).buffer } })
      }
    }
    close() { this.state = 'closed' }
  }
}
afterEach(() => { for (const name of ['document', 'VideoFrame', 'VideoEncoder']) delete globalThis[name] })

const mp4 = { extension: 'mp4', sound: 'aac', codec: 'avc1.640028' }
const webm = { extension: 'webm', sound: 'opus', codec: 'vp09.00.40.08' }
const RATE = 48000
const aac = (n) => m4a(Array.from({ length: Math.ceil((n + 2112) / 1024) }, () => new Uint8Array(20)), n, 2112, RATE, 128000, Uint8Array.of(0x11, 0x90), 'Night')
const opus = (n) => ogg(Array.from({ length: Math.ceil((n + 312) / 960) }, () => new Uint8Array(20)), n, 312, 'Night')
const video = (n, format, sound, more) => makeVideo({ size: [1080, 1920], seconds: n / RATE, sound, format, paint() {}, tags: { title: 'Night' }, ...more })

test('picture and sound are equally long, to a picture', async () => {
  for (const n of [1000, RATE, RATE * 2 + 1, 123457]) {
    browser()
    const seconds = n / RATE
    const made = await video(n, mp4, await aac(n))
    assert.equal(made.type, 'video/mp4')
    const { tracks: [picture] } = await readMovie(made, 'vide')
    const { tracks: [heard] } = await readMovie(made, 'soun')
    const lasts = ({ edits }) => edits.reduce((sum, { length }) => sum + length, 0)
    assert.ok(Math.abs(lasts(picture) - seconds) < 1e-4 && Math.abs(lasts(heard) - seconds) < 1e-4)
    const shown = picture.samples.sizes.length / FPS
    assert.ok(shown >= seconds - 1e-6 && shown < seconds + 1 / FPS, `${shown} for ${seconds}`)

    browser()
    const web = await video(n, webm, await opus(n))
    assert.equal(web.type, 'video/webm')
    const film = await readWebM(web)
    assert.ok(film.frames.length >= seconds * FPS - 1e-6 && film.frames.length < seconds * FPS + 1, `${film.frames.length} for ${seconds}`)
    assert.ok(Math.abs(film.seconds - seconds) < 1 / FPS)
    assert.ok(frames.every(({ closed }) => closed) && encoders.every(({ state }) => state === 'closed'))
  }
})

test('pictures that an encoder hands out in another order are shown in their own', async () => {
  browser()
  order = (list) => list.map((_, i) => list[i % 3 === 0 || i === list.length - 1 ? i : i % 3 === 1 ? i + 1 : i - 1])
  const made = await video(RATE, mp4, await aac(RATE))
  const { tracks: [{ samples, edits, scale }] } = await readMovie(made, 'vide')
  const data = new Uint8Array(await made.arrayBuffer())
  assert.equal(samples.sizes.length, 30)
  for (const [i, at] of samples.offsets.entries()) {
    const time = (samples.times[i] + samples.delays[i] - edits[0].start) / scale
    assert.ok(Math.abs(time - data[at + 1] / FPS) < 1e-9, `${i}: ${time}`)
    assert.ok(samples.delays[i] >= 0)
  }
})

test('the line that is sung is shown, and the next below it', () => {
  const lines = [{ from: 10, to: 12, text: 'One' }, { from: 12, to: 14, text: 'Two' }, { from: 30, to: 35, text: 'Three' }]
  assert.deepEqual(wordsAt(lines, 0), { now: '', next: '' })
  assert.deepEqual(wordsAt(lines, 7), { now: '', next: 'One' })
  assert.deepEqual(wordsAt(lines, 11), { now: 'One', next: 'Two' })
  assert.deepEqual(wordsAt(lines, 12), { now: 'Two', next: 'Three' })
  assert.deepEqual(wordsAt(lines, 20), { now: '', next: '' })
  assert.deepEqual(wordsAt(lines, 34), { now: 'Three', next: '' })
  // Two voices that begin together.
  assert.equal(wordsAt([{ from: 0, to: 2, text: 'Ah' }, { from: 0, to: 2, text: 'Oh' }], 1).now, 'Ah\nOh')
  const timed = [{ from: 0, to: 2, text: 'Ah oh', words: [{ at: 0, from: 0 }, { at: 3, from: 1.5 }] }, { from: 0, to: 2, text: 'La' }]
  assert.deepEqual(wordsAt(timed, 1).sung, [true, true, false, false, true, true])
})

test('a stopped export leaves nothing behind', async () => {
  browser()
  const controller = new AbortController()
  let progress = 0
  const making = video(RATE * 10, mp4, await aac(RATE * 10), {
    signal: controller.signal,
    onProgress(part) {
      progress = part
      if (part >= 0.5) controller.abort()
    },
  })
  await assert.rejects(making, { name: 'AbortError' })
  assert.ok(progress < 0.51 && frames.length <= 159)
  assert.ok(frames.every(({ closed }) => closed) && encoders.length === 2 && encoders.every(({ state }) => state === 'closed'))
  await assert.rejects(video(RATE, mp4, new Blob([]), { signal: controller.signal }), { name: 'AbortError' })
  assert.equal(encoders.length, 2)
})

test('an encoder that fails or leaves out pictures makes no file', async () => {
  browser()
  order = (list) => list.slice(1)
  await assert.rejects(video(RATE, webm, await opus(RATE)), /left out some pictures/)
  assert.equal(encoders[0].state, 'closed')
})

test('a browser that is slow with the best pictures makes the rest faster', async (t) => {
  for (const [ms, mode] of [[100, 'realtime'], [10, 'quality']]) {
    browser()
    let now = 0
    t.mock.method(performance, 'now', () => now)
    const modes = []
    const { configure, encode } = VideoEncoder.prototype
    VideoEncoder.prototype.configure = function (config) { modes.push(config.latencyMode); configure.call(this) }
    VideoEncoder.prototype.encode = function (...frame) { now += ms; encode.apply(this, frame) }
    await video(RATE * 4, webm, await opus(RATE * 4))
    assert.deepEqual(modes, ['quality', mode])
  }
})

test('MP4 comes first, then WebM, and a browser without either is known before the work', async () => {
  browser()
  assert.deepEqual(await chooseFormat(async () => ['opus', 'aac']), mp4)
  assert.deepEqual(await chooseFormat(async () => ['opus']), webm)
  supports = ({ codec, width }) => codec === 'vp8' || (codec.startsWith('avc1') && width === 1920)
  assert.deepEqual(await chooseFormat(async () => ['opus', 'aac']), { ...webm, codec: 'vp8' })
  assert.equal(await chooseFormat(async () => []), null)
  supports = () => false
  assert.equal(await chooseFormat(async () => ['opus', 'aac']), null)
  assert.ok(frames.every(({ closed }) => closed) && encoders.every(({ state }) => state === 'closed'))
  delete globalThis.VideoEncoder
  assert.equal(await chooseFormat(async () => ['opus', 'aac']), null)
})

test('the bars follow the sound', () => {
  // A low tone in the first second, a high one in the third, at half the level.
  const sides = Float32Array.from({ length: RATE * 4 }, (_, i) =>
    i < RATE ? Math.sin((2 * Math.PI * 100 * i) / RATE) : i >= RATE * 2 && i < RATE * 3 ? 0.5 * Math.sin((2 * Math.PI * 5000 * i) / RATE) : 0)
  const blocks = []
  for (let at = 0; at < sides.length; at += 5000) blocks.push([sides.subarray(at, at + 5000), sides.subarray(at, at + 5000)])
  const { wave, bands } = lookOf({ blocks, frames: sides.length }, RATE)
  assert.equal(bands.length, 32 * 4 * FPS)
  const loudest = (second) => {
    const row = bands.subarray(second * FPS * 32, second * FPS * 32 + 32)
    return [row.indexOf(Math.max(...row)), Math.max(...row)]
  }
  assert.ok(loudest(0.5)[0] < 8 && loudest(0.5)[1] > 150)
  assert.ok(loudest(2.5)[0] > 22 && loudest(2.5)[1] > 150)
  assert.equal(loudest(3.8)[1], 0)
  assert.ok(wave[5] > 0.99 && wave[30] === 0 && Math.abs(wave[60] - 0.5) < 0.01)
})

test('the mix begins once, again only when asked after a failure, and never after the panel is closed', async () => {
  const calls = [], told = []
  const start = () => new Promise((resolve, reject) => calls.push({ resolve, reject }))
  const stop = () => calls.at(-1).reject(new DOMException('Stopped', 'AbortError'))
  const create = () => createSound({ start, stop, ready: (answer) => told.push(answer.missing), failed: (error) => told.push(error.message) })
  const settled = () => new Promise(setImmediate)

  const shut = create()
  shut.make()
  shut.close()
  await settled()
  shut.make()
  assert.deepEqual([calls.length, told, shut.answer], [1, [], null])

  const sound = create()
  sound.make()
  sound.make()
  assert.equal(calls.length, 2)
  calls[1].reject(Error('No room'))
  await settled()
  sound.make()
  calls[2].resolve({ missing: 2 })
  await settled()
  sound.make()
  assert.deepEqual([calls.length, told, sound.answer], [3, ['No room', 2], { missing: 2 }])
})
