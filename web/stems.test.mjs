// Stems from the real engine.wasm, compared with a mix from the same engine.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Engine } from './engine.js'
import { exportStems } from './stems.js'
import { chunks, mixPlan, planSamples } from './wasm.js'

const RATE = 48000
const module = await WebAssembly.compile(await readFile(new URL('../dist/engine.wasm', import.meta.url)))

const track = (id, { gain = 1, pan = 0, audible = 1, kind = 0, out } = {}) => ({ id, gain, pan, audible, kind, out })
// track, sample, start, offset, duration, gain, fade in, fade out, speed
const clip = (t, sample, start, dur, { offset = 0, gain = 1, fadeIn = 0, fadeOut = 0 } = {}) =>
  [t, sample, start, offset, dur, gain, fadeIn, fadeOut, 1]

function planOf(tracks, clips, { main = 1, loop = [0, 0], header = {} } = {}) {
  const head = [2, 120, 4, 1, loop[1] > 0 ? 1 : 0, ...loop, main, tracks.length, 0, 0, 0, 0, 1, 1, clips.length, 0, 0, 0, 0]
  for (const [at, value] of Object.entries(header)) head[at] = value
  const rows = tracks.map(({ id, gain, pan, audible, kind, out }) => [id, gain, pan, audible, kind, out ?? tracks.length])
  return Float64Array.from([...head, ...rows.flat(), ...clips.flat(), ...tracks.map(() => 0)])
}

const savedOf = (name, tracks) => ({ project: { name, tracks: tracks.map((title, i) => ({ id: i + 1, name: title })) } })

function tone(hz, seconds, level = 0.3) {
  return Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => level * Math.sin((2 * Math.PI * hz * i) / RATE + 0.4))
}

const SAMPLES = new Map([
  [1, [tone(173, 2), tone(311, 2)]],
  [2, [tone(97, 2)]],
  [3, [tone(523, 2, 0.2)]],
])
const sample = async (id) => SAMPLES.has(id) && { rate: RATE, channels: SAMPLES.get(id) }

const SONG = planOf(
  [track(1, { gain: 0.8, pan: -0.6 }), track(2, { pan: 0.3 }), track(3, { audible: 0 }), track(4)],
  [
    clip(0, 1, 0.1, 1.2, { fadeIn: 0.3, fadeOut: 0.2 }),
    clip(0, 2, 0.8, 1, { offset: 0.25, gain: 0.7 }), // overlaps the one before
    clip(1, 2, 0, 1.9, { fadeOut: 0.5 }),
    clip(2, 3, 0, 2),
    clip(3, 3, 0.5, 1),
  ],
  { loop: [0.5, 1.25] },
)
const NAMES = savedOf('Song', ['Drums', 'Bass', 'Muted', 'Lead'])

/** What the engine plays for a plan, as left and right. */
function mix(plan, from, frames) {
  const engine = new Engine(module, RATE)
  for (const id of planSamples(plan)) {
    const channels = SAMPLES.get(id)
    engine.begin(id, channels.length, channels[0].length)
    for (const { at, parts } of chunks(channels)) engine.write(id, at, parts)
  }
  assert.equal(engine.plan(mixPlan(plan)), 0)
  engine.x.bl_play(engine.handle, from)
  const out = [new Float32Array(frames), new Float32Array(frames)]
  for (let at = 0; at < frames; at += 4096) {
    engine.render(Math.min(4096, frames - at))
    out[0].set(engine.left, at)
    out[1].set(engine.right, at)
  }
  return out
}

/** The files of a stored ZIP as `name -> bytes`, checking the UTF-8 flag in both headers. */
async function unzip(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const view = new DataView(bytes.buffer)
  const files = new Map()
  let at = view.getUint32(bytes.length - 6, true)
  for (let left = view.getUint16(bytes.length - 12, true); left > 0; left--) {
    assert.equal(view.getUint32(at, true), 0x02014b50)
    const [size, length, local] = [view.getUint32(at + 24, true), view.getUint16(at + 28, true), view.getUint32(at + 42, true)]
    assert.equal(view.getUint16(at + 8, true) & 0x800, 0x800)
    assert.equal(view.getUint16(local + 6, true) & 0x800, 0x800)
    const name = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(at + 46, at + 46 + length))
    assert.ok(!files.has(name))
    files.set(name, bytes.slice(local + 30 + length, local + 30 + length + size))
    at += 46 + length
  }
  return files
}

