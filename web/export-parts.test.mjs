// Run after `node tools/build.mjs engine`: node --test web/export-parts.test.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { m4a, ogg } from './encode.js'
import { pieceName, zipFiles } from './export-zip.js'
import { readTags } from './tags.js'
import { exportFiles } from './wav.js'

const RATE = 48000
const module = new WebAssembly.Module(await readFile(new URL('../dist/engine.wasm', import.meta.url)))
const probe = spawnSync('ffprobe', ['-version']).status === 0
// The smallest JPEG that programs accept: one grey pixel.
const picture = {
  width: 1, height: 1,
  data: new Uint8Array(Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z', 'base64')),
}
const tags = { title: 'Nacht – 月光', artist: 'Ada Ünal', album: 'Erste Lieder', year: '2026', key: 'F#m', bpm: 120, picture }

// One second of silence, then noise from 1 s to 5 s, so that every frame differs from its neighbours.
const wave = Float32Array.from({ length: 4 * RATE }, (_, i) => 1.5 * Math.sin(i * i * 0.0001))
// A delay on the track: its id, track, role, kind and count of settings, then the settings.
const DELAY = [1000, 0, 0, 3, 6, 0, 0.25, 60, 20, 20000, 0, 50]
function plan(devices = []) {
  return Float64Array.from([
    2, 120, 4, 1, 1, 0, 8, 1, 1, devices.length ? 1 : 0, devices.length ? 6 : 0, 0, 0, 1, 1, 1, 0, 0, 0, 0,
    1, 1, 0, 1, 0, 1, ...devices, 0, 1, 1, 0, 4, 1, 0, 0, 1, 0,
  ])
}
const parts = [
  { name: 'Start', start_s: 0, end_s: 1.70001, bpm: 120 },
  { name: 'Verse', start_s: 1.70001, end_s: 3.3, bpm: 120 },
  { name: 'Verse', start_s: 3.3, end_s: 5, bpm: 0 },
]
const run = (settings, more = {}) => exportFiles({
  module, plan: plan(), samples: new Map([[1, { rate: RATE, channels: [wave, wave.map((v) => v / 2)] }]]), projectRate: RATE,
  settings: { range: 'parts', parts, format: 'wav', bits: 24, ...settings }, ...more,
})
const audio = ({ parts }) => {
  const file = Buffer.concat(parts)
  const at = file.indexOf('data')
  return file.subarray(at + 8, at + 8 + file.readUInt32LE(at + 4))
}
const blobOf = ({ parts, mime }) => new Blob(parts, { type: mime })

test('parts that are cut exactly are the whole song again when joined, at every rate and as loud', async () => {
  for (const rate of [48000, 44100]) {
    const { files } = await run({ rate })
    const { files: [whole] } = await run({ rate, range: 'song' })
    assert.deepEqual(files.map(({ part, track }) => [part, track]), [['Start', 1], ['Verse', 2], ['Verse', 3]])
    assert.ok(files.every(({ frames }) => frames > rate))
    assert.ok(Buffer.concat(files.map(audio)).equals(audio(whole)))
  }
})

test('several formats come from one mix, each with the depth it can hold', async () => {
  const seen = []
  const { files, clippedDb } = await run({ bits: 32, also: ['flac', 'wav'] }, { onProgress: (p) => seen.push(p) })
  assert.deepEqual(files.map(({ format, track }) => format + track), ['wav1', 'wav2', 'wav3', 'flac1', 'flac2', 'flac3'])
  assert.equal(Buffer.concat(files[0].parts).readUInt16LE(34), 32)
  assert.ok(clippedDb > 3) // the FLAC files are turned down, and the note must say so
  assert.ok(seen.every((p, i) => !i || p >= seen[i - 1]) && seen.at(-1) === 1)
})

test('parts that ring on begin without the part before and last until their echo is gone', async () => {
  const files = (await run({ rings: true })).files
  const exact = (await run({})).files
  // Without effects nothing rings on, but for the few frames in which a stopped clip fades.
  for (const [i, file] of files.entries()) assert.ok(file.frames >= exact[i].frames && file.frames < exact[i].frames + 0.1 * RATE)
  const echo = (settings) => run({ bits: 32, ...settings }, { plan: plan(DELAY) }).then(({ files }) => files)
  const [cut, ringing] = [await echo({}), await echo({ rings: true })]
  assert.ok(ringing.slice(0, 2).every(({ frames }, i) => frames > cut[i].frames + RATE))
  // The first part is the same up to its end, and the second lacks the echo of the first.
  const same = audio(cut[0]).length - 0.01 * RATE * 8
  assert.ok(audio(cut[0]).subarray(0, same).equals(audio(ringing[0]).subarray(0, same)))
  assert.ok(!audio(cut[1]).subarray(0, 600).equals(audio(ringing[1]).subarray(0, 600)))
})

test('stopping in the middle leaves nothing, and a song without a part says so', async () => {
  const controller = new AbortController()
  await assert.rejects(run({ also: ['flac'] }, { signal: controller.signal, onProgress: (p) => p > 0.7 && controller.abort() }), { name: 'AbortError' })
  await assert.rejects(run({ parts: [] }), /no named part/)
  await assert.rejects(run({ parts: [{ name: 'Late', start_s: 90, end_s: 99, bpm: 0 }] }), /no named part/)
})

/** Every detail as `ffprobe` reads it, in small letters. */
async function probed(folder, name, blob) {
  const path = join(folder, name)
  await writeFile(path, new Uint8Array(await blob.arrayBuffer()))
  const { stdout, stderr } = spawnSync('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', path], { encoding: 'utf8' })
  assert.ok(stdout, stderr)
  const { format, streams } = JSON.parse(stdout)
  const found = { ...format.tags, ...streams.find((s) => s.codec_type === 'audio').tags }
  return { found: Object.fromEntries(Object.entries(found).map(([k, v]) => [k.toLowerCase(), v])), pictures: streams.filter((s) => s.codec_type === 'video').length }
}

