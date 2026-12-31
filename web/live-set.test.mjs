import assert from 'node:assert/strict'
import { test } from 'node:test'
import { gzipSync } from 'node:zlib'
import { convertPluginSettings, decodeSetFile, secondsOf, unpackSet } from './live-set.js'
import { indexOf, listed, walk } from './live-sets.js'

const findInFolder = async (folder, wanted, about) => (await indexOf(walk(folder))).search(wanted, about)
const findInList = async (files, wanted, about) => (await indexOf(listed(files))).search(wanted, about)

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

test('set audio goes straight to the decoder and companion bytes are read just once', async () => {
  const original = new File(['RIFFaudio'], 'take.wav')
  const header = async (file) => file.slice(0, 4).text()
  assert.equal(await decodeSetFile(original, (file) => {
    assert.equal(file, original)
    return header(file)
  }), 'RIFF')

  let reads = 0
  const remote = { arrayBuffer() { reads++; return original.arrayBuffer() } }
  assert.equal(await decodeSetFile(remote, header), 'RIFF')
  assert.equal(reads, 1)
  await assert.rejects(decodeSetFile(original, async () => { throw named('NotFoundError') }), /no longer be opened/)
  await assert.rejects(decodeSetFile(original, async () => { throw Error('damaged') }), /cannot read this kind/)
})

/** A folder handle over nested objects, whose leaves are files. */
const handle = (name, entries) => ({
  kind: 'directory',
  name,
  async *values() {
    for (const [key, entry] of Object.entries(entries)) yield 'size' in entry ? { kind: 'file', name: key, getFile: async () => entry } : handle(key, entry)
  },
})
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
  const locked = { name: 'x', values: () => { throw named('NotAllowedError') } }
  await assert.rejects(findInFolder(locked, wanted), /could not be read/)
})

test('files are found in a list by the longest matching path', async () => {
  const at = (webkitRelativePath, id, size) => ({ webkitRelativePath, name: webkitRelativePath.split('/').at(-1), id, size })
  const list = [at('Audio/Song B/vocals.wav', 2, 20), at('Audio/song a/Vocals.WAV', 1, 11), at('Audio/Drums/clap.wav', 3, 5)]
  assert.deepEqual(ids(await findInList(list, wanted)), [1, 2, 3])
  assert.deepEqual(ids(await findInList([at('Other/vocals.wav', 5, 20)], wanted)), [undefined, 5, undefined])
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
  assert.deepEqual(kept, [[80, 'CP8=', undefined]])
  assert.deepEqual(calls, [1, 2, 3, 4].flatMap(i => [[id, 48000], [i, 0, 255, 0x80000001], ['closed', i]]))
})

test('the settings of a converted plugin are read only for its automation, and a failure there loses nothing else', async () => {
  const asked = []
  const companion = {
    settings: true,
    open: async () => ({ plugin: 1 }),
    setState: async () => {},
    state: async () => Uint8Array.of(8, 255),
    close: async () => {},
    async settingsOf() {
      asked.push(1)
      if (asked.length === 2) throw Error('Disconnected')
      return [{ id: 7, name: 'Cutoff', value: 0.5 }]
    },
  }
  const kept = []
  const requests = [true, false, true].map((automated, source) => ({ source, original: '80000001', replacement: 'A', state: 'AP8=', automated }))
  await convertPluginSettings(companion, requests, 48000, (...all) => kept.push(all))
  assert.deepEqual(kept, [[0, 'CP8=', [{ id: 7, name: 'Cutoff', value: 0.5 }]], [1, 'CP8=', undefined], [2, 'CP8=', undefined]])
  assert.equal(asked.length, 2)
  await convertPluginSettings({ ...companion, settings: false }, requests, 48000, () => {})
  assert.equal(asked.length, 2)
})

