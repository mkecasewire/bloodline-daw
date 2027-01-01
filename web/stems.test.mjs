// Stems from the real engine.wasm, compared with a mix from the same engine.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Engine } from './engine.js'
import { exportStems } from './stems.js'
import { chunks, mixPlan, planSamples, planSeconds, withoutTracks } from './wasm.js'
import { exportMix, renderMix } from './wav.js'

const RATE = 48000
const module = await WebAssembly.compile(await readFile(new URL('../dist/engine.wasm', import.meta.url)))

const track = (id, { gain = 1, pan = 0, audible = 1, kind = 0, out } = {}) => ({ id, gain, pan, audible, kind, out })
// track, sample, start, offset, duration, gain, fade in, fade out, speed
const clip = (t, sample, start, dur, { offset = 0, gain = 1, fadeIn = 0, fadeOut = 0 } = {}) =>
  [t, sample, start, offset, dur, gain, fadeIn, fadeOut, 1]

// Devices are `[owner, kind, params, role]`, sends `[from, to, gain]`, notes `[track, start, end, pitch]` and lanes
// `[what, index, param, time, value, ...]`, all sorted as the plan wants them. Motions are `[what, index, param, shape,
// beats, depth, seed, step, ...]`.
function planOf(tracks, clips, { main = 1, loop = [0, 0], header = {}, devices = [], sends = [], notes = [], lanes = [], motions = [] } = {}) {
  const params = devices.flatMap(([, , list]) => list)
  const points = lanes.flatMap(([, , , ...list]) => list)
  const head = [2, 120, 4, 1, loop[1] > 0 ? 1 : 0, ...loop, main, tracks.length, devices.length, params.length, 0, sends.length,
    1, 1, clips.length, notes.length, lanes.length, points.length / 2, 0]
  for (const [at, value] of Object.entries(header)) head[at] = value
  return Float64Array.from([
    ...head,
    ...tracks.flatMap(({ id, gain, pan, audible, kind, out }) => [id, gain, pan, audible, kind, out ?? tracks.length]),
    ...devices.flatMap(([owner, kind, list, role = kind > 100 ? 1 : 0], i) => [1000 + i, owner, role, kind, list.length, 0]),
    ...params,
    ...sends.flatMap(([from, to, gain], i) => [2000 + i, from, to, gain]),
    ...clips.flat(),
    ...tracks.map((_, i) => notes.filter(([t]) => t === i).length),
    ...notes.flatMap(([, start, end, pitch]) => [start, end, pitch, 0.8]),
    ...lanes.flatMap(([what, index, param, ...list]) => [what, index, param, list.length / 2]),
    ...points,
    ...motions.flatMap(([what, index, param, shape, beats, depth, seed, ...steps]) => [what, index, param, shape, beats, depth, seed, steps.length, ...steps]),
  ])
}

const savedOf = (name, tracks) => ({ project: { name, tracks: tracks.map((title, i) => ({ id: i + 1, name: title })) } })

function tone(hz, seconds, level = 0.3) {
  return Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => level * Math.sin((2 * Math.PI * hz * i) / RATE + 0.4))
}

