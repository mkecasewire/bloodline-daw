// Run after `node tools/build.mjs engine`: node --test web/loop-pack.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { closeSeam, loopSize, makeLoop, savePack } from './loop-pack.js'
import { unzip } from './reaper.js'

const RATE = 48000
const wasm = await readFile(new URL('../dist/engine.wasm', import.meta.url))
// A delay on the track: its id, track, role, kind and count of settings, then the settings.
const DELAY = [1000, 0, 0, 3, 6, 0, 0.25, 60, 20, 20000, 0, 50]

/** One clip of `sample` from the start, `length` seconds long. */
function plan(bpm, length, devices = []) {
  return Float64Array.from([
    2, bpm, 4, 0, 0, 0, 0, 1, 1, devices.length ? 1 : 0, devices.length ? 6 : 0, 0, 0, 1, 1, 1, 0, 0, 0, 0,
    1, 1, 0, 1, 0, 1, ...devices, 0, 1, 0, 0, length, 0.5, 0, 0, 1, 0,
  ])
}
const tone = (seconds, hertz = 220) => Float32Array.from({ length: Math.ceil(seconds * RATE) }, (_, i) => Math.sin((2 * Math.PI * hertz * i) / RATE))
const loop = (more) => ({ wasm, projectRate: RATE, fold: true, rate: RATE, bits: 24, mono: false, bpm: 120, signature: 4, key: '', ...more })

/** The chunks of a WAV file, which must fill it exactly. */
function chunksOf(bytes) {
  const file = Buffer.from(bytes)
  assert.equal(file.readUInt32LE(4), file.length - 8)
  const found = {}
  let at = 12
  while (at < file.length) {
    const size = file.readUInt32LE(at + 4)
    found[file.toString('latin1', at, at + 4)] = file.subarray(at + 8, at + 8 + size)
    at += 8 + size + (size % 2)
  }
  assert.equal(at, file.length)
  return found
}
/** The samples of each side, from -1 to 1. */
function soundOf(bytes) {
  const { 'fmt ': format, data } = chunksOf(bytes)
  const [sides, bits] = [format.readUInt16LE(2), format.readUInt16LE(14)]
  const width = bits / 8
  return Array.from({ length: sides }, (_, side) =>
    Array.from({ length: data.length / width / sides }, (_, i) => data.readIntLE((i * sides + side) * width, width) / 2 ** (bits - 1)))
}

test('a loop is as long as its bars at odd tempos, in every kind of file, and says so', async () => {
  for (const bpm of [61.7, 97.3, 127.77, 173.21]) {
    const seconds = (4 * 60) / bpm
    for (const [rate, bits, mono] of [[48000, 24, false], [44100, 24, true], [44100, 16, false]]) {
      const one = { seconds, rate, bits, mono, bpm, signature: 4, key: 'F#m' }
      const file = await makeLoop(loop({ ...one, plan: plan(bpm, seconds), samples: [[1, [tone(seconds)]]] }))
      assert.equal(file.length, loopSize(one))
      const { 'fmt ': format, data, smpl, acid } = chunksOf(file)
      const frames = Math.round(seconds * rate)
      assert.deepEqual([format.readUInt16LE(2), format.readUInt32LE(4), data.length], [mono ? 1 : 2, rate, (frames * (mono ? 1 : 2) * bits) / 8])
      // From the first frame to the last, round F#.
      assert.deepEqual([smpl.readUInt32LE(44), smpl.readUInt32LE(48), smpl.readUInt32LE(12)], [0, frames - 1, 66])
      assert.equal(acid.readUInt32LE(12), 4)
      assert.ok(Math.abs(acid.readFloatLE(20) - bpm) < 1e-4)
    }
  }
})

test('the end leads to the beginning, whether the tail is folded in or cut', async () => {
  const seconds = (4 * 60) / 97.3
  // A clip that stops in the middle of a wave, before the end of the loop, with an echo that goes on after it.
  const samples = () => [[1, [tone(seconds)]]]
  const heard = {}
  for (const fold of [true, false]) {
    for (const rate of [48000, 44100]) {
      const [left] = soundOf(await makeLoop(loop({ seconds, rate, fold, plan: plan(97.3, seconds - 0.1003, DELAY), samples: samples() })))
      let rough = 0
      for (let i = 1; i < 2000; i++) rough = Math.max(rough, Math.abs(left[i] - left[i - 1]), Math.abs(left.at(-i) - left.at(-i - 1)))
      assert.ok(Math.abs(left[0] - left.at(-1)) <= rough * 1.01, `${fold} ${rate}: ${left.at(-1)} to ${left[0]}, else ${rough}`)
      heard[fold] = left
    }
  }
  // The echo comes in a quarter of a second after the clip. Only a folded one is there from the beginning.
  const loud = (list) => Math.sqrt(list.slice(0, 2000).reduce((sum, x) => sum + x * x, 0) / 2000)
  assert.ok(Math.abs(loud(heard.true) - loud(heard.false)) > 0.01)
})

