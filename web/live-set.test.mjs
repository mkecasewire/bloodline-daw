import assert from 'node:assert/strict'
import { test } from 'node:test'
import { gzipSync } from 'node:zlib'
import { convertPluginSettings, findInFolder, findInList, unpackSet } from './live-set.js'

test('a set is unpacked, and anything else is refused', async () => {
  const xml = Buffer.from('<Ableton>é</Ableton>'.repeat(20000))
  assert.deepEqual(Buffer.from(await unpackSet(new Blob([gzipSync(xml)]))), xml)
  await assert.rejects(unpackSet(new Blob(['RIFF....'])), /not an Ableton Live set/)
  await assert.rejects(unpackSet(new Blob([])), /not an Ableton Live set/)
  await assert.rejects(unpackSet(new Blob([gzipSync(xml).subarray(0, 60)])), /damaged/)
})

test('a small file that unpacks to too much is refused', async () => {
  await assert.rejects(unpackSet(new Blob([gzipSync(Buffer.alloc(129 * 1024 * 1024))])), /too large/)
})

const named = (name) => Object.assign(Error(name), { name })
/** A folder handle over nested objects, whose leaves are files. */
function handle(name, entries) {
  const get = (key, folder) => {
    if (/[:/\\]/.test(key)) throw new TypeError('Name is not allowed')
    if (!(key in entries)) throw named('NotFoundError')
    if ('size' in entries[key] === folder) throw named('TypeMismatchError')
    return entries[key]
  }
  return {
    name,
    getDirectoryHandle: async (key) => handle(key, get(key, true)),
    getFileHandle: async (key) => ({ getFile: async () => get(key, false) }),
  }
}
const file = (id, size = 10) => ({ id, size })

const wanted = [
  { path: 'D:/Audio/Song A/vocals.wav', size: 10 },
  { path: 'D:/Audio/Song B/vocals.wav', size: 20 },
  { path: 'D:/Audio/Drums/clap.wav', size: 0 },
]
const audio = { 'Song A': { 'vocals.wav': file(1) }, 'Song B': { 'vocals.wav': file(2, 20) }, Drums: { 'clap.wav': file(3) } }
const ids = (files) => files.map((found) => found?.id)

test('files are found from any folder on their path', async () => {
  assert.deepEqual(ids(await findInFolder(handle('Audio', audio), wanted)), [1, 2, 3])
  assert.deepEqual(ids(await findInFolder(handle('', { Audio: audio }), wanted)), [1, 2, 3])
  assert.deepEqual(ids(await findInFolder(handle('Drums', audio.Drums), wanted)), [undefined, undefined, 3])
})

test('a file of the same name from another song is not taken', async () => {
  assert.deepEqual(ids(await findInFolder(handle('Song A', audio['Song A']), wanted)), [1, undefined, undefined])
  // A file that was changed since is still taken from its own folder.
  const edited = handle('Song A', { 'vocals.wav': file(4, 99) })
  assert.deepEqual(ids(await findInFolder(edited, wanted)), [4, undefined, undefined])
})

test('a folder that cannot be read is reported', async () => {
  const locked = { name: 'x', getDirectoryHandle: async () => { throw named('NotAllowedError') } }
  await assert.rejects(findInFolder(locked, wanted), /could not be read/)
})

test('files are found in a list by the longest matching path', () => {
  const at = (webkitRelativePath, id, size) => ({ webkitRelativePath, name: webkitRelativePath.split('/').at(-1), id, size })
  const list = [at('Audio/Song B/vocals.wav', 2, 20), at('Audio/song a/Vocals.WAV', 1, 11), at('Audio/Drums/clap.wav', 3, 5)]
  assert.deepEqual(ids(findInList(list, wanted)), [1, 2, 3])
  assert.deepEqual(ids(findInList([at('Other/vocals.wav', 5, 20)], wanted)), [undefined, 5, undefined])
})

test('VST2 conversion only keeps accepted VST3 state and closes every temporary instance', async () => {
  const id = '5A1D0C113B7E4F029C6A2D8471E05B93'
  const calls = []
  const kept = []
  let number = 0
  const companion = {
    async open(name, rate) {
      calls.push([name, rate])
      return { plugin: ++number }
    },
    async setState(plugin, bytes, vst2) {
      calls.push([plugin, ...bytes, vst2])
      if (plugin === 1) throw Error('This version cannot read that state')
    },
    async state(plugin) {
      if (plugin === 2) return new Uint8Array(16 * 1024 * 1024 + 1)
      if (plugin === 3) throw Error('Disconnected')
      return Uint8Array.of(8, 255)
    },
    async close(plugin) { calls.push(['closed', plugin]) },
  }
  const requests = [17, 24, 35, 80].map(source => ({ source, original: '80000001', replacement: id, state: 'AP8=' }))
  await convertPluginSettings(companion, requests, 48000, (...pair) => kept.push(pair))
  assert.deepEqual(kept, [[80, 'CP8=']])
  assert.deepEqual(calls, [1, 2, 3, 4].flatMap(i => [[id, 48000], [i, 0, 255, 0x80000001], ['closed', i]]))
})

