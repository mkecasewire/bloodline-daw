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
    openLiveSet: async (file, search) => did.opened.push([file.name, (await search([{ path: 'D:/Old/Song Project/Samples/kick.wav', size: WAV.length }], { set: file })).map((x) => x?.name)]),
    decode: async () => ({ rate: 48000, channels: [new Float32Array(4)] }),
    importMidi: async (file) => did.imported.push(`MIDI ${file.name}`),
    importLyrics: async (file) => {
      if (!file.size) throw Error('it is empty')
      did.imported.push(`lyrics ${file.name}`)
    },
    importFile: async ({ path }) => did.imported.push(path),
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
