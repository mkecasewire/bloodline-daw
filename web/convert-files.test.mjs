// Run after `node tools/build.mjs engine master`: node --test web/convert-files.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { convertFile, createConvertFiles, describe, describeChanges } from './convert-files.js'
import { decodeWaveBlob } from './decode.js'
import { aiffTags, join, wavTags } from './file-tags.js'
import { unzip } from './reaper.js'
import { readTags } from './tags.js'
import { instantiate } from './wasm.js'
import { toAiff, wavPlace } from './wav-place.js'
import { encodeWav } from './wav.js'

const wasm = await readFile(new URL('../dist/engine.wasm', import.meta.url))
const master = await readFile(new URL('../dist/master.wasm', import.meta.url))
const x = instantiate(new WebAssembly.Module(wasm))
const CHOICES = { format: 'wav', bits: 24, bitrate: 192000, rate: 0, sides: 'keep', goal: 0, ceiling: -1, hold: false, cut: 0, fade: 0 }

/** A tone with silence before and after it, as the parts of a file. */
async function sound({ rate = 44100, seconds = 3, quiet = 0, level = 0.1, right = level, mono = false, bits = 16, after }) {
  const side = (gain) => Float32Array.from({ length: Math.round((seconds + 2 * quiet) * rate) }, (_, i) => {
    const t = i / rate - quiet
    return t < 0 || t >= seconds ? 0 : gain * Math.cos(2 * Math.PI * 441 * t)
  })
  const left = side(level)
  return encodeWav({ blocks: [[left, side(right)]], frames: left.length, peak: level, mono }, rate, { bits, after })
}
const wave = async (name, of) => new File(await sound(of), name)
const convert = async (file, settings) => {
  // Node cannot make a cover smaller.
  const { picture, ...tags } = await readTags(file.slice(), { all: true })
  return convertFile({ wasm, master, file, tags, settings: { ...CHOICES, ...settings } })
}
const heard = (file) => convertFile({ wasm, file })

/** The panel without an app: `news` has all that it was told. */
function panel(plan, more = {}, notify = () => {}) {
  const news = []
  const saved = []
  const files = createConvertFiles({
    app: { tell: (one) => { news.push(one); notify(one) }, plan: () => ({ ...CHOICES, ...plan }), takes: () => true },
    loadEngine: async () => wasm, loadMaster: async () => master, download: (blob, name) => saved.push({ blob, name }), make: convertFile, pickFolder: null,
    decode: async () => { throw Error('it is damaged, or the browser cannot read this kind of file') }, ...more,
  })
  const last = (id) => news.flatMap(({ files = [] }) => files).filter((one) => one.id === id).at(-1)
  return { files, news, saved, last }
}

test('files are equally loud afterwards, at the new rate and depth, and a broken one does not stop the rest', async () => {
  const sources = [
    await wave('1 Loud.wav', { level: 0.5 }),
    new File(['RIFF\0\0\0\0WAVE and then nothing'], '2 Broken.wav'),
    await wave('3 Quiet.wav', { rate: 96000, level: 0.02, mono: true, bits: 24 }),
  ]
  const before = await Promise.all(sources.map(async (file) => Buffer.from(await file.arrayBuffer())))
  const { files, news, saved, last } = panel({ rate: 48000, goal: -16, to: 'zip', files: [{ id: 1, path: '01 Loud' }, { id: 2, path: '02 Broken' }, { id: 3, path: '03 Quiet' }] })
  await files.add(sources)
  assert.match(last(1).about, /^3\.00 s · 44\.1 kHz · 16-bit · Stereo · −\d+\.\d LUFS$/)
  assert.match(last(3).about, /^3\.00 s · 96 kHz · 24-bit · Mono/)
  assert.equal(last(2).stage, 'failed')
  await files.perform(1)
  assert.deepEqual([news.at(-1).state, news.at(-1).note], [2, '2 files saved in Converted files.zip. 1 file could not be converted: the list says why.'])
  assert.match(last(2).about, /^Not converted: it is damaged/)
  const entries = await unzip(saved[0].blob)
  assert.deepEqual(entries.map(({ name }) => name), ['01 Loud.wav', '03 Quiet.wav'])
  for (const [i, entry] of entries.entries()) {
    const made = await heard(new File([await entry.arrayBuffer()], entry.name))
    assert.ok(Math.abs(made.loudness + 16) < 0.2, `${entry.name}: ${made.loudness} LUFS`)
    assert.deepEqual([made.rate, made.bits, made.sides, made.seconds], [48000, 24, i ? 1 : 2, 3])
  }
  for (const [i, file] of sources.entries()) assert.ok(before[i].equals(Buffer.from(await file.arrayBuffer())))
})