test('a file that shares only its name is not taken if the set gives no size', async () => {
  const wanted = [{ path: 'D:/Audio/Drums/clap.wav', size: 0 }]
  const at = (webkitRelativePath) => ({ webkitRelativePath, name: 'clap.wav', size: 10 })
  assert.deepEqual(findInList([at('Downloads/clap.wav')], wanted), [undefined])
  assert.equal(findInList([at('Downloads/clap.wav'), at('Drums/clap.wav')], wanted)[0].webkitRelativePath, 'Drums/clap.wav')
})

/** Files as a browser lists them, in folders of the same tree as handles. The content is the path, so all sounds differ. */
const listOf = (sizes) =>
  Object.entries(sizes).map(([path, size]) => ({ webkitRelativePath: path, name: path.split('/').at(-1), size, id: path }))
const treeOf = (sizes, name) => {
  const root = {}
  for (const one of listOf(sizes)) {
    const names = one.id.split('/').slice(1)
    let at = root
    for (const folder of names.slice(0, -1)) at = at[folder] ??= {}
    at[names.at(-1)] = one
  }
  return handle(name, root)
}
const KICK = 'Samples/Imported/kick.wav'

test('two projects in one folder keep their own recordings, in both orders', async () => {
  const both = { [`Sets/A Project/${KICK}`]: 10, [`Sets/B Project/${KICK}`]: 11, 'Sets/A Project/A.als': 1, 'Sets/B Project/B.als': 2 }
  const turned = Object.fromEntries(Object.entries(both).reverse())
  for (const files of [both, turned]) {
    for (const name of ['A', 'B']) {
      const wanted = [{ path: `K:/Old/${name} Project/${KICK}`, size: 0 }]
      assert.deepEqual(ids(findInList(listOf(files), wanted)), [`Sets/${name} Project/${KICK}`])
      assert.deepEqual(ids(await findInFolder(treeOf(files, 'Sets'), wanted)), [`Sets/${name} Project/${KICK}`])
    }
    // Its own recording is gone, so that of the neighbour must not take its place.
    const gone = [{ path: `K:/Old/C Project/${KICK}`, size: 0 }]
    const unsure = []
    assert.deepEqual(findInList(listOf(files), gone, { onUnsure: (file, place) => unsure.push(file.path, place) }), [undefined])
    assert.equal(unsure[0], gone[0].path)
    assert.match(unsure[1], /^Sets\/[AB] Project\/Samples\/Imported$/)
    assert.equal(findInList(listOf(files), [{ ...gone[0], size: 11 }])[0].id, `Sets/B Project/${KICK}`)
  }
})

test('the folder of a neighbour does not give its recordings, and says so', async () => {
  const project = treeOf({ [`B Project/${KICK}`]: 10, 'B Project/B.als': 5 }, 'B Project')
  const wanted = [{ path: `K:/Old/A Project/${KICK}`, size: 0 }]
  const unsure = []
  assert.deepEqual(await findInFolder(project, wanted, { set: { name: 'A.als', size: 5 }, onUnsure: (_, place, file) => unsure.push(place, file.id) }), [undefined])
  assert.deepEqual(unsure, ['B Project/Samples/Imported', `B Project/${KICK}`])
  assert.equal((await findInFolder(project, [{ ...wanted[0], size: 10 }]))[0].size, 10)
})

test('a project that was renamed still has its recordings, because the set lies in it', async () => {
  const files = { [`Sets/Renamed/${KICK}`]: 10, 'Sets/Renamed/A.als': 5, [`Sets/B Project/${KICK}`]: 11, 'Sets/B Project/A.als': 6 }
  const wanted = [{ path: `K:/Old/A Project/${KICK}`, size: 0 }]
  const set = { name: 'A.als', size: 5 }
  assert.deepEqual(ids(findInList(listOf(files), wanted, { set })), [`Sets/Renamed/${KICK}`])
  assert.deepEqual(findInList(listOf(files), wanted), [undefined])
  const own = treeOf({ [`Renamed/${KICK}`]: 10, 'Renamed/A.als': 5 }, 'Renamed')
  assert.deepEqual(ids(await findInFolder(own, wanted, { set })), [`Renamed/${KICK}`])
})

test('a recording that has moved is found by its folder, and the nearest of equals is taken', () => {
  const files = listOf({ 'Music/Far/Drums/kick.wav': 1, 'Music/Sets/A Project/A.als': 5, 'Music/Sets/Drums/kick.wav': 2 })
  const set = { name: 'A.als', size: 5 }
  const wanted = [{ path: 'K:/Library/Drums/kick.wav', size: 0 }]
  assert.deepEqual(ids(findInList(files, wanted, { set })), ['Music/Sets/Drums/kick.wav'])
  assert.deepEqual(ids(findInList(files, [{ ...wanted[0], size: 1 }], { set })), ['Music/Far/Drums/kick.wav'])
})

test('a folder on a drive that is called Samples can be chosen itself', async () => {
  const wanted = [{ path: 'D:/Samples/kick.wav', size: 0 }]
  assert.equal((await findInFolder(treeOf({ 'Samples/kick.wav': 1 }, 'Samples'), wanted))[0].size, 1)
  assert.equal(findInList(listOf({ 'Samples/kick.wav': 1 }), wanted)[0].size, 1)
  assert.deepEqual(findInList(listOf({ 'B Project/Samples/kick.wav': 1 }), wanted), [undefined])
})
