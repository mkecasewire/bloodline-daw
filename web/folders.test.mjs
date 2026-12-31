import assert from 'node:assert/strict'
import { test } from 'node:test'
import { gzipSync } from 'node:zlib'
import { connectFolders } from './folders.js'
import { createLoading } from './loading.js'

const SET = gzipSync('<?xml version="1.0"?><Ableton><LiveSet></LiveSet></Ableton>')
const WAV = Buffer.from('RIFF\0\0\0\0WAVE')

globalThis.requestAnimationFrame = (run) => setTimeout(run)

/** Drops a folder made of [path, content, time] and returns what the page did. */
async function dropped(list, point = [10, 20], cards = []) {
  const did = { opened: [], imported: [], shown: [] }
  const card = { set hidden(hidden) { cards.push(!hidden) } }
  let work
  const folders = connectFolders({
    picker: new EventTarget(), enqueue: (run) => (work = run()), status() {}, loading: createLoading(card, {}), show: (text) => did.shown.push(text),
    openPresets: (presets, at) => did.opened.push([presets.map((p) => p.path), at]),
    openFmBanks: (files, at) => did.opened.push([files.map((file) => file.name), at]),
    openLiveSet: async (file, search) => did.opened.push([file.name, (await search([{ path: 'D:/Old/Song Project/Samples/kick.wav', size: WAV.length }], { set: file })).map((x) => x?.name)]),
    decode: async () => ({ rate: 48000, channels: [new Float32Array(4)] }),
    openTuning: async (all) => did.opened.push(all.map((f) => f.name)),
    importMidi: async (file) => did.imported.push(`MIDI ${file.name}`),
    importLyrics: async (file) => {
      if (!file.size) throw Error('it is empty')
      did.imported.push(`lyrics ${file.name}`)
    },
    importFile: async ({ path }) => did.imported.push(path),
    offerSong: (files) => did.offered = files,
  })
  const files = list.map(([path, content, lastModified = 0]) => Object.defineProperty(new File([content], path.split('/').at(-1), { lastModified }), 'webkitRelativePath', { value: path }))
  folders.start(files, point)
  await work
  return did
}

test('a dropped project folder of Live opens its set, which finds its audio there', async () => {
  const one = await dropped([['Song Project/Song.als', SET], ['Song Project/Backup/Song [2026-01-01 100000].als', SET, 9], ['Song Project/Samples/kick.wav', WAV]])
  assert.deepEqual(one, { opened: [['Song.als', ['kick.wav']]], imported: [], shown: [] })
  // Of several, the one saved last.
  const two = await dropped([['Song Project/Song 2.als', SET, 7], ['Song Project/Song 3.als', SET, 5], ['Song Project/Samples/kick.wav', WAV]])
  assert.deepEqual(two.opened, [['Song 2.als', ['kick.wav']]])
  assert.match(two.shown[0], /^Song 2\.als was saved last of the 2 Live sets/)
})

test('a folder of sounds is imported, also with a set somewhere in it or when it was chosen to collect sounds', async () => {
  const sounds = await dropped([['Pack/Demo/Demo.als', SET], ['Pack/kick.wav', WAV]])
  assert.deepEqual([sounds.opened, sounds.imported], [[], ['Pack/kick.wav']])
  const chosen = await dropped([['Song Project/Song.als', SET], ['Song Project/Samples/kick.wav', WAV]], null)
  assert.deepEqual([chosen.opened, chosen.imported], [[], ['Song Project/Samples/kick.wav']])
})

test('a dropped lyrics file goes to the app, and one in a folder of sounds is named', async () => {
  const one = await dropped([['song.lrc', '[00:01.00]La la']])
  assert.deepEqual([one.imported, one.shown], [['lyrics song.lrc'], []])
  const empty = await dropped([['song.srt', '']])
  assert.match(empty.shown[0], /song\.srt was not imported: it is empty\./)
  const pack = await dropped([['Pack/kick.wav', WAV], ['Pack/song.lrc', '[00:01.00]La la']])
  assert.deepEqual(pack.imported, ['Pack/kick.wav'])
  assert.match(pack.shown[0], /Pack\/song\.lrc was skipped: a lyrics file\./)
})

test('a dropped project folder shows at once that a track is loading, and a folder of sounds does not', async () => {
  const project = []
  await dropped([['Song Project/Song.als', SET], ['Song Project/Samples/kick.wav', WAV]], [10, 20], project)
  assert.equal(project[0], true)
  assert.equal(project.at(-1), false, 'Expected the card to go')
  const sounds = []
  await dropped([['Sounds/kick.wav', WAV], ['Sounds/Old/Song Project/Song.als', SET]], [10, 20], sounds)
  assert.deepEqual(sounds, [])
})

test('a drop keeps the target and all 500 Live preset paths together', async () => {
  const sound = gzipSync('<Ableton><Operator/></Ableton>')
  const files = Array.from({ length: 500 }, (_, i) => [`Sounds/Keys/Pad ${i}.adv`, sound])
  const result = await dropped(files)
  assert.deepEqual(result.opened, [[files.map(([name]) => name), [10, 20]]])
  assert.deepEqual(result.imported, [])
})