test('peaks stay under their ceiling, and the list says that this kept a file from its goal', async () => {
  const made = await convert(await wave('a.wav', { level: 0.5, right: 0 }), { goal: -5, ceiling: -3 })
  assert.ok(made.held && describe(made).endsWith('held by its peaks'))
  const { peak, loudness } = await heard(made.blob)
  assert.ok(peak <= -2.95 && peak > -3.2 && Math.abs(loudness - made.loudness) < 0.1, `${peak} dBTP, ${loudness} LUFS`)
})

/** A quiet tone with a short, loud knock twice a second. */
async function knocks({ rate = 44100, seconds = 6, mono = false } = {}) {
  const left = Float32Array.from({ length: seconds * rate }, (_, i) => {
    const t = i / rate
    const since = t % 0.5
    return 0.1 * Math.sin(2 * Math.PI * 330 * t) + (since < 0.01 ? 0.85 * Math.sin(2 * Math.PI * 900 * since) * (1 - since / 0.01) : 0)
  })
  return new File(await encodeWav({ blocks: [[left, left]], frames: left.length, peak: 1, mono }, rate, { bits: 24 }), 'knocks.wav')
}

test('a file with high peaks meets its loudness when they are held, and the list says by how much', async () => {
  const plan = { goal: -14, to: 'files', files: [{ id: 1, path: 'a' }] }
  for (const [mono, rate] of [[false, 0], [true, 48000]]) {
    const file = await knocks({ mono })
    const open = await convert(file, { goal: -14, rate })
    assert.ok(open.held && open.loudness < -16 && describeChanges(open) === '', `${open.loudness} LUFS without the limiter`)
    const { saved, files, last } = panel({ ...plan, rate, hold: true })
    await files.add([file])
    await files.perform(1)
    const made = await heard(saved[0].blob)
    assert.ok(Math.abs(made.loudness + 14) < 0.5 && made.peak <= -0.95, `${made.loudness} LUFS, ${made.peak} dBTP`)
    assert.deepEqual([made.seconds, made.sides], [6, mono ? 1 : 2])
    assert.match(last(1).about, /−1[34]\.\d LUFS$/)
    const [, by] = /^Peaks held by (\d+\.\d) dB\.$/.exec(last(1).more)
    assert.ok(by > 1 && by < 12, last(1).more)
  }
  // 50 ms are too short for the meter, but the peak in them is held all the same.
  const short = await convert(await knocks({ seconds: 0.05 }), { goal: -8, hold: true })
  assert.ok(short.peaks > 1 && (await heard(short.blob)).peak <= -0.95)
  // A file with room for its loudness is the same with and without the tick.
  const quiet = await wave('a.wav', { level: 0.05 })
  const [off, on] = await Promise.all([false, true].map(async (hold) => Buffer.from(await (await convert(quiet, { goal: -16, hold })).blob.arrayBuffer())))
  assert.ok(off.equals(on))
})

