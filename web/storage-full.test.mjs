// The small stores beside the songs, on a disk that is full only once a transaction ends.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openCopyStore } from './folder-copies.js'
import { createReferences } from './references.js'
import { openSampleStore } from './sample-folders.js'
import { weighLibrary } from './song-space.js'
import { openVideos } from './video-store.js'

/** As much of IndexedDB as they use. All requests succeed; `disk.full` refuses the transaction after them, as Chrome does. */
function browser(stores = {}) {
  const disk = { stores, full: false }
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
          get objectStoreNames() { return Object.keys(made) },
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
              if (disk.full) {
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
  assert.deepEqual([shown.names, shown.note], [[], 'No room to keep this change after the tab closes.'])
})

test('what is kept for all songs is weighed, and a store that is not there yet is not made', async () => {
  const disk = browser({
    'bloodline-sounds': { list: new Map([['list', new Uint8Array(10)]]), audio: new Map([[1, { channels: [new Float32Array(5)] }]]) },
    'bloodline-references': { songs: new Map([['list', [{ file: new Blob(['1234567']) }]]]) },
  })
  assert.equal(await weighLibrary(), 37)
  assert.deepEqual(Object.keys(disk.stores), ['bloodline-sounds', 'bloodline-references'])
})