test('details are read back from every kind of file', async (t) => {
  const settings = { range: 'song', name: 'Untitled', also: ['flac'], ...tags }
  const lossless = (await run(settings, { picture })).files
  const packets = Array.from({ length: 60 }, () => new Uint8Array(20).fill(7))
  // Long enough for the picture to need several Ogg pages.
  const big = { ...picture, data: new Uint8Array(150000) }
  big.data.set(picture.data)
  const files = {
    'a.wav': blobOf(lossless[0]),
    'a.flac': blobOf(lossless[1]),
    'a.ogg': await ogg(packets, 50000, 312, { ...tags, picture: big }),
    'a.m4a': await m4a(packets, 50000, 1024, RATE, 128000, Uint8Array.of(0x11, 0x90), tags),
  }
  for (const [name, blob] of Object.entries(files)) {
    const { title, artist, bpm, key } = await readTags(new File([blob], name))
    assert.deepEqual({ title, artist, bpm, key }, { title: tags.title, artist: tags.artist, bpm: 120, key: { tonic: 6, minor: true } }, name)
  }
  if (!probe) return t.diagnostic('ffprobe is not installed: only our own reader was asked')
  const folder = await mkdtemp(join(tmpdir(), 'bloodline-tags-'))
  t.after(() => rm(folder, { recursive: true }))
  for (const [name, blob] of Object.entries(files)) {
    const { found, pictures } = await probed(folder, name, blob)
    assert.deepEqual([found.title, found.artist, found.album, found.date, pictures], [tags.title, tags.artist, tags.album, '2026', 1], name)
  }
})

test('the parts carry their number, their own tempo and the name of the song', async () => {
  const { files } = await run({ name: 'Song', also: ['flac'] })
  const facts = await Promise.all(files.map(async (file) => readTags(blobOf(file))))
  assert.deepEqual(facts.map(({ title }) => title), ['Song - Start', 'Song - Verse', 'Song - Verse', 'Song - Start', 'Song - Verse', 'Song - Verse'])
  assert.deepEqual(facts.map(({ bpm }) => bpm), [120, 120, undefined, 120, 120, undefined])
  assert.ok(Buffer.concat(files[4].parts).includes('TRACKNUMBER=2'))
  // Nothing is known: the file is as it always was.
  const plain = (await run({ range: 'song', parts: [] })).files[0]
  assert.equal(Buffer.concat(plain.parts).length, 44 + audio(plain).length)
})

test('names suit every file system, and the ZIP opens elsewhere', async (t) => {
  assert.equal(pieceName({ part: 'Drop: "2"/3?', track: 7 }, 'Song', 'wav'), '07 Drop_ _2__3_.wav')
  assert.equal(pieceName({ part: 'Schluß...', track: 12 }, 'Song', 'ogg'), '12 Schluß.ogg')
  assert.equal(pieceName({}, 'Song', 'flac'), 'Song.flac')
  const zip = await zipFiles([{ name: 'WAV/01 Vers – 月.wav', blob: new Blob(['one']) }, { name: 'FLAC/01 Vers.flac', blob: new Blob(['two']) }])
  const folder = await mkdtemp(join(tmpdir(), 'bloodline-zip-'))
  t.after(() => rm(folder, { recursive: true }))
  await writeFile(join(folder, 'a.zip'), new Uint8Array(await zip.arrayBuffer()))
  const list = spawnSync('python3', ['-I', '-c', 'import sys,zipfile\nz=zipfile.ZipFile(sys.argv[1])\nassert z.testzip() is None\nprint(ascii([(i.filename,z.read(i).decode()) for i in z.infolist()]))', join(folder, 'a.zip')], { encoding: 'utf8' })
  if (list.error) return t.diagnostic('python3 is not installed: the ZIP was not opened')
  assert.equal(list.stdout.trim(), String.raw`[('WAV/01 Vers \u2013 \u6708.wav', 'one'), ('FLAC/01 Vers.flac', 'two')]`)
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(zipFiles([{ name: 'a', blob: new Blob(['x']) }], () => {}, controller.signal), { name: 'AbortError' })
})