test('a file that shares only its name is not taken if the set gives no size', async () => {
  const wanted = [{ path: 'D:/Audio/Drums/clap.wav', size: 0 }]
  const at = (webkitRelativePath) => ({ webkitRelativePath, name: 'clap.wav', size: 10 })
  assert.deepEqual(await findInList([at('Downloads/clap.wav')], wanted), [undefined])
  assert.equal((await findInList([at('Downloads/clap.wav'), at('Drums/clap.wav')], wanted))[0].webkitRelativePath, 'Drums/clap.wav')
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
      assert.deepEqual(ids(await findInList(listOf(files), wanted)), [`Sets/${name} Project/${KICK}`])
      assert.deepEqual(ids(await findInFolder(treeOf(files, 'Sets'), wanted)), [`Sets/${name} Project/${KICK}`])
    }
    // Its own recording is gone, so that of the neighbour must not take its place.
    const gone = [{ path: `K:/Old/C Project/${KICK}`, size: 0 }]
    const unsure = []
    assert.deepEqual(await findInList(listOf(files), gone, { onUnsure: (file, place) => unsure.push(file.path, place) }), [undefined])
    assert.equal(unsure[0], gone[0].path)
    assert.match(unsure[1], /^Sets\/[AB] Project\/Samples\/Imported$/)
    assert.equal((await findInList(listOf(files), [{ ...gone[0], size: 11 }]))[0].id, `Sets/B Project/${KICK}`)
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
  assert.deepEqual(ids(await findInList(listOf(files), wanted, { set })), [`Sets/Renamed/${KICK}`])
  assert.deepEqual(await findInList(listOf(files), wanted), [undefined])
  const own = treeOf({ [`Renamed/${KICK}`]: 10, 'Renamed/A.als': 5 }, 'Renamed')
  assert.deepEqual(ids(await findInFolder(own, wanted, { set })), [`Renamed/${KICK}`])
})

test('a recording that has moved is found by its folder, and the nearest of equals is taken', async () => {
  const files = listOf({ 'Music/Far/Drums/kick.wav': 1, 'Music/Sets/A Project/A.als': 5, 'Music/Sets/Drums/kick.wav': 2 })
  const set = { name: 'A.als', size: 5 }
  const wanted = [{ path: 'K:/Library/Drums/kick.wav', size: 0 }]
  assert.deepEqual(ids(await findInList(files, wanted, { set })), ['Music/Sets/Drums/kick.wav'])
  assert.deepEqual(ids(await findInList(files, [{ ...wanted[0], size: 1 }], { set })), ['Music/Far/Drums/kick.wav'])
})

test('a folder on a drive that is called Samples can be chosen itself', async () => {
  const wanted = [{ path: 'D:/Samples/kick.wav', size: 0 }]
  assert.equal((await findInFolder(treeOf({ 'Samples/kick.wav': 1 }, 'Samples'), wanted))[0].size, 1)
  assert.equal((await findInList(listOf({ 'Samples/kick.wav': 1 }), wanted))[0].size, 1)
  assert.deepEqual(await findInList(listOf({ 'B Project/Samples/kick.wav': 1 }), wanted), [undefined])
})

/** A WAV or AIFF file that plays for so long, without its sound. */
function sound(seconds, id, aiff) {
  const view = new DataView(new ArrayBuffer(aiff ? 54 : 44))
  const put = (at, text) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  if (aiff) {
    put(0, 'FORM'), put(8, 'AIFFCOMM')
    view.setUint32(16, 18), view.setUint32(22, seconds * 44100)
    view.setUint16(28, 16383 + 15), view.setUint32(30, 44100 * 65536)
  } else {
    put(0, 'RIFF'), put(8, 'WAVEfmt ')
    view.setUint32(16, 16, true), view.setUint32(28, 1000, true)
    put(36, 'data'), view.setUint32(40, seconds * 1000, true)
  }
  const file = new File([view, new Uint8Array(aiff ? 0 : seconds * 1000)], id.split('/').at(-1))
  return Object.assign(file, { id })
}

test('the length of a file is read from its first bytes', async () => {
  assert.equal(await secondsOf(sound(2.5, 'a.wav')), 2.5)
  assert.equal(await secondsOf(sound(2, 'a.aif', true)), 2)
  for (const bad of [new File([], 'a.wav'), new File(['RIFF1234WAVE'], 'a.wav'), new File(['ID3 and more bytes than twelve'], 'a.mp3')]) assert.equal(await secondsOf(bad), undefined)
})

