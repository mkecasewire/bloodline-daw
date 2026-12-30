// Run after `node tools/build.mjs engine`: node --test web/wav-place.test.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { decodeWaveBlob } from './decode.js'
import { exportStems } from './stems.js'
import { readTags } from './tags.js'
import { alloc, instantiate } from './wasm.js'
import { aiffPlace, broadcast, toAiff, wavHead, wavPlace } from './wav-place.js'
import { encodeWav, exportFiles } from './wav.js'

const RATE = 48000
const module = new WebAssembly.Module(await readFile(new URL('../dist/engine.wasm', import.meta.url)))
const wave = Float32Array.from({ length: 4 * RATE }, (_, i) => 0.6 * Math.sin(i * i * 0.0001))
const samples = new Map([[1, { rate: RATE, channels: [wave, wave.map((v) => v / 2)] }]])
// One track with four seconds of sound from second 1 on, and a loop from 1.5 to 3.5 s.
const plan = Float64Array.from([2, 120, 3, 1, 1, 1.5, 3.5, 1, 1, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1, 1, 0, 1, 0, 1, 0, 1, 1, 0, 4, 1, 0, 0, 1, 0])
const markers = [{ name: 'Anfang', s: 0 }, { name: 'Straße', s: 2 }, { name: 'Übergang', s: 3 }, { name: '月光', s: 4.5 }, { name: 'Late', s: 90 }]
const run = (settings) => exportFiles({
  module, plan, samples, projectRate: RATE, settings: { range: 'song', format: 'wav', bits: 24, name: 'Untitled', bpm: 120, markers, place: true, ...settings },
}).then(({ files }) => files)
const whole = ({ parts }) => Buffer.concat(parts)

/** The chunks of a WAV or AIFF file by name, read without our own code. Fails if they do not fill the file. */
function chunksOf(file) {
  const big = file.toString('latin1', 0, 4) === 'FORM'
  const u32 = (at) => (big ? file.readUInt32BE(at) : file.readUInt32LE(at))
  assert.equal(u32(4), file.length - 8)
  const found = new Map()
  let at = 12
  while (at < file.length) {
    const size = u32(at + 4)
    // Of two lists, the one with names comes before the one with the title.
    const name = file.toString('latin1', at, at + 4)
    if (!found.has(name)) found.set(name, file.subarray(at + 8, at + 8 + size))
    at += 8 + size + (size % 2)
  }
  assert.equal(at, file.length)
  return found
}

function cuesOf(chunks) {
  const [cue, list] = [chunks.get('cue '), chunks.get('LIST')]
  if (!cue) return []
  assert.equal(cue.length, 4 + 24 * cue.readUInt32LE(0))
  const names = new Map()
  for (let at = 4; at < list.length;) {
    const size = list.readUInt32LE(at + 4)
    assert.equal(list[at + 8 + size - 1], 0)
    names.set(list.readUInt32LE(at + 8), list.toString('utf8', at + 12, at + 8 + size - 1))
    at += 8 + size + (size % 2)
  }
  return Array.from({ length: cue.readUInt32LE(0) }, (_, i) => {
    const point = cue.subarray(4 + 24 * i)
    assert.equal(point.readUInt32LE(4), point.readUInt32LE(20))
    return [names.get(point.readUInt32LE(0)), point.readUInt32LE(20)]
  })
}

const timeOf = (chunks) => Number(chunks.get('bext').readBigUInt64LE(338))
const tempoOf = (chunks) => chunks.get('acid')?.readFloatLE(20)

test('a song carries its time, tempo and named parts, and the sound is the same bit for bit', async () => {
  for (const bits of [16, 24, 32]) {
    const [file] = await run({ bits })
    const [bare] = await run({ bits, place: false })
    const [chunks, plain] = [chunksOf(whole(file)), chunksOf(whole(bare))]
    assert.deepEqual([...plain.keys()], ['fmt ', ...(bits === 32 ? ['fact'] : []), 'data'].concat([...plain.keys()].filter((k) => k === 'id3 ')))
    assert.ok(chunks.get('data').equals(plain.get('data')))
    assert.deepEqual([timeOf(chunks), tempoOf(chunks), chunks.has('smpl')], [0, 120, false])
    assert.deepEqual(cuesOf(chunks), [['Anfang', 0], ['Straße', 96000], ['Übergang', 144000], ['月光', 216000]])
    // One shot, with the beats of its length in bars of three.
    const acid = chunks.get('acid')
    assert.deepEqual([acid.readUInt32LE(0), acid.readUInt32LE(12), acid.readUInt16LE(16), acid.readUInt16LE(18)], [1, 10, 4, 3])
  }
})

