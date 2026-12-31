// Run after `node tools/build.mjs repair`: node --test web/repair-worker.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { cleanClip } from './repair-worker.js'
import { instantiate, lend } from './wasm.js'

const module = new WebAssembly.Module(await readFile(new URL('../dist/repair.wasm', import.meta.url)))
const x = instantiate(module)
const RATE = 48000
let seed = 1
const hiss = () => (seed = seed * 48271 % 2147483647) / 1073741824 - 1
const wave = (hz, level) => (i) => level * Math.sin(i * 2 * Math.PI * hz / RATE)
// Half a second of sound, then half a second of pause.
const phrase = (i) => i % RATE < RATE / 2 ? wave(440, 0.3)(i) : 0
const make = (seconds, ...parts) => Float32Array.from({ length: seconds * RATE }, (_, i) => parts.reduce((sum, part) => sum + part(i), 0))
const level = (data, from, to) => Math.sqrt(data.subarray(from * RATE, to * RATE).reduce((sum, v) => sum + v * v, 0) / ((to - from) * RATE))
// The worker gets its own copy of the audio, and so does each run here.
const run = (kind, clip, settings) => cleanClip(x, { ...clip, channels: clip.channels.map((c) => c.slice()), rate: RATE, settings: { kind, amount: 1, from: 0, to: 0, ...settings } })

test('each repair takes away its fault and keeps the sound, its length and its timing', () => {
  // The clip plays from 1 s to 4 s of the recording, less a part of a frame.
  const at = { offset: 1, dur: 2.99999 }
  const noisy = make(5, phrase, () => 0.01 * hiss())
  for (const settings of [{}, { from: 0.6, to: 0.9 }]) {
    const clean = run('noise', { ...at, channels: [noisy, noisy] }, settings)
    assert.equal(clean.dur, at.dur)
    assert.equal(clean.offset, 0)
    assert.deepEqual(clean.channels.map((c) => c.length), [3 * RATE, 3 * RATE])
    assert.ok(level(clean.channels[1], 1.6, 1.9) < 0.4 * level(noisy, 2.6, 2.9))
    assert.ok(Math.abs(level(clean.channels[0], 1.1, 1.4) / level(noisy, 2.1, 2.4) - 1) < 0.05)
  }

  const humming = make(5, phrase, wave(50, 0.05), wave(100, 0.02))
  const [quiet] = run('hum', { ...at, channels: [humming] }).channels
  assert.ok(level(quiet, 1.6, 1.9) < 0.1 * level(humming, 2.6, 2.9))
  assert.ok(Math.abs(level(quiet, 1.1, 1.4) / 0.2121 - 1) < 0.05)

  const clicky = make(5, wave(440, 0.3), (i) => i % 20000 === 7 ? 0.6 : 0)
  const [mended] = run('clicks', { ...at, channels: [clicky] }).channels
  assert.ok(mended.every((v, i) => Math.abs(v - wave(440, 0.3)(i + RATE)) < 0.02))

  const breath = make(5, phrase, () => 0.0005 * hiss())
  const [silent] = run('pauses', { ...at, channels: [breath] }, { amount: 0.5 }).channels
  assert.equal(level(silent, 1.6, 1.9), 0)
  assert.deepEqual(silent.slice(1.1 * RATE, 1.4 * RATE), breath.slice(2.1 * RATE, 2.4 * RATE))

  const clipped = make(2, (i) => Math.max(-1, Math.min(1, wave(440, 2)(i))))
  const rebuilt = run('clipped', { offset: 0, dur: 2, channels: [clipped] })
  assert.ok(rebuilt.info && rebuilt.info.repaired > 0)
  assert.ok(rebuilt.info.gainDb < 0)
  assert.match(rebuilt.message, /Repaired \d+ clipped peaks?/)
  assert.match(rebuilt.message, /level lowered by/)
  assert.ok(rebuilt.channels[0].every((v) => Number.isFinite(v) && Math.abs(v) <= 1))
})

test('a clip without the fault is refused with a reason, and so are bad settings', () => {
  const clip = { channels: [make(2, wave(440, 0.3))], offset: 0, dur: 2 }
  for (const [kind, reason] of [['noise', /noise/], ['hum', /hum/], ['clicks', /clicks/], ['pauses', /quiet/], ['clipped', /clipped/]]) {
    assert.throws(() => run(kind, clip), (error) => reason.test(error.message) && error.nothing)
  }
  assert.throws(() => run('nothing', clip))
  assert.throws(() => run('hum', clip, { amount: NaN }))
})