// Sample ids from here on are the sounds of plugins.
const FIRST_RENDER = 2 ** 30
const SAMPLES = new Map([
  [1, [tone(173, 2), tone(311, 2)]],
  [2, [tone(97, 2)]],
  [3, [tone(523, 2, 0.2)]],
  [FIRST_RENDER, [tone(211, 2)]],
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

/** An engine that holds the recordings of a plan. */
function loaded(plan) {
  const engine = new Engine(module, RATE)
  for (const id of planSamples(plan)) {
    const channels = SAMPLES.get(id)
    engine.begin(id, channels.length, channels[0].length)
    for (const { at, parts } of chunks(channels)) engine.write(id, at, parts)
  }
  return engine
}

/** What the engine plays for a plan, as left and right. */
function mix(plan, from, frames) {
  const engine = loaded(plan)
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

test('the note beside the stems says that the tempo or the time signature changes', async () => {
  const says = async (project) => (await run({ range: [0.3, 0.4], saved: { ...NAMES, project: { ...NAMES.project, ...project } } })).note
  assert.match(await says({ bpm: [{ beat: 0, bpm: 120 }] }), /120 bpm\.\r\nEvery/)
  assert.match(await says({ bpm: [{ beat: 0, bpm: 120 }, { beat: 1, bpm: 90 }] }), /120 bpm at the beginning\.\r\nThe tempo or the time signature changes .* MIDI file/)
  assert.match(await says({ beats_per_bar: [{ bar: 0, beats: 4 }, { bar: 4, beats: 3 }] }), /at the beginning\./)
})

test('FLAC, AIFF and MP3 hold the same sound as WAV, are as long and named after their format', async (t) => {
  const fetched = globalThis.fetch
  globalThis.fetch = async () => new Response(await readFile(new URL('../dist/mp3.wasm', import.meta.url)))
  t.after(() => (globalThis.fetch = fetched))
  const made = async (format, options) => {
    const files = await unzip((await exportStems({ module, rate: RATE, plan: SONG, saved: NAMES, sample, format, ...options })).file)
    return { note: new TextDecoder().decode(files.get('About these stems.txt')), files: [...files].filter(([name]) => !name.endsWith('.txt')) }
  }
  const pcm = (await made('wav')).files.map(([, bytes]) => Buffer.from(bytes.subarray(44)))
  assert.ok(pcm.every((data) => data.length === 2 * RATE * 6))
  // 32 bits are remembered from a WAV, and a FLAC has 24.
  const flac = await made('flac', { bits: 32 })
  assert.deepEqual(flac.files.map(([name]) => name), ['01 Drums.flac', '02 Bass.flac', '04 Lead.flac'])
  // A FLAC file has the MD5 of its sound.
  for (const [i, [, bytes]] of flac.files.entries()) assert.equal(Buffer.from(bytes.subarray(26, 42)).toString('hex'), createHash('md5').update(pcm[i]).digest('hex'))
  for (const [i, [name, bytes]] of (await made('aiff')).files.entries()) {
    assert.match(name, /\.aiff$/)
    const data = Buffer.from(bytes)
    const from = data.indexOf('SSND') + 16
    const sound = data.subarray(from, from + pcm[i].length)
    for (let at = 0; at < sound.length; at += 3) sound.subarray(at, at + 3).reverse()
    assert.ok(sound.equals(pcm[i]))
  }
  const mp3 = await made('mp3', { bitrate: 128000 })
  assert.match(mp3.note, /Stereo MP3, 48000 Hz, 128 kbit\/s/)
  for (const [name, bytes] of mp3.files) {
    assert.match(name, /\.mp3$/)
    assert.ok(Math.abs(bytes.length - 2 * 16000) < 2000, `${bytes.length} bytes`)
  }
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

// The settings of `catalog/` in saved order.
// Unison, one voice, the sub, the pitch envelope the LFOs and the pressure of the Synth, at rest.
const REST = [1, 15, 0.5, 0, 0, 0, 0, 0, 0, 0.2, 0, 0.3, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]
// All the settings of `catalog.RESONATORS`, as they come.
const RESONATORS = [0, 1, 48, 0, 0.3, 50, 20, 100, ...[48, 55, 60, 64, 67, 72].flatMap((note) => [note, 0, 100, 0])]
const SYNTH = [101, [0, 0, 8, 0.5, 0.5, 0, 4000, 0.1, 0, 0.005, 0.5, 0.5, 0.3, 0.005, 0.5, 0.8, 0.3, 5, 0, 0, 0, 0.7, 0.2, ...REST]]
const EFFECT = {
  equaliser: [1, [0, 1, 2, 3].flatMap((shape) => [1, shape, [100, 400, 2500, 8000][shape], 6, 0.71])],
  compressor: [2, [-30, 8, 5, 100, 6, 0, 100, 20, 20000, 0]],
  delay: [3, [0.19, 35, 100, 8000, 1, 30]],
  reverb: [4, [100, 0.6, 10, 50, 120, 100]],
  limiter: [5, [-12, 100]],
  stereo: [13, [150, 10, 120, 0, 0]],
  // Two ranges of frequencies.
  split: [55, [1, 2, 200, 3000, 8000, ...Array(16).fill(0)]],
}

// The pan of the drums, the volume of the bass, its send and that of the group, and the reverb.
const MOTIONS = [[0, 1, 1, 0, 1, 0.4, 0], [0, 2, 0, 5, 1, 0.2, 0, 1, -1, 0.5], [2, 1, 0, 6, 0.5, 0.3, 9], [2, 0, 0, 1, 2, 0.3, 0], [1, 5, 0, 4, 1, 0.1, 0]]

/** Two tracks in a group with `onGroup`, a track of notes, a muted track and a reverb that everything can be sent to. */
function band(onGroup, options) {
  return planOf(
    [
      track(1, { kind: 1, gain: 0.9, pan: 0.2 }), track(2, { out: 0, gain: 0.8 }), track(3, { out: 0 }), track(4, { pan: -0.4 }),
      track(5, { audible: 0 }), track(6, { kind: 2, gain: 0.7 }),
    ],
    [clip(1, 1, 0.2, 1), clip(2, 2, 0.6, 1.1, { gain: 0.8 }), clip(4, 3, 0, 1)],
    {
      main: 0.5,
      loop: [0.5, 1.25],
      devices: [
        ...onGroup.map((effect) => [0, ...effect]), [1, ...EFFECT.limiter], [2, ...EFFECT.compressor], [3, ...SYNTH],
        [3, ...EFFECT.delay], [5, ...EFFECT.reverb], [6, ...EFFECT.limiter],
      ],
      sends: [[0, 5, 0.3], [2, 5, 0.4], [3, 5, 0.6]],
      notes: [[3, 0.1, 0.5, 60], [3, 0.7, 1.6, 64]],
      // The group, the track of notes and its send to the reverb, the level of the last band and the main track.
      lanes: [[0, 0, 0, 0.3, 0.4, 1.2, 1], [0, 3, 1, 0, -1, 1.5, 1], [2, 2, 0, 0.5, 0, 1.4, 0.9], [0, 6, 0, 0, 0, 1, 1]],
      motions: [...MOTIONS, [0, 6, 0, 0, 1, 0.3, 0]],
      ...options,
    },
  )
}
const BAND = savedOf('Band', ['Band', 'Drums', 'Bass', 'Keys', 'Muted', 'Hall'])

/** The plan without the volume, automation and last limiter of the main track. */
const beforeMain = (onGroup) => band(onGroup, {
  main: 1,
  devices: [
    ...onGroup.map((effect) => [0, ...effect]), [1, ...EFFECT.limiter], [2, ...EFFECT.compressor], [3, ...SYNTH],
    [3, ...EFFECT.delay], [5, ...EFFECT.reverb],
  ],
  lanes: [[0, 0, 0, 0.3, 0.4, 1.2, 1], [0, 3, 1, 0, -1, 1.5, 1], [2, 2, 0, 0.5, 0, 1.4, 0.9]],
  motions: MOTIONS,
})

const decibels = (value) => 20 * Math.log10(value)
const peakOf = (channels) => channels.reduce((peak, data) => data.reduce((most, x) => Math.max(most, Math.abs(x)), peak), 0)

test('effects, notes, groups, sends and automation add up to the mix before the main track', async (t) => {
  const onGroup = [EFFECT.equaliser, EFFECT.delay, EFFECT.stereo]
  const { stems, names, note, uneven } = await run({ plan: band(onGroup), saved: BAND, bits: 32 })
  assert.deepEqual(names, ['02 Drums.wav', '03 Bass.wav', '04 Keys.wav', '06 Hall.wav'])
  assert.deepEqual(uneven, [])
  assert.match(note, /3 of 4 tracks/)
  assert.match(note, /One file is a return/)
  assert.match(note, /files are the mix before/)
  const { frames, blocks } = await renderMix(loaded(beforeMain(onGroup)), beforeMain(onGroup), RATE)
  const expected = [0, 1].map((ch) => Float32Array.from(blocks.flatMap((block) => [...block[ch]])))
  // The last echoes of a sum pass below -100 dB at another moment than those of its parts.
  const length = Math.min(frames, stems[0][0].length)
  assert.ok(length > planSeconds(band(onGroup)) * RATE + RATE / 4, 'the effects ring out')
  const cut = (channels) => channels.map((data) => data.subarray(0, length))
  const error = decibels(difference(stems.map(cut), cut(expected)) / peakOf(expected))
  t.diagnostic(`${error.toFixed(1)} dB below the peak of the mix`)
  assert.ok(error < -100, `${error} dB`)
  for (const [i, stem] of stems.entries()) assert.ok(peakOf(stem) > 0.02, names[i])
})

test('stems follow the tuning of the song', async () => {
  const plain = band([])
  const table = Array.from({ length: 128 }, (_, key) => (key - 60) / 2 + 60)
  const plan = Float64Array.from([3, ...plain.slice(1), ...table])
  const options = { saved: BAND, bits: 32, range: [0, 1], effects: false }
  const [tuned, equal] = [await run({ ...options, plan }), await run({ ...options, plan: plain })]
  assert.deepEqual(tuned.names, equal.names)
  const keys = tuned.names.findIndex((name) => name.includes('Keys'))
  for (const [i, stem] of tuned.stems.entries()) {
    if (i === keys) assert.ok(difference([stem], equal.stems[i]) > 0.01)
    else assert.deepEqual(stem, equal.stems[i])
  }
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

test('a group with a compressor is named, and its own file holds what its tracks do together', async () => {
  const { stems, names, note, uneven } = await run({ plan: band([EFFECT.compressor]), saved: BAND, bits: 32, groups: true, range: [0.2, 1.4] })
  assert.deepEqual(names, ['Groups/01 Band.wav', '02 Drums.wav', '03 Bass.wav', '04 Keys.wav', '06 Hall.wav'])
  assert.deepEqual(uneven, ['Band'])
  assert.match(note, /do not add up to the mix exactly.*"Band"/)
  assert.match(note, /folder Groups repeat/)
  const [group, drums, bass, keys, hall] = stems
  const expected = mix(beforeMain([EFFECT.compressor]), 0.2, 1.2 * RATE + 4096)
  // The limiters of the test look ahead, which the mix of this helper keeps and the files do not.
  const late = (() => {
    const engine = loaded(beforeMain([EFFECT.compressor]))
    engine.plan(mixPlan(beforeMain([EFFECT.compressor])))
    return engine.x.bl_latency(engine.handle)
  })()
  assert.ok(late > 0)
  const shifted = expected.map((data) => data.subarray(late, late + 1.2 * RATE))
  assert.ok(difference([group, keys, hall], shifted) < 1e-5)
  assert.ok(difference([drums, bass, keys, hall], shifted) > 0.01)
})

// A compressor that follows the track or group in row `k`, before or after its effects.
const follows = (k, after = 0) => [...EFFECT.compressor, 2 + 2 * k + after]

/** The largest difference between the files and what the engine plays, from 0.2 s for 1.2 s and with its delay taken off. */
async function apart(plan, names, options) {
  const result = await run({ plan, saved: savedOf('Song', names), bits: 32, range: [0.2, 1.4], ...options })
  const engine = loaded(plan)
  assert.equal(engine.plan(mixPlan(plan)), 0)
  const late = engine.x.bl_latency(engine.handle)
  const mixed = mix(plan, 0.2, Math.ceil(1.2 * RATE) + late).map((data) => data.subarray(late))
  return { ...result, mixed, error: difference(result.stems, mixed) }
}

test('effects that follow another track add up to the mix, and what they follow is not heard', async () => {
  // Pad and Bass follow Kick, which is muted, sends to the return, and itself follows the group of Ghost.
  const plan = planOf(
    [track(1), track(2, { pan: 0.4 }), track(3, { audible: 0 }), track(4, { kind: 1, gain: 0.8 }), track(5, { out: 3 }), track(6, { kind: 2 })],
    [clip(0, 1, 0, 2), clip(1, 3, 0, 2), clip(2, 2, 0.5, 0.4), clip(4, 2, 0.6, 0.6)],
    {
      devices: [
        [0, ...follows(2)], [1, ...EFFECT.delay], [1, ...follows(2, 1)], [2, ...EFFECT.equaliser], [2, ...follows(3, 1)],
        [3, ...EFFECT.stereo], [5, ...EFFECT.reverb], [5, ...follows(2)],
      ],
      sends: [[0, 5, 0.5], [2, 5, 0.5], [4, 5, 0.5]],
    },
  )
  const names = ['Pad', 'Bass', 'Kick', 'Ghosts', 'Ghost', 'Hall']
  const found = await apart(plan, names)
  assert.deepEqual(found.names, ['01 Pad.wav', '02 Bass.wav', '05 Ghost.wav', '06 Hall.wav'])
  assert.deepEqual(found.uneven, [])
  assert.ok(found.error < 1e-5, `${found.error}`)
  // A role below 0 lets nobody listen to what an effect follows, and that stays so in the files.
  const secret = plan.slice()
  const settings = 20 + 6 * 6 + 8 * 6
  for (let i = 0, at = settings; i < 8; at += plan[20 + 6 * 6 + 6 * i + 4], i++) {
    const role = 20 + 6 * 6 + 6 * i + 2
    if (plan[role] < 2) continue
    secret[role] = -plan[role]
    secret[at + EFFECT.compressor[1].length - 1] = 1
  }
  const hidden = await apart(secret, names)
  assert.ok(hidden.error < 1e-5 && difference([hidden.mixed], found.mixed) < 1e-5, `${hidden.error}`)
  // The effects do follow it: without it the song sounds different.
  const still = plan.slice()
  still[20 + 6 * 6 + 2] = 0
  assert.ok(difference([found.mixed], mix(still, 0.2, found.mixed[0].length)) > 0.01)
})

test('sends before the fader, returns into returns and track delays add up to the mix', async () => {
  // Bass is turned down and heard only through its send before the fader. Echo goes into Hall and Plate, Hall into Plate,
  // and Pad follows Plate, which only Bass and Ghost reach, through others.
  const tracks = [track(1), track(2, { gain: 0 }), track(3, { kind: 1, gain: 0.8 }), track(4, { out: 2, audible: 0 }), track(5, { kind: 2, gain: 0.6 }), track(6, { kind: 2 }), track(7, { kind: 2, gain: 0.7 }), track(8, { out: 2 })]
  const n = tracks.length
  const plan = planOf(tracks, [clip(0, 1, 0, 2), clip(1, 3, 0, 2), clip(3, 2, 0.6, 0.6), clip(7, 2, 0.3, 1)], {
    devices: [[0, ...follows(6)], [4, ...EFFECT.delay], [5, ...EFFECT.reverb], [6, ...EFFECT.equaliser]],
    sends: [[1, 4 + n, 0.5], [2, 5, 0.3], [4, 5, 0.5], [4, 6 + n, 0.4], [5, 6, 0.5], [7, 4, 0.5]],
    lanes: [[0, 1, 2, 0, -0.03], [0, 2, 2, 0, 0.01], [0, 4, 2, 0, 0.05], [0, 6, 2, 0, -0.1]],
  })
  const names = ['Pad', 'Bass', 'Drums', 'Muted', 'Echo', 'Hall', 'Plate', 'Snare']
  const found = await apart(plan, names)
  assert.deepEqual(found.uneven, [])
  assert.ok(found.error < 1e-5, `${found.error}`)
  // Each return has a sound of its own.
  for (const name of ['05 Echo.wav', '06 Hall.wav', '07 Plate.wav']) {
    const [left] = found.stems[found.names.indexOf(name)]
    assert.ok(left.some((x) => Math.abs(x) > 0.001), name)
  }
})

test('effects played by the notes of a track or the chords of the song sound as in the mix', async () => {
  const resonators = (role) => [27, RESONATORS, role]
  for (const role of [2 + 2 * 2, 1024 + 2 + 2 * 2, 3]) {
    // Three tracks: noise from one goes through the resonators, and the third has the notes. C, E, G, then A, C, E.
    const plan = planOf([track(1), track(2), track(3)], [clip(0, 1, 0, 2), clip(1, 2, 0, 2)], {
      devices: [[0, ...resonators(role)], [1, ...resonators(role)], [2, ...SYNTH]],
      notes: [[2, 0.1, 0.6, 60], [2, 0.1, 0.6, 64], [2, 0.7, 1.2, 69]],
      lanes: role === 3 ? [[0, 3, 4, 0, 65536 + 145, 0.7, 65536 + 9 * 4096 + 529]] : [],
    })
    const found = await apart(plan, ['Pad', 'Bass', 'Keys'])
    assert.equal(found.names.length, 3)
    assert.ok(found.error < 1e-5, `role ${role}: ${found.error}`)
    // They are played: without notes it sounds different.
    const still = plan.slice()
    for (const i of [0, 1]) still[20 + 3 * 6 + i * 6 + 2] = 0
    assert.ok(difference([found.mixed], mix(still, 0.2, found.mixed[0].length)) > 0.01, `role ${role}`)
  }
})

test('an effect played by the chords of the song is exported while the first track is marked Listen first', async () => {
  const plan = planOf([track(1), track(2)], [clip(0, 1, 0, 2), clip(1, 2, 0, 2)], {
    devices: [[1, 27, RESONATORS, 3]],
    lanes: [[0, 2, 4, 0, 65536 + 145, 0.7, 65536 + 9 * 4096 + 529]],
  })
  const found = await apart(withoutTracks(plan, [1]), ['Pad', 'Bass'])
  assert.deepEqual(found.names, ['02 Bass.wav'])
  assert.ok(found.error < 1e-5, `${found.error}`)
})

test('a group that follows one track adds up, and one that follows a group inside it is named', async () => {
  const names = ['All', 'Band', 'Pad', 'Bass', 'Kick']
  const song = (key, listen = 0) => planOf(
    [track(1, { kind: 1 }), track(2, { kind: 1, out: 0 }), track(3, { out: 1 }), track(4, { out: 1 }), track(5)],
    [clip(2, 1, 0, 2), clip(3, 2, 0.5, 1), clip(4, 3, 0.4, 0.5)],
    { devices: [[0, 2, [...EFFECT.compressor[1].slice(0, -1), listen], 2 + 2 * key]] },
  )
  // Kick is outside the group, and Bass inside it.
  for (const key of [4, 3]) {
    const { uneven, error } = await apart(song(key), names)
    assert.deepEqual(uneven, [])
    assert.ok(error < 1e-5, `${error}`)
  }
  for (const plan of [song(1), song(4, 1)]) {
    const { uneven, note, error } = await apart(plan, names)
    assert.deepEqual(uneven, ['All'])
    assert.match(note, /do not add up to the mix exactly.*"All"/)
    assert.ok(error > 0.01)
  }
  const { stems, mixed } = await apart(song(1), names, { groups: true })
  assert.ok(difference([stems[0], stems[4]], mixed) < 1e-5)
})

test('a stem has the effects in the branches of a Split, also one that follows another track', async () => {
  // A limiter in the lower branch, and in the upper one a compressor that follows the bass.
  const song = (branch) => planOf([track(1), track(2)], [clip(0, 1, 0, 2), clip(1, 2, 0.5, 1)],
    { devices: [[0, ...EFFECT.split], [0, ...EFFECT.limiter, branch], [0, ...EFFECT.compressor, 2 * branch + 4]] })
  const { stems, mixed, error } = await apart(song(65536), ['Pad', 'Bass'])
  const { mixed: inARow } = await apart(song(0), ['Pad', 'Bass'])
  assert.equal(stems.length, 2)
  assert.ok(error < 1e-5, `${error}`)
  assert.ok(difference([inARow], mixed) > 0.01)
})

test('an effect in a branch of a Split is played by the same notes in a stem as in the mix', async () => {
  const branch = 65536
  for (const role of [1024 + 2 + 2 * 2, 3]) {
    const plan = planOf([track(1), track(2), track(3)], [clip(0, 1, 0, 2), clip(1, 2, 0, 2)], {
      devices: [[1, ...EFFECT.split], [1, 27, RESONATORS, branch + role], [2, ...SYNTH]],
      notes: [[2, 0.1, 0.6, 60], [2, 0.7, 1.2, 69]],
      lanes: role === 3 ? [[0, 3, 4, 0, 65536 + 145, 0.7, 65536 + 9 * 4096 + 529]] : [],
    })
    const { mixed, error } = await apart(plan, ['Pad', 'Bass', 'Keys'])
    assert.ok(error < 1e-5, `role ${role}: ${error}`)
    const still = plan.slice()
    still[20 + 3 * 6 + 6 + 2] = branch
    assert.ok(difference([mixed], mix(still, 0.2, mixed[0].length)) > 0.01, `role ${role}`)
  }
})

test('plugins on groups, returns and the main track are in the files that can hold them', async () => {
  // The clips on the group, the return and the main track stand in for what reaches them.
  const plan = planOf(
    [track(1, { kind: 1, gain: 0.5 }), track(2, { out: 0 }), track(3), track(4, { kind: 2 })],
    [clip(0, FIRST_RENDER, 0, 2), clip(1, 1, 0, 2), clip(2, 2, 0, 2), clip(3, FIRST_RENDER, 0.3, 1), clip(4, FIRST_RENDER, 0, 2)],
    { sends: [[1, 3, 0.5]] },
  )
  const only = (...clips) => mix(planOf([track(1), track(2, { gain: 0.5 })], clips), 0, 2 * RATE)
  const settings = { plan, saved: savedOf('Song', ['Band', 'Pad', 'Bass', 'Hall']), bits: 32, range: [0, 2] }
  const { stems, names, note, bare } = await run({ ...settings, groups: true })
  assert.deepEqual(names, ['Groups/01 Band.wav', '02 Pad.wav', '03 Bass.wav', '04 Hall.wav'])
  const expected = [only(clip(1, FIRST_RENDER, 0, 2)), only(clip(1, 1, 0, 2)), only(clip(0, 2, 0, 2)), only(clip(0, FIRST_RENDER, 0.3, 1))]
  for (const [i, stem] of stems.entries()) assert.ok(difference([stem], expected[i]) < 1e-6, names[i])
  assert.deepEqual(bare, ['Band'])
  assert.match(note, /leave out the plugins on "Band"/)
  assert.doesNotMatch(note, /files are the mix/)
  const plain = await run({ ...settings, effects: false })
  assert.deepEqual([plain.names, plain.bare, plain.plugins], [['02 Pad.wav', '03 Bass.wav'], [], false])
})

test('a frozen track is named when effects are to stay out, and automation after the last clip plays on', async () => {
  const saved = savedOf('Song', ['Pad', 'Bass'])
  saved.project.tracks[0].frozen = { sample: 1, seconds: 0, bpm: 120 }
  const plan = planOf([track(1), track(2)], [clip(0, 1, 0, 0.5), clip(1, 2, 0, 0.5)], {
    devices: [[1, ...EFFECT.delay]],
    // The level of the echoes rises after the clips.
    lanes: [[0, 1, 0, 0.5, 0.2, 1.5, 2]],
  })
  const plain = await run({ plan, saved, effects: false })
  assert.equal(plain.frozen, true)
  assert.match(plain.note, /Frozen tracks keep their effects/)
  const { stems, frozen } = await run({ plan, saved, bits: 32 })
  assert.equal(frozen, false)
  const { frames, blocks } = await renderMix(loaded(plan), plan, RATE)
  const expected = [0, 1].map((ch) => Float32Array.from(blocks.flatMap((block) => [...block[ch]])))
  assert.ok(Math.abs(frames - stems[0][0].length) < RATE / 10)
  const length = Math.min(frames, stems[0][0].length)
  const cut = (channels) => channels.map((data) => data.subarray(0, length))
  assert.ok(difference(stems.map(cut), cut(expected)) < 1e-4)
})

test('at another rate than that of the song the stems still add up to the mix', async (t) => {
  // With limiters, a compressor, a synth and a reverb, which sound a little different at every rate.
  const plan = beforeMain([EFFECT.equaliser])
  const samples = new Map([...SAMPLES].map(([id, channels]) => [id, { rate: RATE, channels }]))
  for (const projectRate of [44100, 96000]) {
    for (const [range, settings] of [['song', {}], [[0.3, 0.9], { range: 'selection', start_s: 0.3, end_s: 0.9 }]]) {
      const file = await exportMix({ module, plan, samples, projectRate, settings: { format: 'wav', bits: 32, rate: RATE, ...settings } })
      const expected = readWav(Buffer.concat(file.parts))
      const { stems } = await run({ plan, saved: BAND, projectRate, range, bits: 32 })
      const length = Math.min(expected[0].length, stems[0][0].length)
      assert.ok(Math.max(expected[0].length, stems[0][0].length) - length < RATE / 10, `${expected[0].length} and ${stems[0][0].length}`)
      const cut = (channels) => channels.map((data) => data.subarray(0, length))
      const off = difference(stems.map(cut), cut(expected))
      t.diagnostic(`${projectRate} ${range}: ${off}`)
      assert.ok(off < 1e-4, `${projectRate} ${range}: ${off}`)
    }
  }
})

test('what a motion follows plays in every file that needs it, unheard', async () => {
  // The pan of the first track follows the second, before its effects, and its delay its own sound.
  const plan = planOf([track(1), track(2)], [clip(0, 1, 0, 1.5), clip(1, 2, 0.3, 0.6)], {
    devices: [[0, ...EFFECT.delay]],
    motions: [[0, 0, 1, 7, 1, 0.8, 2, 0.01, 0.1], [1, 0, 5, 7, 1, -0.5, 0, 0, 0.2]],
  })
  const { stems, uneven } = await run({ plan, saved: savedOf('Two', ['One', 'Two']), bits: 32, range: [0, 1.6] })
  assert.deepEqual(uneven, [])
  assert.ok(difference(stems, mix(plan, 0, 1.6 * RATE)) < 1e-6)
  const still = plan.slice(0, plan.length - 20)
  assert.ok(difference(stems, mix(still, 0, 1.6 * RATE)) > 0.01, 'the motions are heard')
})

test('a setting that starts with each note is in the file of its track', async () => {
  const plan = planOf([track(1), track(2)], [clip(1, 2, 0, 1)], {
    devices: [[0, ...SYNTH]], notes: [[0, 0.1, 0.8, 60], [0, 0.35, 1.2, 64]], motions: [[3, 0, 22, 4, 0.5, 0.3, 0]],
  })
  const { stems } = await run({ plan, saved: savedOf('Two', ['One', 'Two']), bits: 32, range: [0, 1.4] })
  assert.ok(difference(stems, mix(plan, 0, 1.4 * RATE)) < 1e-6)
  assert.ok(difference(stems, mix(plan.slice(0, plan.length - 8), 0, 1.4 * RATE)) > 0.01, 'the motion is heard')
})

test('without effects the tracks are plain, and returns stay out', async () => {
  const { stems, names, note, uneven } = await run({ plan: band([EFFECT.compressor]), saved: BAND, bits: 32, effects: false, range: [0, 1.7] })
  assert.deepEqual(names, ['02 Drums.wav', '03 Bass.wav', '04 Keys.wav'])
  assert.deepEqual(uneven, [])
  assert.match(note, /Effects and returns are left out/)
  const plain = band([], { main: 1, devices: [[3, ...SYNTH]], sends: [], motions: MOTIONS.slice(0, 2), lanes: [[0, 0, 0, 0.3, 0.4, 1.2, 1], [0, 3, 1, 0, -1, 1.5, 1]] })
  assert.ok(difference(stems, mix(plain, 0, 1.7 * RATE)) < 1e-6)
})

test('32 tracks with a shared reverb add up to the mix', async () => {
  const tracks = [...Array.from({ length: 32 }, (_, i) => track(i + 1, { gain: 0.1, pan: i / 16 - 1 })), track(33, { kind: 2 })]
  const plan = planOf(tracks, tracks.slice(0, 32).map((_, i) => clip(i, 1 + (i % 3), i / 64, 0.5)), {
    devices: [[32, ...EFFECT.reverb]], sends: tracks.slice(0, 32).map((_, i) => [i, 32, 0.5]),
  })
  const { stems, count } = await run({ plan, saved: savedOf('Many', tracks.map((_, i) => `Track ${i}`)), bits: 32, range: [0, 1] })
  assert.equal(count, 33)
  assert.ok(difference(stems, mix(plan, 0, RATE)) < 1e-5)
})

test('what cannot be exported is refused in plain words', async () => {
  const one = [clip(0, 1, 0, 1)]
  const refuse = (plan, message, options) => assert.rejects(() => run({ plan, ...options }), message)
  await refuse(planOf([track(1)], []), /nothing to export/)
  await refuse(planOf([track(1, { audible: 0 })], one), /No track can be heard/)
  await refuse(planOf([track(1)], one), /Set a loop/, { range: 'loop' })
  await refuse(planOf([track(1)], [clip(0, 1, 0, 30000)]), /over 4 GB/)
  const full = Array.from({ length: 256 }, (_, i) => track(i + 1, { kind: i === 255 ? 2 : 0 }))
  await refuse(planOf(full, one, { sends: [[0, 255, 1]] }), /256 tracks leaves no room/)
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

test('notes that bend on their own do so in the files, too', async () => {
  const lanes = [[6, 1, 0, 0, 0, 0.5, 7], [6, 2, 0, 0, -3]]
  const song = (lanes) => planOf([track(1), track(2), track(3)], [clip(0, 1, 0, 0.6)],
    { devices: [[1, ...SYNTH], [2, ...SYNTH]], notes: [[1, 0.1, 1.2, 60], [1, 0.3, 1.2, 64], [2, 0.2, 1, 50]], lanes })
  const whole = mix(song(lanes), 0, 2 * RATE)
  assert.ok(difference([mix(song([]), 0, 2 * RATE)], whole) > 0.05)
  const { stems } = await run({ plan: song(lanes), saved: savedOf('Song', ['Drums', 'Keys', 'Bass']), bits: 32, range: [0, 2] })
  assert.ok(difference(stems, whole) < 1e-6)
})

test('wheels in the notes and lines in the clips are in the files as they are in the mix', async () => {
  const wheels = [[3, 1, 0, 0, 0, 0.8, 1], [3, 1, 1, 0, 0.7]]
  const lines = [[5, 1, 0, 0.6, 0, 1.7, 1.5], [5, 2, 0, 0, 1, 1.5, 0]]
  const song = (lanes) => planOf([track(1), track(2), track(3)], [clip(0, 1, 0, 0.6), clip(0, 2, 0.6, 1), clip(2, 3, 0, 1.5)],
    { devices: [[1, ...SYNTH]], notes: [[1, 0.1, 1.2, 60]], lanes })
  const whole = mix(song([...wheels, ...lines]), 0, 2 * RATE)
  for (const lanes of [wheels, lines]) assert.ok(difference([mix(song(lanes), 0, 2 * RATE)], whole) > 0.05)
  const { stems, names } = await run({ plan: song([...wheels, ...lines]), saved: savedOf('Song', ['Drums', 'Keys', 'Bass']), bits: 32, range: [0, 2] })
  assert.equal(names.length, 3)
  assert.ok(difference(stems, whole) < 1e-6)
})

test('with Main bypassed the files are the mix, and the chains of a rack are in the files of its tracks', async () => {
  const n = 8
  // The group plays to Main only through the two chains of its rack and their sum, which sends to the hall as Pad does.
  const onGroup = (main, onMain) => planOf(
    [track(1, { kind: 1, gain: 0 }), track(2, { out: 0 }), track(3, { out: 0, pan: 0.3 }), track(4),
      track(5, { kind: 2, gain: 0 }), track(6, { kind: 2, gain: 0 }), track(7, { kind: 2, gain: 0.7 }), track(8, { kind: 2 })],
    [clip(1, 1, 0, 2), clip(2, 2, 0.3, 1), clip(3, 3, 0, 1.5)],
    {
      main,
      devices: [[4, ...EFFECT.equaliser], [5, ...EFFECT.delay], [7, ...EFFECT.reverb], ...onMain],
      sends: [[0, 4 + n, 1], [0, 5 + n, 1], [3, 7, 0.5], [4, 6 + n, 0.5], [5, 6 + n, 0.25], [6, 7, 0.4]],
      lanes: [[2, 3, 0, 0.2, 0.5, 1.2, 0.1]],
    },
  )
  // A rack on Main: the group of all tracks and the hall both feed its chains.
  const onMain = planOf(
    [track(1, { kind: 1, gain: 0 }), track(2, { out: 0 }), track(3, { out: 0 }), track(4, { kind: 2, gain: 0 }), track(5, { kind: 2, gain: 0 }),
      track(6, { kind: 2, gain: 0 }), track(7, { kind: 2, gain: 0 }), track(8, { kind: 2 })],
    [clip(1, 1, 0, 2), clip(2, 3, 0, 1.5)],
    {
      devices: [[3, ...EFFECT.reverb], [5, ...EFFECT.equaliser], [6, ...EFFECT.delay]],
      sends: [[0, 4 + n, 1], [1, 3, 0.5], [3, 4 + n, 0.7], [4, 5 + n, 1], [4, 6 + n, 1], [5, 7 + n, 0.5], [6, 7 + n, 0.4]],
      lanes: [[2, 2, 0, 0.2, 0.5, 1.2, 0.1]],
    },
  )
  const songs = [
    [onGroup(0.5, [[8, ...EFFECT.equaliser]]), onGroup(1, []), ['Band', 'Drums', 'Bass', 'Pad', 'Low', 'High', 'Sum', 'Hall'], ['02 Drums.wav', '03 Bass.wav', '04 Pad.wav', '08 Hall.wav']],
    [onMain, onMain, ['All', 'Drums', 'Pad', 'Hall', 'In', 'Low', 'High', 'Sum'], ['02 Drums.wav', '03 Pad.wav', '04 Hall.wav']],
  ]
  for (const [plan, bypassed, titles, files] of songs) {
    const song = { plan, saved: savedOf('Rack', titles), bits: 32, range: [0.2, 1.4] }
    const { stems, names, note, uneven } = await run(song)
    assert.deepEqual([names, uneven], [files, []])
    for (const [i, stem] of stems.entries()) assert.ok(peakOf(stem) > 0.01, names[i])
    assert.ok(difference(stems, mix(bypassed, 0.2, Math.round(1.2 * RATE))) < 1e-5)
    assert.match(note, /chains of a rack, are in its files: .*"Low", "High"/)
    const plain = await run({ ...song, effects: false })
    for (const [i, stem] of plain.stems.entries()) assert.ok(peakOf(stem) > 0.01, plain.names[i])
  }
})

test('the text file names the tracks that are heard only in the plugins of a rack', async () => {
  // Drums and Bass reach Main only through Sum, whose finished sound stands for them. Pad also sends there.
  const plan = planOf(
    [track(1, { gain: 0 }), track(2, { gain: 0 }), track(3), track(4, { kind: 2 })],
    [clip(0, 1, 0, 1), clip(1, 2, 0, 1), clip(2, 3, 0, 1), clip(3, FIRST_RENDER, 0, 1)],
    { sends: [[0, 3 + 4, 1], [1, 3 + 4, 1], [2, 3, 0.5]] },
  )
  const { stems, note } = await run({ plan, saved: savedOf('Rack', ['Drums', 'Bass', 'Pad', 'Sum']), bits: 32, range: [0, 1] })
  assert.deepEqual(stems.map((stem) => peakOf(stem) > 0.01), [false, false, true, true])
  assert.match(note, /^"Drums", "Bass": silent in their own files\. .*the return "Sum"/m)
})

test('a chain that squeezes several tracks together is named', async () => {
  const plan = planOf([track(1, { gain: 0 }), track(2, { gain: 0 }), track(3, { kind: 2 })], [clip(0, 1, 0, 1), clip(1, 2, 0, 1)], {
    devices: [[2, ...EFFECT.compressor]], sends: [[0, 5, 1], [1, 5, 1]],
  })
  const { names, uneven } = await run({ plan, saved: savedOf('Squeezed', ['A', 'B', 'Glue']), range: [0, 1] })
  assert.deepEqual([names, uneven], [['01 A.wav', '02 B.wav'], ['Glue']])
})