/** Left and right of a WAV, in units of full scale. */
function readWav(bytes) {
  const view = new DataView(bytes.buffer)
  const bits = view.getUint16(34, true)
  const start = bits === 32 ? 58 : 44
  assert.equal(view.getUint32(4, true), bytes.length - 8)
  assert.equal(view.getUint32(start - 4, true), bytes.length - start)
  assert.equal(view.getUint16(20, true), bits === 32 ? 3 : 1)
  assert.equal(view.getUint32(24, true), RATE)
  const read = {
    16: (at) => view.getInt16(at, true) / 0x7fff,
    24: (at) => (view.getUint16(at, true) + view.getInt8(at + 2) * 65536) / 0x7fffff,
    32: (at) => view.getFloat32(at, true),
  }[bits]
  const frames = (bytes.length - start) / (bits / 4)
  return [0, 1].map((ch) => Float64Array.from({ length: frames }, (_, i) => read(start + (2 * i + ch) * (bits / 8))))
}

async function run(options, ...rest) {
  const result = await exportStems({ module, rate: RATE, plan: SONG, saved: NAMES, sample, ...options }, ...rest)
  const files = await unzip(result.file)
  const note = new TextDecoder().decode(files.get('About these stems.txt'))
  files.delete('About these stems.txt')
  return { ...result, note, names: [...files.keys()], stems: [...files.values()].map(readWav) }
}

/** The largest difference between the stems added together and the mix. */
function difference(stems, expected) {
  let worst = 0
  for (const ch of [0, 1]) {
    for (const stem of stems) assert.equal(stem[ch].length, expected[ch].length)
    for (let i = 0; i < expected[ch].length; i++) {
      worst = Math.max(worst, Math.abs(stems.reduce((sum, stem) => sum + stem[ch][i], 0) - expected[ch][i]))
    }
  }
  return worst
}

test('stems added together are the mix, in every format and range', async () => {
  const frames = 2 * RATE // as long as the mix: the muted track ends last
  const whole = mix(SONG, 0, frames)
  assert.ok(whole[0].some((x) => Math.abs(x) > 0.3))
  // Three stems: half a step each when rounded, one and a half with dither.
  for (const [bits, limit] of [[32, 1e-6], [24, 1.6 / 0x7fffff + 1e-6], [16, 4.5 / 0x7fff + 1e-6]]) {
    const { stems, names, gain, name, missing } = await run({ bits })
    assert.deepEqual(names, ['01 Drums.wav', '02 Bass.wav', '04 Lead.wav'])
    assert.deepEqual([gain, name, missing], [1, 'Song stems.zip', 0])
    assert.ok(difference(stems, whole) <= limit, `${bits} bits`)
  }
  const loop = await run({ bits: 32, range: 'loop' })
  assert.ok(difference(loop.stems, mix(SONG, 0.5, 0.75 * RATE)) < 1e-6)
  const selection = await run({ bits: 32, range: [0.3, 0.7] })
  assert.ok(difference(selection.stems, mix(SONG, 0.3, 0.4 * RATE)) < 1e-6)
})

test('all tracks can be exported, muted ones as they would sound', async () => {
  const heard = SONG.slice()
  heard[20 + 2 * 6 + 3] = 1
  const { stems, names } = await run({ bits: 32, tracks: 'all' })
  assert.equal(names.length, 4)
  assert.ok(difference(stems, mix(heard, 0, 2 * RATE)) < 1e-6)
})