test('a Samples folder alone is enough when nothing speaks against it', async () => {
  const names = ['Imported/kick.wav', 'Imported/hat.wav', 'Recorded/vox.wav']
  const list = names.map((name) => Object.assign(sound(1, name), { place: `Samples/${name}` }))
  const files = () => list.map((source) => ({ folder: source.place.slice(0, source.place.lastIndexOf('/')), name: source.name, source }))
  const want = (project, seconds = 1, size = 0) => names.map((name) => ({ path: `K:/Sets/${project}/Samples/${name}`, size, seconds }))
  const look = async (wanted, more = {}) => {
    const placed = []
    const unsure = []
    const found = await (await indexOf(files())).search(wanted, { onPlaced: (file) => placed.push(file), onUnsure: (file) => unsure.push(file), ...more })
    assert.equal(placed.length, found.filter(Boolean).length)
    assert.equal(placed.length + unsure.length, wanted.length)
    return ids(found)
  }
  assert.deepEqual(await look(want('A Project')), names)
  // Without the user, as for the next set, it stays unsure.
  assert.deepEqual(ids(await (await indexOf(files())).search(want('A Project'))), [undefined, undefined, undefined])
  // These speak against it: another length, another size, two projects, and most of the files are not there.
  assert.deepEqual(await look(want('A Project', 2)), [undefined, undefined, undefined])
  assert.deepEqual(await look(want('A Project', 1, 5)), [undefined, undefined, undefined])
  assert.deepEqual(await look([...want('A Project'), ...want('B Project')]), Array(6).fill(undefined))
  const more = [1, 2].map((i) => ({ path: `K:/Sets/A Project/Samples/Imported/${i}.wav`, size: 0, seconds: 1 }))
  const found = await (await indexOf(files())).search([want('A Project')[0], ...more], { onPlaced: () => assert.fail() })
  assert.deepEqual(ids(found), [undefined, undefined, undefined])
})

test('a renamed project is found inside a larger folder of handles', async () => {
  const files = { [`Sets/Old/Deep/Renamed/${KICK}`]: 10, 'Sets/Old/Deep/Renamed/A.als': 5, [`Sets/B Project/${KICK}`]: 11, 'Sets/B Project/B.als': 6 }
  const wanted = [{ path: `K:/Old/A Project/${KICK}`, size: 0 }]
  assert.deepEqual(ids(await findInFolder(treeOf(files, 'Sets'), wanted, { set: { name: 'A.als', size: 5 } })), [`Sets/Old/Deep/Renamed/${KICK}`])
})

test('a library that moved into another folder is found at any depth', async () => {
  const files = { 'SSD Sample Folder/Packs/Vinyl/Drums/kick.wav': 1, 'SSD Sample Folder/Packs/Tape/Drums/kick.wav': 2 }
  const wanted = [{ path: 'G:/Sounds/Tape/Drums/kick.wav', size: 0 }]
  assert.equal((await findInFolder(treeOf(files, 'SSD Sample Folder'), wanted))[0].size, 2)
})

test('of two libraries with the same folder and name neither is taken, unless the length or the content tells', async () => {
  const at = (pack, source) => ({ folder: `Packs/${pack}/Kicks`, name: 'Kick 01.wav', source: Object.assign(source, { id: pack }) })
  const look = async (list, seconds) => {
    const unsure = []
    const found = await (await indexOf(list)).search([{ path: 'G:/Old/Kicks/Kick 01.wav', size: 0, seconds }], { onUnsure: (_, place) => unsure.push(place) })
    return found[0]?.id ?? unsure[0]
  }
  const two = [at('Vinyl', sound(1, 'Kick 01.wav')), at('Tape', sound(2, 'Kick 01.wav'))]
  assert.equal(await look(two, 2), 'Tape')
  assert.equal(await look(two, 3), 'Packs/Vinyl/Kicks')
  assert.equal(await look(two, 0), 'Packs/Vinyl/Kicks')
  assert.equal(await look([at('Vinyl', sound(1, 'Kick 01.wav')), at('Copy', sound(1, 'Kick 01.wav'))], 3), 'Vinyl')
})

test('100,000 files are searched quickly, with news of it, and the search can be stopped', async (t) => {
  const list = Array.from({ length: 100_000 }, (_, i) => ({ webkitRelativePath: `Sounds/Pack ${i % 500}/Drums/${Math.floor(i / 500)}.wav`, name: `${Math.floor(i / 500)}.wav`, size: i }))
  const wanted = Array.from({ length: 2000 }, (_, i) => ({ path: `K:/Old/Pack ${i % 500}/Drums/${Math.floor(i / 500)}.wav`, size: 0, seconds: 1 }))
  const counts = []
  const began = performance.now()
  const index = await indexOf(listed(list), (count) => counts.push(count))
  const read = performance.now() - began
  const found = await index.search(wanted)
  const all = performance.now() - began
  t.diagnostic(`100,000 files read in ${Math.round(read)} ms, 2,000 found after ${Math.round(all)} ms`)
  assert.ok(found.every(Boolean) && counts.length > 0)
  assert.ok(all < 5000)
  // What was seen before the stop is still used.
  let seen = 0
  const some = await indexOf(listed(list), (count) => ((seen = count), false))
  assert.ok(seen < 100_000)
  assert.equal((await some.search([wanted[0]]))[0], list[0])
})