test('a loop has its ends and its key, at any rate, and a changing tempo is left out', async () => {
  const [file] = await run({ range: 'loop', rate: 44100, key: 'F#m' })
  const chunks = chunksOf(whole(file))
  const smpl = chunks.get('smpl')
  assert.equal(file.frames, 88200)
  assert.deepEqual([smpl.readUInt32LE(8), smpl.readUInt32LE(12), smpl.readUInt32LE(28), smpl.readUInt32LE(44), smpl.readUInt32LE(48)], [22676, 66, 1, 0, 88199])
  assert.deepEqual([timeOf(chunks), chunks.get('acid').readUInt32LE(0), chunks.get('acid').readUInt16LE(4), chunks.get('acid').readUInt32LE(12)], [66150, 6, 66, 4])
  assert.deepEqual(cuesOf(chunks), [['Straße', 22050], ['Übergang', 66150]])
  assert.equal(chunksOf(whole((await run({ bpm: 0 }))[0])).has('acid'), false)
})

test('bars of eighths stay so', () => {
  const chunks = Buffer.from(wavPlace({ rate: RATE, start: 0, frames: RATE, bpm: 120, signature: 7 + 256 * 8 + 8192 * 21 }))
  assert.deepEqual([chunks.readUInt16LE(24), chunks.readUInt16LE(26)], [8, 7])
})

test('each part begins where the one before ends', async () => {
  const parts = [{ name: 'A', start_s: 0, end_s: 2, bpm: 90 }, { name: 'B', start_s: 2, end_s: 5, bpm: 0 }]
  for (const rings of [false, true]) {
    const files = (await run({ range: 'parts', parts, rings })).map((file) => chunksOf(whole(file)))
    assert.deepEqual(files.map(timeOf), [0, 96000])
    assert.deepEqual(files.map(tempoOf), [90, undefined])
    assert.deepEqual(cuesOf(files[1])[0], ['Straße', 0])
  }
})

test('AIFF has the same sound the other way round, with the parts and the loop as markers', async () => {
  const x = instantiate(module)
  for (const bits of [16, 24, 32]) {
    const settings = { range: 'loop', bits, key: 'Bb', title: 'Nächte', artist: 'Ada' }
    const [wav, aiff] = await run({ ...settings, also: ['aiff'] })
    const [ours, theirs] = [chunksOf(whole(aiff)), chunksOf(whole(wav)).get('data')]
    const sound = Buffer.from(ours.get('SSND').subarray(8))
    if (bits === 24) for (let i = 0; i < sound.length; i += 3) [sound[i], sound[i + 2]] = [sound[i + 2], sound[i]]
    else sound[bits === 16 ? 'swap16' : 'swap32']()
    assert.ok(sound.equals(theirs))
    assert.deepEqual([ours.get('COMM').readUInt32BE(2), ours.get('COMM').readUInt16BE(6)], [96000, bits])
    assert.equal(ours.get('NAME').toString(), 'Nächte')
    assert.equal(ours.get('INST')[0], 70)
    const read = await decodeWaveBlob(x, new Blob([whole(aiff)]), RATE)
    const back = await decodeWaveBlob(x, new Blob([whole(wav)]), RATE)
    assert.deepEqual([read.container, read.recovered, read.recorded, back.recorded], [bits === 32 ? 4 : 3, false, -1, 1.5])
    assert.deepEqual(read.channels, back.channels)
    assert.deepEqual((({ title, artist, bpm }) => [title, artist, bpm])(await readTags(new File([whole(aiff)], 'a.aiff'))), ['Nächte', 'Ada', 120])
  }
})

test('every track on its own says where it begins, and its sound stays', async () => {
  const names = { project: { name: 'Lied', tracks: [{ id: 1, name: 'Flöte' }] } }
  const options = { module, rate: RATE, plan, saved: names, sample: async (id) => samples.get(id), range: [1.5, 3.5] }
  const inside = async (place) => {
    const zip = Buffer.from(await (await exportStems({ ...options, place })).file.arrayBuffer())
    const at = zip.indexOf('RIFF')
    return chunksOf(zip.subarray(at, at + 8 + zip.readUInt32LE(at + 4)))
  }
  const [placed, bare] = [await inside({ markers, bpm: 120 }), await inside(null)]
  assert.deepEqual([...bare.keys()], ['fmt ', 'data'])
  assert.ok(placed.get('data').equals(bare.get('data')))
  assert.equal(timeOf(placed), 72000)
  assert.ok(placed.get('bext').toString('utf8', 0, 256).startsWith('Lied - Flöte\0'))
  assert.deepEqual(cuesOf(placed), [['Straße', 24000], ['Übergang', 72000]])
})