test('markers and all loops go from WAV to WAV, markers and one loop to AIFF, and the list names what is lost', async () => {
  const loops = [{ start: 30000, end: 60000, kind: 1, times: 3 }, { start: 44100, end: 50000, kind: 0, times: 0 }]
  const place = { rate: 44100, start: 0, frames: 88200, loop: { start: 22050, end: 66150 }, loops, note: 57, markers: [{ name: 'Vers ä', s: 0.6 }, { name: 'In the silence', s: 0.1 }, { name: 'End', s: 1.5 }] }
  const chapters = [{ start_s: 0, end_s: 1, name: 'One' }]
  const picture = { data: Uint8Array.of(255, 216, 255, 217), width: 1, height: 1 }
  const file = new File(await sound({ seconds: 1, quiet: 0.5, after: join(wavPlace(place), wavTags({ title: 'x', chapters, picture })) }), 'x.wav')
  const lossOf = async (from, settings) => describeChanges(await convert(from, settings))
  const wav = await convert(file, { rate: 88200 })
  const tags = await readTags(wav.blob, { all: true })
  assert.deepEqual(tags.markers, [{ name: 'Vers ä', frame: 52920 }, { name: 'In the silence', frame: 8820 }, { name: 'End', frame: 132300 }])
  assert.deepEqual([tags.loop, tags.loops], [{ start: 44100, end: 132300 }, [{ start: 60000, end: 120000, kind: 1, times: 3 }, { start: 88200, end: 100000, kind: 0, times: 0 }]])
  assert.equal(describeChanges(wav), 'Lost: the chapters, 1 picture.')
  const aiff = await convert(file, { format: 'aiff', cut: -60 })
  const { markers, loop } = await readTags(aiff.blob, { all: true })
  // The silence before 0.495 s is gone, with the marker in it.
  assert.deepEqual([markers, loop], [[{ name: 'Vers ä', frame: 4631 }, { name: 'End', frame: 44321 }], { start: 221, end: 44321 }])
  assert.equal(describeChanges(aiff), 'Lost: 1 marker, 2 loops, the chapters, 1 picture.')
  // From AIFF the ends of the loop are no markers.
  assert.equal(await lossOf(aiff.blob, { format: 'aiff' }), '')
  assert.equal(await lossOf(aiff.blob, { format: 'flac' }), 'Lost: 2 markers, 1 loop.')
})

test('more than two channels are said to be lost', async () => {
  const wav = Buffer.concat(await sound({ seconds: 0.5 }))
  // The same bytes read as four channels are half as long.
  wav.writeUInt16LE(4, 22)
  wav.writeUInt32LE(44100 * 8, 28)
  wav.writeUInt16LE(8, 32)
  const made = await convert(new File([wav], 'a.wav'))
  assert.deepEqual([made.sides, describeChanges(made)], [2, 'Lost: 2 of 4 channels.'])
})

test('silence at both ends goes, the ends fade, and stereo becomes mono', async () => {
  const made = await convert(await wave('a.wav', { quiet: 0.5, seconds: 1, right: 0 }), { cut: -60, fade: 20, sides: 'mono' })
  assert.ok(Math.abs(made.seconds - 1.01) < 0.001)
  const { channels } = await decodeWaveBlob(x, made.blob, 0)
  assert.equal(channels.length, 1)
  const peak = (from, to) => channels[0].subarray(from * 44100, to * 44100).reduce((most, v) => Math.max(most, Math.abs(v)), 0)
  assert.ok(peak(0, 0.008) < 0.021 && Math.abs(peak(0.1, 0.9) - 0.05) < 0.001 && peak(1.005, 1.01) < 0.013)
  // Nothing but silence stays as long as it was.
  assert.equal((await convert(await wave('b.wav', { level: 0, seconds: 1 }), { cut: -60, goal: -16 })).seconds, 1)
})

test('the fades of a mono file, and of stereo that becomes mono, are applied once', async () => {
  for (const [of, sides] of [[{ mono: true }, 'keep'], [{}, 'mono']]) {
    const file = await wave('a.wav', { seconds: 1, level: 0.5, bits: 32, ...of })
    const { channels: [before] } = await decodeWaveBlob(x, file, 0)
    const { channels: [after] } = await decodeWaveBlob(x, (await convert(file, { fade: 100, bits: 32, sides })).blob, 0)
    // A tenth of a second has 4410 frames; the tone is at a peak in the middle of it, at frame 2200.
    assert.ok(Math.abs(after[2200] / before[2200] - 2200 / 4410) < 0.001, `${after[2200] / before[2200]} of the level in the middle`)
  }
})