test('a stem that would clip turns all of them down alike, and the main volume is left out', async () => {
  const plan = planOf([track(1, { gain: 6 }), track(2)], [clip(0, 1, 0, 1), clip(1, 2, 0, 1)], { main: 0.5 })
  const saved = savedOf('Loud', ['A', 'B'])
  const flat = plan.slice()
  flat[7] = 1
  const expected = mix(flat, 0, RATE)
  const float = await run({ plan, saved, bits: 32 })
  assert.equal(float.gain, 1)
  assert.ok(difference(float.stems, expected) < 1e-6)
  for (const bits of [16, 24]) {
    const { gain, stems, note } = await run({ plan, saved, bits })
    assert.ok(Math.abs(gain - 1 / 1.8) < 1e-3)
    assert.ok(difference(stems, expected.map((data) => data.map((x) => x * gain))) < 3.5 / 0x7fff)
    assert.match(note, /turned down by the same amount, 5\.1\d dB/)
    assert.match(note, /main track's volume in the project is -6\.02 dB/)
  }
})

test('16-bit dither leaves an even noise that does not follow the signal', async () => {
  // A constant 0.3 of a step would vanish, or become 0 every time, without dither.
  const level = 0.3 / 0x7fff
  const quiet = async () => ({ rate: RATE, channels: [new Float32Array(4 * RATE).fill(level)] })
  const plan = planOf([track(1)], [clip(0, 9, 0, 4)])
  const { stems: [[left, right]] } = await run({ plan, saved: savedOf('Quiet', ['A']), sample: quiet, bits: 16 })
  const errors = left.map((x) => x * 0x7fff - 0.3)
  const mean = errors.reduce((a, b) => a + b) / errors.length
  const power = errors.reduce((a, b) => a + b * b, 0) / errors.length
  assert.ok(Math.abs(mean) < 0.01, `mean ${mean}`)
  assert.ok(Math.abs(power - 0.25) < 0.01, `power ${power}`) // of triangular dither, whatever the signal
  assert.ok(left.some((x, i) => x !== right[i]), 'the channels have their own noise')
})

test('names keep their script, lose forbidden characters and stay apart', async () => {
  const titles = ['Бас', '鼓 🥁', 'a/b\\c:d*e?"f<g>|\n', 'Same', 'Same', ' .. ']
  const plan = planOf(titles.map((_, i) => track(i + 1)), [clip(0, 2, 0, 0.01)])
  const { names, name } = await run({ plan, saved: savedOf('Лето: 1/2', titles) })
  assert.deepEqual(names, [
    '01 Бас.wav', '02 鼓 🥁.wav', '03 a_b_c_d_e__f_g___.wav', '04 Same.wav', '05 Same.wav', '06 Untitled.wav',
  ])
  assert.equal(name, 'Лето_ 1_2 stems.zip')
})

test('what stems cannot hold is refused in plain words', async () => {
  const one = [clip(0, 1, 0, 1)]
  const refuse = (plan, message, options) => assert.rejects(() => run({ plan, ...options }), message)
  await refuse(planOf([track(1, { kind: 1 })], one), /groups or returns/)
  await refuse(planOf([track(1, { out: 0 })], one), /groups or returns/)
  await refuse(planOf([track(1)], one, { header: { 12: 1 } }), /groups or returns/)
  await refuse(planOf([track(1)], one, { header: { 9: 1 } }), /effects/)
  await refuse(planOf([track(1)], []), /nothing to export/)
  await refuse(planOf([track(1, { audible: 0 })], one), /No track can be heard/)
  await refuse(planOf([track(1)], one), /Set a loop/, { range: 'loop' })
  await refuse(planOf([track(1)], [clip(0, 1, 0, 30000)]), /over 4 GB/)
})

/** Private storage that keeps nothing. `files` has the names, `written` counts the bytes. */
function fakeStorage(t) {
  const state = { files: new Set(), written: 0 }
  class Handle {
    createWritable() {
      return { write: async ({ data }) => (state.written += data.length ?? data.size), close: async () => {}, abort: async () => {} }
    }
    getFile() { return new Blob([]) }
  }
  const folder = {
    async *entries() {},
    getFileHandle: async (name) => (state.files.add(name), new Handle()),
    removeEntry: async (name) => state.files.delete(name),
  }
  const storage = { getDirectory: async () => ({ getDirectoryHandle: async () => folder }) }
  for (const [name, value] of Object.entries({ FileSystemFileHandle: Handle, navigator: { storage } })) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })
    t.after(() => (before ? Object.defineProperty(globalThis, name, before) : delete globalThis[name]))
  }
  return state
}

const long = async (id) => ({ rate: RATE, channels: [0, 1].map(() => new Float32Array(60 * RATE).fill(id / 100)) })
const longSong = (count) => ({
  plan: planOf(Array.from({ length: count }, (_, i) => track(i + 1)), Array.from({ length: count }, (_, i) => clip(i, i + 1, 0, 60))),
  saved: savedOf('Long', Array(count).fill('Track')),
  module, rate: RATE, sample: long,
})

test('six tracks need no more engine memory than one, and progress reaches the end', async (t) => {
  const state = fakeStorage(t)
  const memories = []
  const { Instance } = WebAssembly
  t.after(() => (WebAssembly.Instance = Instance))
  WebAssembly.Instance = class extends Instance {
    constructor(...args) {
      super(...args)
      memories.push(this.exports.memory)
    }
  }
  const progress = []
  await exportStems(longSong(1))
  await exportStems(longSong(6), (x) => progress.push(x))
  const [one, six] = memories.map((memory) => memory.buffer.byteLength)
  const recording = 60 * RATE * 8
  assert.ok(one > recording)
  assert.ok(six - one < recording, `${one} and ${six} bytes`)
  assert.ok(state.written > 7 * 60 * RATE * 6)
  assert.ok(progress.every((x, i) => x > (progress[i - 1] ?? 0)))
  assert.equal(progress.at(-1), 1)
})

test('cancelling stops at once, before or during writing, and leaves no file', async (t) => {
  const state = fakeStorage(t)
  for (const [limit, writing] of [[0.25, false], [0.75, true]]) {
    const stop = new AbortController()
    let last = 0
    let wrote = 0
    const onProgress = (x) => {
      last = x
      wrote = state.files.size
      if (x > limit) stop.abort()
    }
    await assert.rejects(() => exportStems(longSong(3), onProgress, stop.signal), { name: 'AbortError' })
    assert.ok(last < limit + 0.02)
    assert.equal(wrote > 0, writing)
    assert.equal(state.files.size, 0)
  }
})