test('a file over 4 GB becomes RF64, which our reader opens by its beginning', () => {
  const x = instantiate(module)
  const open = (frames) => {
    const size = frames * 6
    const head = wavHead({ rate: RATE, bits: 24, size, frames, before: broadcast('Long', RATE), after: 100 })
    const total = head.length + size + 100
    const at = alloc(x, head.length)
    new Uint8Array(x.memory.buffer, at, head.length).set(head)
    const handle = x.bl_wave_open(at, head.length, BigInt(total))
    const out = alloc(x, 72)
    assert.equal(x.bl_wave_info(handle, out, 9), 9)
    const info = [...new Float64Array(x.memory.buffer, out, 9)]
    x.bl_wave_close(handle)
    return { head: Buffer.from(head), total, info }
  }
  const large = open(900_000_000)
  assert.equal(large.head.toString('latin1', 0, 4), 'RF64')
  assert.deepEqual([large.head.readUInt32LE(4), large.head.readUInt32LE(large.head.length - 4)], [0xffffffff, 0xffffffff])
  assert.deepEqual([20, 28, 36].map((at) => Number(large.head.readBigUInt64LE(at))), [large.total - 8, 5_400_000_000, 900_000_000])
  assert.deepEqual(large.info, [1, RATE, 2, 24, large.head.length, 900_000_000, 0, 0, 1])
  const small = open(700_000_000)
  assert.equal(small.head.toString('latin1', 0, 4), 'RIFF')
  assert.deepEqual([small.info[0], small.info[5]], [0, 700_000_000])
  assert.throws(() => toAiff([null], { rate: RATE, bits: 24, frames: 900_000_000 }), /too long for an AIFF/)
})

test('names that are long, empty or strange keep the files whole', async () => {
  const file = { rate: RATE, start: 0, frames: 10 }
  const strange = [{ name: 'ü'.repeat(300), s: 0 }, { name: '', s: 0 }, { name: 'a\0b\n', s: 0 }, { name: '\ud800', s: 0 }]
  const wav = Buffer.concat([wavHead({ rate: RATE, bits: 16, size: 0, after: wavPlace({ ...file, markers: strange }).length }), wavPlace({ ...file, markers: strange })])
  assert.deepEqual(cuesOf(chunksOf(wav)).map(([name]) => name), ['ü'.repeat(300), '', 'a b ', '\ufffd'])
  const mark = Buffer.from(aiffPlace({ ...file, markers: strange }))
  // 254 letters of two bytes are too many, so 127 remain.
  assert.deepEqual([mark.readUInt16BE(8), mark[16], mark.readUInt32BE(4)], [4, 254, mark.length - 8])
  assert.equal(broadcast('ü'.repeat(300), 0).length, 610)
})

/** The files that `wave/place_tests.blood` reads: the two must stay the same, so that writer and reader fit together. */
async function shared() {
  const mix = { blocks: [[Float32Array.of(0, 0.5, -0.5, 0.25, 1), Float32Array.of(1, 0, -1, 0.5, 0)]], frames: 5, peak: 1 }
  const place = { rate: RATE, start: 2 ** 33 + 5, frames: 5, markers: [{ name: 'Straße', s: (2 ** 33 + 6) / RATE }, { name: 'Ü', s: (2 ** 33 + 9) / RATE }], bpm: 120.5, key: 'Bb', loop: true }
  const wav = await encodeWav(mix, RATE, { bits: 24, before: broadcast('Nächte', place.start), after: wavPlace(place) })
  const aiff = toAiff(await encodeWav(mix, RATE, { bits: 24 }), { rate: RATE, bits: 24, frames: 5, extra: aiffPlace(place) })
  return [wav, aiff].map((parts) => Buffer.concat(parts))
}

test('the bytes are those that the tests of the reader open', async () => {
  const text = await readFile(new URL('../wave/place_tests.blood', import.meta.url), 'utf8')
  const known = [...text.matchAll(/fn placed_\w+\(\)[^{]*\{([^}]*)\}/g)].map(([, body]) => Buffer.from([...body.matchAll(/"([0-9a-f]+)"/g)].map(([, hex]) => hex).join(''), 'hex'))
  assert.deepEqual(known, await shared())
})

test('other programs read the time, the title and the parts', async (t) => {
  if (spawnSync('ffprobe', ['-version']).status !== 0) return t.skip('ffprobe is not installed')
  const folder = await mkdtemp(join(tmpdir(), 'bloodline-place-'))
  t.after(() => rm(folder, { recursive: true }))
  for (const file of await run({ range: 'loop', title: 'Nacht', also: ['aiff'], bits: 32 })) {
    const path = join(folder, 'a.' + file.format)
    await writeFile(path, whole(file))
    const { stdout, stderr } = spawnSync('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', path], { encoding: 'utf8' })
    assert.equal(stderr, '')
    const { format, streams } = JSON.parse(stdout)
    assert.deepEqual([streams[0].duration_ts, streams[0].channels, format.tags.title], [96000, 2, 'Nacht'])
    if (file.format === 'wav') assert.equal(format.tags.time_reference, '72000')
  }
})

if (process.argv.includes('--print')) for (const file of await shared()) console.log(file.toString('hex'))