test('the exports refuse wrong handles, lengths and numbers', () => {
  const most = 2 ** 32 - 1
  for (const [rate, frames] of [[0, 8], [48000, 0], [most, 8], [48000, most]]) assert.equal(x.repair_new(rate, 1, frames), 0n)
  const h = x.repair_new(RATE, 0, 8)
  const four = [new Float32Array(4)]
  const feed = (data) => lend(x, data, (l, n) => x.repair_feed(h, l, n, 0, 0))
  const read = (at) => lend(x, four, (l, n) => x.repair_read(h, at, l, n, 0, 0))
  assert.equal(x.repair_step(h, most), -1)
  assert.ok(!read(0) && !x.repair_start(h, 2, 1, 0, 0))
  assert.ok(feed(four) && feed(four) && !feed(four))
  for (const bad of [[9, 1, 0, 0], [0, NaN, 0, 0], [0, 1, 5, 2], [0, 1, 0, most], [2, Infinity, 0, 0]]) assert.ok(!x.repair_start(h, ...bad))
  x.repair_start(h, 2, 1, 0, 0)
  assert.equal(x.repair_step(h, most), 1)
  assert.ok(read(4) && !read(5) && !read(most))
  assert.ok(x.repair_close(h) && !x.repair_close(h))
  assert.ok(x.repair_step(h, 1) === -1 && !read(0))
})

test('ten minutes in stereo fit in memory and report progress', () => {
  const second = make(1, wave(440, 0.3), (i) => i === 20000 ? 0.6 : 0)
  const channels = [0, 1].map(() => {
    const data = new Float32Array(600 * RATE)
    for (let s = 0; s < 600; s++) data.set(second, s * RATE)
    return data
  })
  const own = instantiate(module)
  const seen = []
  const result = cleanClip(own, { channels, rate: RATE, offset: 0, dur: 600, settings: { kind: 'clicks', amount: 1, from: 0, to: 0 } }, (p) => seen.push(p))
  assert.equal(result.channels[1].length, 600 * RATE)
  assert.ok(own.memory.buffer.byteLength < 500 * 2 ** 20)
  assert.ok(seen.length > 100 && seen.every((p, i) => !i || p >= seen[i - 1]) && seen.at(-1) === 1)
})

// A voiced burst with a short breath, sent through four damped reflection paths.
function roomSpeech() {
  const dry = make(1, i => {
    const t = (i % (RATE / 2)) / RATE
    const envelope = Math.max(0, Math.min(1, t * 100, (0.21 - t) * 45))
    return envelope * (wave(175, 0.3)(i) + wave(700, 0.1)(i) + (t < 0.05 ? 0.08 : 0.01) * hiss())
  })
  const wet = dry.slice()
  for (const [delay, decay] of [[1231, 0.78], [1523, 0.71], [1937, 0.65], [2539, 0.54]]) {
    const trail = new Float32Array(RATE)
    for (let i = delay; i < RATE; i++) {
      trail[i] = 0.16 * dry[i - delay] + decay * trail[i - delay]
      wet[i] += trail[i]
    }
  }
  return { dry, wet }
}

test('less room brings a voice closer to the dry recording without losing a decibel on dry speech', t => {
  const { dry, wet } = roomSpeech()
  const take = channels => run('room', { channels, offset: 0, dur: 1 }).channels
  const [plain] = take([dry])
  const [left, right] = take([wet, wet.map(x => x * -0.5)])
  const db = (a, b) => 20 * Math.log10(a / b)
  const error = sound => level(sound.map((x, i) => x - dry[i]), 0, 1)
  const gain = db(error(wet), error(left))
  const loss = db(level(dry, 0, 1), level(plain, 0, 1))
  t.diagnostic(`Error reduced by ${gain.toFixed(3)} dB, tail level reduced by ${db(level(wet, 0.3, 0.48), level(left, 0.3, 0.48)).toFixed(3)} dB, dry loss ${loss.toFixed(3)} dB`)
  assert.ok(gain > 0)
  assert.ok(Math.abs(loss) < 1)
  assert.ok(right.every((x, i) => Math.abs(x + left[i] * 0.5) < 1e-6))
})

test('less room processes ten stereo minutes', t => {
  const { wet } = roomSpeech()
  const side = new Float32Array(600 * RATE)
  for (let i = 0; i < 600; i++) side.set(wet, i * RATE)
  const channels = [side, side.slice()]
  const start = performance.now()
  const result = cleanClip(instantiate(module), {
    channels, rate: RATE, offset: 0, dur: 600, settings: { kind: 'room', amount: 0.7, from: 0, to: 0 },
  })
  t.diagnostic(`Ten minutes at 48 kHz in ${((performance.now() - start) / 1000).toFixed(2)} seconds`)
  assert.equal(result.channels[1].length, RATE * 600)
  assert.ok(Number.isFinite(level(result.channels[1], 599, 600)))
})