test('details, the loop and the root move to the new file, at its rate', async () => {
  const details = { title: 'Größe', artist: 'Ada', album: 'Tests', year: '2026', track: 3, tracks: 9, bpm: 96, key: 'F#m' }
  const place = { rate: 44100, start: 0, frames: 88200, loop: { start: 22050, end: 66150 }, note: 57 }
  const file = new File(await sound({ seconds: 1, quiet: 0.5, after: join(wavPlace(place), wavTags(details)) }), 'x 120bpm.wav')
  for (const format of ['wav', 'aiff', 'flac']) {
    const { blob, seconds } = await convert(file, { format, rate: 48000, cut: -60, fade: 100 })
    const tags = await readTags(blob, { all: true })
    assert.deepEqual([tags.title, tags.artist, tags.album, tags.year, tags.track, tags.tracks, tags.bpm, tags.key], ['Größe', 'Ada', 'Tests', '2026', 3, 9, 96, { tonic: 6, minor: true }])
    if (format === 'flac') continue
    assert.ok(Math.abs(seconds - 1.01) < 0.001)
    // The silence before 0.495 s is gone, and the loop, which begins at 0.5 s, comes after it.
    assert.deepEqual([tags.loop, tags.note], [{ start: 241, end: 48241 }, 57])
    if (format === 'aiff') assert.deepEqual((await readTags((await convert(blob)).blob, { all: true })).loop, tags.loop)
  }
  const old = new File(toAiff(await sound({ bits: 16 }), { rate: 44100, bits: 16, frames: 132300, extra: aiffTags({ title: 'Old' }) }), 'old.aif')
  assert.equal((await readTags((await convert(old)).blob)).title, 'Old')
})

test('a loop from a library keeps its beats unless something is cut off', async () => {
  const file = new File(await sound({ seconds: 2, after: wavPlace({ rate: 44100, start: 0, frames: 88200, bpm: 120, loop: true, key: 'A' }) }), 'x.wav')
  const read = async (settings) => (await readTags((await convert(file, settings)).blob, { all: true })).acid
  const { acid } = await readTags(file, { all: true })
  assert.deepEqual(await read({ rate: 48000 }), acid)
})

test('Stop ends the work in the middle: what has been saved stays, and the file goes back to what it was', async () => {
  let files
  const made = panel({ to: 'files', files: [1, 2, 3].map((id) => ({ id, path: `${id}` })) }, {
    make: (job, _, signal) => {
      if (job.settings && made.saved.length === 1) files.perform(-1)
      signal.throwIfAborted()
      return convertFile(job)
    },
  })
  files = made.files
  await files.add(await Promise.all(['a.wav', 'b.wav', 'c.wav'].map((name) => wave(name, { seconds: 0.5 }))))
  await files.perform(1)
  assert.deepEqual(made.saved.map(({ name }) => name), ['1.wav'])
  assert.deepEqual([made.news.at(-1).state, made.news.at(-1).note, made.last(2).stage, made.last(3).stage], [0, 'Stopped. 1 file had been saved.', 'read', 'read'])
})

test('a ZIP that is stopped in the middle holds the files that are finished', async () => {
  let files
  let begun = 0
  const made = panel({ to: 'zip', files: [1, 2, 3].map((id) => ({ id, path: `${id}` })) }, {
    make: (job, _, signal) => {
      if (job.settings && ++begun === 2) files.perform(-1)
      signal.throwIfAborted()
      return convertFile(job)
    },
  })
  files = made.files
  await files.add(await Promise.all(['a.wav', 'b.wav', 'c.wav'].map((name) => wave(name, { seconds: 0.5 }))))
  assert.deepEqual([made.last(1).seconds, made.last(1).rate, made.last(1).sides], [0.5, 44100, 2])
  await files.perform(1)
  assert.deepEqual((await unzip(made.saved[0].blob)).map(({ name }) => name), ['1.wav'])
  assert.deepEqual([made.news.at(-1).state, made.last(1).stage, made.last(2).stage, made.last(3).stage], [0, 'done', 'read', 'read'])
  assert.equal(made.last(1).bytes > 44, true)
  assert.match(made.news.at(-1).note, /^Stopped. 1 file saved in /)
})

test('Stop while packing resets unread successes, resumes reading and keeps conversion errors', async () => {
  let start
  let finish
  const ready = new Promise((resolve) => { finish = resolve })
  const made = panel({ to: 'zip', files: [{ id: 1, path: 'a' }, { id: 2, path: 'b' }] }, {
    make: (job, _, signal) => {
      if (!job.settings && !start) start = made.files.perform(1)
      signal.throwIfAborted()
      if (job.settings && job.file.name === 'b.wav') throw Error('cannot convert b')
      return convertFile(job)
    },
  }, (news) => {
    if (news.note?.startsWith('Putting the files')) made.files.perform(-1)
    if (news.files?.some((file) => file.id === 1 && file.stage === 'read')) finish()
  })
  await made.files.add(await Promise.all(['a.wav', 'b.wav'].map((name) => wave(name, { seconds: 0.5 }))))
  await start
  assert.equal(made.saved.length, 0)
  const stopped = made.news.find((one) => one.note === 'Stopped. Nothing was saved.')
  assert.deepEqual(stopped.files.map(({ id, stage }) => [id, stage]), [[1, 'waiting']])
  await ready
  assert.equal(made.last(1).stage, 'read')
  assert.equal(made.last(2).stage, 'failed')
  assert.match(made.last(2).about, /cannot convert b/)
})