test('only a step at the seam is changed', () => {
  const mix = (at) => {
    const all = Float32Array.from({ length: 10000 }, (_, i) => at(i))
    const blocks = [0, 4096, 8192].map((from) => [all.slice(from, from + 4096), all.slice(from, from + 4096)])
    return { blocks, frames: 10000, peak: 1 }
  }
  const flat = ({ blocks }) => blocks.flatMap(([left]) => [...left])
  const whole = mix((i) => Math.sin((2 * Math.PI * 50 * i) / 10000))
  const before = flat(whole)
  assert.deepEqual(flat(closeSeam(whole, RATE)), before)
  const steep = (i) => i / 10000
  const closed = flat(closeSeam(mix(steep), RATE))
  assert.ok(Math.abs(closed.at(-1)) < 1e-6 && closed[0] === 0)
  assert.ok(closed.slice(0, 9760).every((x, i) => x === Math.fround(steep(i))))
  assert.ok(closed.every((x, i) => !i || Math.abs(x - closed[i - 1]) < 0.01))
})

/** The app's side of a pack of `count` loops. */
const packOf = (count, more = {}) => ({
  name: 'Nacht: 1', bits: 16, rate: 44100, mono: true, fold: true, about: 'Made by: Ada\r\n',
  loops: Array.from({ length: count }, (_, i) => ({ name: `Loop ${i}`, path: `Bässe/Loop ${i}.wav`, midi: i ? '' : 'Bässe/Loop 0.mid', seconds: 240 / (90 + i / 7), bpm: 90 + i / 7, key: 'Am' })),
  ...more,
})
const appOf = (pack) => ({ plan: () => pack, input: (i) => plan(pack.loops[i].bpm, pack.loops[i].seconds), midi: () => new TextEncoder().encode('MThd') })

test('a pack of 100 loops opens again, and only one loop is made and held at a time', async () => {
  const pack = packOf(100)
  let working = 0
  const seen = []
  const made = []
  const { file, name, count } = await savePack({
    app: appOf(pack),
    rate: RATE,
    load: async () => ({ channels: [tone(3)] }),
    async make(job) {
      assert.equal(++working, 1)
      const bytes = await makeLoop({ ...job, wasm })
      made.push(bytes.length)
      working--
      // Each is asked for only after the one before has been written.
      assert.equal(made.length, seen.length)
      return { file: bytes }
    },
  }, (part, words) => { if (words.startsWith('Loop') && seen.at(-1) !== words) seen.push(words) })
  assert.deepEqual([name, count, seen.length, seen[99]], ['Nacht_ 1 loops.zip', 100, 100, 'Loop 100 of 100…'])
  const files = await unzip(new File([file], name))
  assert.equal(files.length, 102)
  const wavs = files.filter((x) => x.name.endsWith('.wav'))
  assert.equal(new Set(wavs.map((x) => x.webkitRelativePath || x.name)).size, 100)
  for (const [i, wav] of wavs.entries()) {
    const { data } = chunksOf(await wav.arrayBuffer())
    assert.equal(data.length, 2 * Math.round(pack.loops[i].seconds * 44100))
  }
  assert.equal(await files.find((x) => x.name.endsWith('.txt')).text(), pack.about)
  assert.equal(await files.find((x) => x.name.endsWith('.mid')).text(), 'MThd')
})

test('a pack ends without a file if audio is missing, a loop is gone or it is stopped', async () => {
  const pack = packOf(3)
  const host = { app: appOf(pack), rate: RATE, load: async () => ({ channels: [tone(3)] }), make: async (job) => ({ file: await makeLoop({ ...job, wasm }) }) }
  await assert.rejects(savePack({ ...host, load: async () => null }), /the audio of Loop 0 is missing/)
  await assert.rejects(savePack({ ...host, app: { ...host.app, input: () => new Float64Array(0) } }), /Loop 0 cannot be made/)
  await assert.rejects(savePack({ ...host, make: async () => ({ error: 'there is not enough memory' }) }), /Loop 0: there is not enough memory/)
  await assert.rejects(savePack({ ...host, app: { ...host.app, plan: () => null } }), /cannot be read/)
  const controller = new AbortController()
  await assert.rejects(savePack(host, (part, words) => words.startsWith('Loop 2') && controller.abort(), controller.signal), { name: 'AbortError' })
})

test('a loop at another rate keeps its treble', async () => {
  const hertz = 15000
  const file = await makeLoop(loop({ seconds: 1, rate: 44100, plan: plan(120, 1), samples: [[1, [tone(1, hertz)]]] }))
  const [side] = soundOf(file)
  // How loud the tone is and what is left without it, between the ends.
  let [a, b, all] = [0, 0, 0]
  const [from, to] = [11025, 33075]
  const at = (i) => (2 * Math.PI * hertz * i) / 44100
  for (let i = from; i < to; i++) { a += side[i] * Math.sin(at(i)); b += side[i] * Math.cos(at(i)) }
  a /= (to - from) / 2; b /= (to - from) / 2
  for (let i = from; i < to; i++) all = Math.max(all, Math.abs(side[i] - a * Math.sin(at(i)) - b * Math.cos(at(i))))
  assert.ok(20 * Math.log10(all / Math.hypot(a, b)) < -110, `${20 * Math.log10(all / Math.hypot(a, b))} dB`)
})

test('hearing one loop uses the worker WAV and seam report without writing a ZIP', async () => {
  const file = Uint8Array.of(1, 2, 3)
  const played = []
  const result = await savePack({
    app: appOf(packOf(1)), rate: RATE,
    load: async () => ({ channels: [tone(3)] }),
    make: async () => ({ file, step: true }),
    listen: (bytes, step) => played.push([bytes, step]),
  })
  assert.equal(result, undefined)
  assert.deepEqual(played, [[file, true]])
})