test('one Live clip goes where it was dropped, and several are named', async () => {
  const opened = []
  const shown = []
  const drop = async (...names) => {
    let work
    connectFolders({
      picker: new EventTarget(), enqueue: (run) => (work = run()), status() {}, loading: createLoading({}, {}), show: (text) => shown.push(text),
      openLiveSet: async (file, search, point) => opened.push([file.name, search, point]),
    }).start(names.map((name) => new File([SET], name)), [10, 20])
    await work
  }
  await drop('Riff.alc')
  assert.deepEqual([opened, shown], [[['Riff.alc', undefined, [10, 20]]], []])
  await drop('Riff.alc', 'Beat.alc')
  assert.equal(opened.length, 1)
  assert.match(shown[0], /Riff\.alc was skipped: a Live clip\. Drop it alone\./)
})

test('sounds that lie beside a Live preset are imported, and the preset is named as skipped', async () => {
  const preset = gzipSync('<Ableton><Operator/></Ableton>')
  const pack = await dropped([['Pack/kick.wav', WAV], ['Pack/snare.wav', Buffer.concat([WAV, WAV])], ['Pack/Kit.adg', preset]])
  assert.deepEqual([pack.opened, pack.imported], [[], ['Pack/kick.wav', 'Pack/snare.wav']])
  assert.match(pack.shown[0], /Pack\/Kit\.adg was skipped: a Live preset\./)
  // Something that cannot be imported does not keep the preset out.
  const alone = await dropped([['Pack/Kit.adg', preset], ['Pack/Read me.txt', 'Hello']])
  assert.deepEqual(alone.opened, [[['Pack/Kit.adg'], [10, 20]]])
})

test('dropped sounds of a DX7 open as one list, and in a folder of sounds they are named', async () => {
  const two = await dropped([['one.syx', 'x'], ['two.syx', 'y']])
  assert.deepEqual(two, { opened: [[['one.syx', 'two.syx'], [10, 20]]], imported: [], shown: [] })
  const pack = await dropped([['Pack/kick.wav', WAV], ['Pack/one.syx', 'x']])
  assert.deepEqual([pack.opened, pack.imported], [[], ['Pack/kick.wav']])
  assert.match(pack.shown[0], /Pack\/one\.syx was skipped: sounds of a DX7\./)
})

test('the app learns which audio files came in together, with doubles, and everything else is imported and named as before', async () => {
  const loud = Buffer.from('RIFF\0\0\0\0WAVE1')
  const mixed = await dropped([['Song/01 Kick.wav', loud], ['Song/02 Bass.WAV', loud], ['Song/notes.txt', 'x'], ['Song/idea.mid', 'MThd'], ['Song/film.mp4', '\0\0\0\x20ftypisom']])
  assert.deepEqual(mixed.imported, ['Song/01 Kick.wav', 'Song/02 Bass.WAV', 'Song/film.mp4'])
  assert.match(mixed.shown[0], /Reused identical audio 2 times\.\nSong\/idea\.mid was skipped: a MIDI file\.\nSong\/notes\.txt was skipped: not audio or video\./)
  assert.deepEqual(mixed.offered, [{ id: 1, name: '01 Kick', silent: true, placed: false }, { id: 1, name: '02 Bass', silent: true, placed: false }])
  // Loose files still make clips where they were dropped.
  const loose = await dropped([['Kick.wav', WAV]])
  assert.equal(loose.offered[0].placed, true)
})

test('a dropped Scala file is opened as a tuning, with its keyboard map', async () => {
  const did = await dropped([['meantone.scl', '! meantone.scl'], ['meantone.kbm', '! map']])
  assert.deepEqual([did.opened, did.shown], [[['meantone.kbm', 'meantone.scl']], []])
})

test('a single dropped loop keeps the tempo notice after import progress ends', async () => {
  const { wavPlace } = await import('./wav-place.js')
  const statuses = []
  let work
  const folders = connectFolders({
    picker: new EventTarget(), enqueue: run => (work = run()), status: text => statuses.push(text),
    show: text => assert.fail(text), decode: async () => ({ rate: 8000, channels: [new Float32Array(16000)] }),
    importFile: async ({ tags }) => { statuses.push(tags.loopBpm); return 3 },
  })
  const chunks = wavPlace({ rate: 8000, frames: 16000, start: 0, bpm: 120, loop: true })
  const header = Buffer.from(WAV)
  header.writeUInt32LE(4 + chunks.length, 4)
  folders.start([new File([header, chunks], 'loop.wav')], [10, 20])
  await work
  assert.deepEqual(statuses.filter(x => !String(x).startsWith('\x1f')), [120])
})

test('identical audio keeps separate loop settings in either drop order', async () => {
  const { wavPlace } = await import('./wav-place.js')
  const wave = (loop, bpm = 120, key = 'Am') => {
    const chunks = wavPlace({ rate: 8000, frames: 16000, start: 0, bpm, loop, key })
    const header = Buffer.from(WAV)
    header.writeUInt32LE(4 + chunks.length, 4)
    return Buffer.concat([header, chunks])
  }
  const loop = wave(true)
  const shot = wave(false)
  // The folder reader sorts by path before decoding.
  for (const [first, second] of [[loop, shot], [shot, loop]]) {
    const { offered } = await dropped([['1.wav', first], ['2.wav', second], ['3.wav', first], ['4.wav', wave(true, 90)]])
    assert.deepEqual(offered.map(track => track.id), [1, 2, 1, 4])
  }
  const { offered } = await dropped([['1.wav', loop], ['2.wav', wave(true, 120, 'Dm')]])
  assert.deepEqual(offered.map(track => track.id), [1, 2])
})