test('in a folder no file is ever replaced', async () => {
  const there = new Map([['a.wav', 'the original']])
  const folder = {
    name: 'Kicks',
    async getFileHandle(name, { create } = {}) {
      if (!there.has(name) && !create) throw new DOMException('', 'NotFoundError')
      return { createWritable: async () => ({ write: async (blob) => there.set(name, blob), close: async () => {} }) }
    },
  }
  const { files, news } = panel({ to: 'folder', files: [{ id: 1, path: 'a' }] }, { pickFolder: async () => folder })
  await files.add([await wave('a.wav', { seconds: 0.5 })])
  await files.perform(1)
  assert.deepEqual([[...there.keys()], there.get('a.wav'), news.at(-1).note], [['a.wav', 'a 2.wav'], 'the original', '1 file saved in “Kicks”.'])
})

test('Stop while a file is written into a folder leaves no part of it, and one that is already complete counts as saved', async () => {
  for (const [moment, kept, note, stage] of [['write', [], 'Stopped. Nothing was saved.', 'read'], ['close', ['a.wav'], 'Stopped. 1 file had been saved.', 'done']]) {
    const there = new Set()
    let aborted = 0
    let made
    const step = async (name) => { if (name === moment) made.files.perform(-1) }
    const folder = {
      name: 'Kicks',
      async getFileHandle(name, { create } = {}) {
        if (!there.has(name) && !create) throw new DOMException('', 'NotFoundError')
        there.add(name)
        return { createWritable: async () => ({ write: () => step('write'), close: () => step('close'), abort: async () => { aborted++ } }) }
      },
      async removeEntry(name) { there.delete(name) },
    }
    made = panel({ to: 'folder', files: [{ id: 1, path: 'a' }] }, { pickFolder: async () => folder })
    await made.files.add([await wave('a.wav', { seconds: 0.5 })])
    await made.files.perform(1)
    const { state, note: said } = made.news.at(-1)
    assert.deepEqual([[...there], aborted, state, said, made.last(1).stage], [kept, kept.length ? 0 : 1, 0, note, stage])
  }
})

test('a cue sheet in a FLAC file is named as lost', async () => {
  const flac = new Uint8Array(await (await convert(await wave('a.wav', { seconds: 0.5 }), { format: 'flac' })).blob.arrayBuffer())
  // An empty block of the type of cue sheets, behind the first block.
  const file = new Blob([flac.subarray(0, 42), Uint8Array.of(5, 0, 0, 0), flac.subarray(42)])
  const settings = { ...CHOICES, format: 'flac' }
  const about = async (blob) => describeChanges(await convertFile({ wasm, sound: { rate: 44100, channels: [new Float32Array(22050).fill(0.1)] }, tags: await readTags(blob, { all: true }), settings }))
  assert.match(await about(file), /^Lost: the cue sheet\.$/)
  assert.doesNotMatch(await about(new Blob([flac])), /cue sheet/)
})

test('a file at another rate keeps its treble', async () => {
  const hz = 15000
  const tone = (rate, length) => Float32Array.from({ length }, (_, i) => 0.25 * Math.sin((2 * Math.PI * hz * i) / rate))
  const made = await convertFile({ wasm, sound: { rate: 44100, channels: [tone(44100, 88200)] }, settings: { ...CHOICES, bits: 32, rate: 48000 } })
  const { channels: [side] } = await decodeWaveBlob(x, made.blob, 0)
  const wanted = tone(48000, 96000)
  let worst = 0
  for (let i = 24000; i < 72000; i++) worst = Math.max(worst, Math.abs(side[i] - wanted[i]))
  assert.ok(20 * Math.log10(worst / 0.25) < -110, `${20 * Math.log10(worst / 0.25)} dB`)
})
