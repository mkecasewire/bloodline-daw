// The small stores beside the songs, on a disk that is full only once a transaction ends.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openCopyStore } from './folder-copies.js'
import { createReferences } from './references.js'
import { openSampleStore } from './sample-folders.js'
import { weighLibrary } from './song-space.js'
import { openRenders, openSongs } from './render-store.js'
import { clearExportFiles, exportFilesSize } from './export-files.js'
import { openVideos } from './video-store.js'

/** As much of IndexedDB as they use. All requests succeed; `disk.full` refuses the transaction after them, as Chrome does, and `disk.refusals` so many writes. */
function browser(stores = {}) {
  const disk = { stores, full: false, refusals: 0 }
  const later = (request, result) => queueMicrotask(() => {
    request.result = result
    request.onsuccess?.({ target: request })
  })
  globalThis.indexedDB = {
    open(database) {
      const opening = {}
      const known = disk.stores[database]
      queueMicrotask(() => {
        const made = (disk.stores[database] ??= {})
        opening.result = {
          close() {},
          createObjectStore: (name) => (made[name] = new Map()),
          get objectStoreNames() { return Object.assign(Object.keys(made), { contains: (name) => name in made }) },
          transaction(_, mode) {
            const draft = Object.fromEntries(Object.entries(made).map(([name, map]) => [name, new Map(map)]))
            const tx = {
              objectStore: (name) => {
                const run = (work) => {
                  const request = {}
                  later(request, work(draft[name]))
                  return request
                }
                return {
                  transaction: tx,
                  get: (key) => run((map) => map.get(key)),
                  getAll: () => run((map) => [...map.values()]),
                  getAllKeys: () => run((map) => [...map.keys()]),
                  put: (value, key) => run((map) => void map.set(key, value)),
                  delete: (key) => run((map) => void map.delete(key)),
                  clear: () => run((map) => void map.clear()),
                  openCursor: () => {
                    const request = {}
                    const values = [...draft[name].values()]
                    const next = () => later(request, values.length ? { value: values.shift(), continue: next } : null)
                    next()
                    return request
                  },
                }
              },
            }
            setTimeout(() => {
              if (disk.full || (mode === 'readwrite' && disk.refusals > 0 && disk.refusals--)) {
                tx.error = new DOMException('full', 'QuotaExceededError')
                return tx.onabort?.()
              }
              if (mode === 'readwrite') for (const [name, map] of Object.entries(draft)) made[name] = map
              tx.oncomplete?.()
            }, 5)
            return tx
          },
        }
        if (!known) {
          let stopped = false
          opening.transaction = { abort() { stopped = true } }
          opening.onupgradeneeded?.()
          if (stopped) {
            delete disk.stores[database]
            return opening.onerror()
          }
        }
        opening.onsuccess()
      })
      return opening
    },
  }
  return disk
}

const roomy = { estimate: async () => ({ usage: 0, quota: 1e9 }) }

test('a video that the disk refuses at the end is not said to be kept, and the ones before it stay', async () => {
  const disk = browser()
  let time = 0
  const videos = openVideos({ storage: roomy, now: () => ++time })
  for (const name of ['a', 'b', 'c']) assert.equal(await videos.put(name, new Blob([name])), true)
  disk.full = true
  assert.equal(await videos.put('d', new Blob(['d'])), false)
  disk.full = false
  assert.equal(await (await videos.get('a')).text(), 'a')
  assert.equal(await videos.put('d', new Blob(['dd'])), true)
  assert.deepEqual([await videos.get('a'), await videos.size()], [undefined, 4])
  assert.deepEqual([await videos.clear(), await videos.size(), await videos.clear()], [true, 0, false])
})

test('a folder of sounds, a star and a folder for copies that the disk refuses are not taken for kept', async () => {
  const disk = browser()
  const [samples, copies] = [openSampleStore(), openCopyStore()]
  await samples.put('marks', 'old')
  await copies.set('copies', ['old'])
  disk.full = true
  await assert.rejects(samples.put('marks', 'new'), { name: 'QuotaExceededError' })
  await assert.rejects(samples.remove('marks'), { name: 'QuotaExceededError' })
  // Not a full disk of the folder.
  await assert.rejects(copies.set('copies', ['new']), { name: 'Error', message: /the browser has no storage space left/ })
  disk.full = false
  assert.deepEqual([(await samples.all()).get('marks'), await copies.get('copies')], ['old', ['old']])
})

test('a reference song that cannot be taken out of a full disk says so in plain words', async () => {
  const disk = browser({ 'bloodline-references': { songs: new Map([['list', [{ file: { name: 'One' }, seconds: 1 }]]]) } })
  let shown
  const references = createReferences({ show: (state) => { shown = state }, monitor() {} })
  await references.perform(0)
  disk.full = true
  await references.perform(8)
  assert.deepEqual([shown.names, shown.note], [[], 'No room to keep this change after you close Bloodline.'])
})

