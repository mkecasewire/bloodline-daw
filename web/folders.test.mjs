import assert from 'node:assert/strict'
import { test } from 'node:test'
import { gzipSync } from 'node:zlib'
import { connectFolders } from './folders.js'

const SET = gzipSync('<?xml version="1.0"?><Ableton><LiveSet></LiveSet></Ableton>')
const WAV = Buffer.from('RIFF\0\0\0\0WAVE')

/** Drops a folder made of [path, content, time] and returns what the page did. */
async function dropped(list, point = [10, 20]) {
  const did = { opened: [], imported: [], shown: [] }
  let work
  const folders = connectFolders({
    picker: new EventTarget(), enqueue: (run) => (work = run()), status() {}, show: (text) => did.shown.push(text),
    openLiveSet: async (file, search) => did.opened.push([file.name, (await search([{ path: 'D:/Old/Song Project/Samples/kick.wav', size: WAV.length }], { set: file })).map((x) => x?.name)]),
    decode: async () => ({ rate: 48000, channels: [new Float32Array(4)] }),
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