test('what is kept for all songs is weighed, and a store that is not there yet is not made', async () => {
  const disk = browser({
    'bloodline-sounds': { list: new Map([['list', new Uint8Array(10)]]), audio: new Map([[1, { channels: [new Float32Array(5)] }]]) },
    'bloodline-references': { songs: new Map([['list', [{ file: new Blob(['1234567']) }]]]) },
  })
  assert.equal(await weighLibrary(), 37)
  assert.deepEqual(Object.keys(disk.stores), ['bloodline-sounds', 'bloodline-references'])
})

const heard = (value) => ({ rate: 8000, seconds: 1, channels: [Float32Array.of(value), Float32Array.of(value)] })

test('on a full disk the finished sound of plugins goes, but never that of the open song, and what went is known', async () => {
  const disk = browser()
  const kept = new Map()
  const removed = []
  const settings = { get: (name) => kept.get(name), set: (name, value) => kept.set(name, value) }
  const renders = openRenders({ open: async () => [1], settings, removed: (owners) => removed.push(owners) })
  await renders.put('mine', heard(1), { song: 1, track: 4 })
  await renders.put('other', heard(2), { song: 2, track: 5 })
  // Two songs play this one, and one of them is open.
  await renders.put('both', heard(3), { song: 2, track: 6 })
  await renders.get('both', { song: 1, track: 7 })
  disk.refusals = 1
  assert.equal(await renders.put('new', heard(4), { song: 1, track: 8 }), true)
  assert.deepEqual(removed, [[{ song: 2, track: 5 }]])
  assert.deepEqual([await renders.get('mine'), await renders.get('both'), await renders.get('new')], [heard(1), heard(3), heard(4)])
  assert.deepEqual([await renders.get('other'), renders.wasRemoved('other'), renders.wasRemoved('mine')], [undefined, true, false])
  // Now there is nothing left to give.
  disk.refusals = 2
  assert.equal(await renders.put('late', heard(5), { song: 1, track: 9 }), false)
  assert.deepEqual([await renders.makeRoom(), renders.wasRemoved('late'), await renders.get('mine')], [false, true, heard(1)])
  await renders.put('other', heard(2), { song: 2, track: 5 })
  assert.equal(renders.wasRemoved('other'), false)
})

test('more than the limit takes the oldest sounds of closed songs, not those of the open one', async () => {
  browser()
  let time = 0
  const renders = openRenders({ most: 20, now: () => ++time, open: async () => [1] })
  await renders.put('mine', heard(1), { song: 1, track: 1 })
  await renders.put('old', heard(2), { song: 2, track: 1 })
  await renders.put('later', heard(3), { song: 2, track: 2 })
  await renders.put('new', heard(4), { song: 2, track: 3 })
  assert.deepEqual([await renders.get('mine'), await renders.get('old'), await renders.get('later'), await renders.get('new')], [heard(1), undefined, heard(3), heard(4)])
})

test('a song is open in any tab that writes or shows it', async () => {
  const held = ['bloodline-song:3', 'bloodline-reader:12', 'bloodline-stems-tmp-1'].map((name) => ({ name }))
  assert.deepEqual(await openSongs({ query: async () => ({ held }) }), [3, 12])
  assert.deepEqual(await openSongs(undefined), [])
})

test('the files of large exports are counted and removed, except one that is being written', async (t) => {
  const file = (size) => ({ kind: 'file', getFile: async () => ({ size }) })
  const folder = (entries, busy = []) => ({
    kind: 'directory',
    entries,
    async *values() { yield* Object.values(entries) },
    async *keys() { yield* Object.keys(entries) },
    async getDirectoryHandle(name) {
      if (!entries[name]) throw new DOMException('none', 'NotFoundError')
      return entries[name]
    },
    async removeEntry(name) {
      if (busy.includes(name)) throw new DOMException('busy', 'NoModificationAllowedError')
      delete entries[name]
    },
  })
  let root = folder({})
  t.mock.method(console, 'warn', () => {})
  // Node 20 has none that could be replaced.
  if (!('navigator' in globalThis)) Object.defineProperty(globalThis, 'navigator', { configurable: true, get: () => undefined })
  t.mock.getter(globalThis, 'navigator', () => ({ storage: { getDirectory: async () => root } }))
  assert.equal(await exportFilesSize(), 0)
  assert.deepEqual(root.entries, {})
  const stems = folder({})
  Object.assign(stems, { entries: async function* () { yield ['1-a', stems.run] }, run: folder({ '0.f32': file(5) }), async *values() { yield stems.run } })
  const packs = folder({ 'a.zip': file(100), 'b.zip': file(20) }, ['b.zip'])
  root = folder({ 'bloodline-packs': packs, 'bloodline-stems-tmp': stems })
  assert.equal(await exportFilesSize(), 125)
  const gone = t.mock.method(stems, 'removeEntry', async () => {})
  await clearExportFiles()
  assert.deepEqual([Object.keys(packs.entries), gone.mock.calls.map((call) => call.arguments[0])], [['b.zip'], ['1-a']])
})

test('what is kept for all songs is unknown, not nothing, if a part of it cannot be read', async () => {
  const disk = browser({ 'bloodline-sounds': { list: new Map([['list', new Uint8Array(10)]]) } })
  disk.full = true
  assert.equal(await weighLibrary(), -1)
})
