import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMySounds, openSoundStore } from './my-sounds.js'

const bytes = (value) => new TextEncoder().encode(JSON.stringify(value))
const parse = (json) => JSON.parse(new TextDecoder().decode(json))
const tone = (value) => ({ rate: 48000, channels: [new Float32Array(400).fill(value)] })
const settled = () => new Promise((resolve) => setTimeout(resolve, 20))

// The IndexedDB operations that my-sounds.js uses. `disk.full` makes every put fail as a browser without space does.
function fakeDisk() {
  const disk = { list: new Map(), audio: new Map(), full: false }
  const database = {
    transaction(names) {
      const draft = Object.fromEntries([names].flat().map((name) => [name, new Map(disk[name])]))
      const queue = []
      const request = (work) => {
        const one = {}
        queue.push(() => {
          one.result = work()
          if (!tx.error) one.onsuccess?.()
        })
        return one
      }
      const tx = {
        error: null,
        objectStore: (name) => ({
          get: (key) => request(() => structuredClone(draft[name].get(key))),
          getAllKeys: () => request(() => [...draft[name].keys()]),
          delete: (key) => request(() => draft[name].delete(key)),
          put: (value, key) => request(() => {
            if (disk.full) tx.error = new DOMException('Full', 'QuotaExceededError')
            draft[name].set(key, structuredClone(value))
          }),
        }),
      }
      queueMicrotask(() => {
        for (const run of queue) {
          run()
          if (tx.error) return tx.onabort()
        }
        Object.assign(disk, draft)
        tx.oncomplete?.()
      })
      return tx
    },
  }
  globalThis.indexedDB = {
    open() {
      const opening = { result: database }
      queueMicrotask(() => opening.onsuccess())
      return opening
    },
  }
  return disk
}

/** A page: the app holds any list of version 1, and the song hands out ids from 50. */
function page(recordings = new Map()) {
  const at = { messages: [], files: [], placed: [], song: new Map() }
  let list = { version: 1, sounds: [], samples: [] }
  let fresh = []
  let jobs = Promise.resolve()
  at.list = () => list
  at.change = (next, pairs = []) => {
    list = next
    fresh = pairs
  }
  const app = {
    json: () => bytes(list),
    fresh: () => Uint32Array.from(fresh.flat()),
    load(json, add) {
      const read = parse(json)
      if (read.version !== 1) return false
      // A file's sounds come after those here, with ids from 20.
      if (add) {
        fresh = read.samples.map(({ id }) => [id + 20, id])
        list = { version: 1, sounds: [...list.sounds, ...read.sounds], samples: [...list.samples, ...read.samples.map((one) => ({ ...one, id: one.id + 20 }))] }
      } else [list, fresh] = [read, []]
      return true
    },
  }
  at.sounds = createMySounds({
    app,
    recording: async (id) => recordings.get(id),
    song: (id) => ({
      samples: () => [],
      read: async () => {},
      begin: () => 50 + at.song.size,
      feed: () => true,
      drop: () => {},
      add: (_, pairs) => !!at.placed.push({ id, pairs }),
      store: (id, sample) => at.song.set(id, sample),
    }),
    enqueue: (job) => (jobs = jobs.then(job).catch((error) => at.messages.push(error.message))),
    status() {},
    report: (text) => at.messages.push(text),
    download: (blob, name) => at.files.push(Object.assign(blob, { name })),
  })
  return at
}

const bell = { version: 1, sounds: [{ id: 2, name: 'Bell', devices: [{ samples: [1, 0] }] }], samples: [{ id: 1, name: 'bell', rate: 48000, channels: 1, frames: 400 }] }

/** A page with one stored sound. */
async function withBell() {
  const at = page(new Map([[7, tone(0.5)]]))
  await at.sounds.start()
  at.change(bell, [[1, 7]])
  await at.sounds.keep()
  return at
}

test('a sound comes back after a reload with its recording, which goes into another song', async () => {
  const disk = fakeDisk()
  const first = await withBell()
  assert.deepEqual([first.messages, [...disk.audio.keys()]], [[], [1]])
  const again = page()
  await again.sounds.start()
  assert.deepEqual(again.list(), bell)
  await again.sounds.use(2)
  assert.deepEqual(again.placed, [{ id: 2, pairs: [[1, 50]] }])
  assert.equal(again.song.get(50).channels[0][9], 0.5)
  // Its audio goes with it.
  again.change({ version: 1, sounds: [], samples: [] })
  await again.sounds.keep()
  assert.equal(disk.audio.size, 0)
})

test('a change is taken back when storage is full, a recording is gone or another tab was faster', async () => {
  const disk = fakeDisk()
  const at = await withBell()
  const more = { ...bell, sounds: [...bell.sounds, { id: 4, name: 'Two', devices: [{ samples: [3] }] }], samples: [...bell.samples, { ...bell.samples[0], id: 3 }] }
  disk.full = true
  at.change(more, [[3, 7]])
  const failing = at.sounds.keep()
  // Made before the failure is known, and without the audio of the one before.
  at.change({ ...more, sounds: more.sounds.slice(1) })
  disk.full = true
  await Promise.all([failing, at.sounds.keep()])
  disk.full = false
  assert.match(at.messages.pop(), /no storage space left.*taken back/)
  assert.deepEqual([at.list(), at.messages, parse(disk.list.get('list'))], [bell, [], bell])
  at.change(more, [[3, 99]])
  await at.sounds.keep()
  assert.match(at.messages.pop(), /missing from storage/)
  assert.deepEqual(at.list(), bell)
  const other = page()
  await other.sounds.start()
  other.change({ version: 1, sounds: [], samples: [] })
  await other.sounds.keep()
  at.change(more, [[3, 7]])
  await at.sounds.keep()
  assert.match(at.messages.pop(), /another tab/)
  assert.deepEqual(at.list().sounds, [])
})

test('sounds that cannot be read are never written over', async () => {
  const disk = fakeDisk()
  disk.list.set('list', bytes({ version: 9 }))
  const at = await withBell()
  assert.equal(at.messages.length, 2)
  assert.deepEqual([at.list().sounds, parse(disk.list.get('list'))], [[], { version: 9 }])
})

test('a file brings the sounds to another browser, and a damaged one brings nothing', async () => {
  fakeDisk()
  const from = await withBell()
  await from.sounds.save()
  const [file] = from.files
  assert.equal(file.name, 'My sounds.bloodsounds')
  const disk = fakeDisk()
  const to = page()
  await to.sounds.start()
  const data = new Uint8Array(await file.arrayBuffer())
  data[200] ^= 1
  for (const bad of [new Blob([data]), new Blob(['no']), file.slice(0, 500)]) {
    to.sounds.open(Object.assign(bad, { name: 'bad.bloodsounds' }))
    await settled()
    assert.match(to.messages.pop(), /bad.bloodsounds was not opened/)
  }
  assert.equal(disk.list.size, 0)
  to.sounds.open(file)
  await settled()
  assert.deepEqual(to.messages, [])
  assert.equal((await openSoundStore().audio(21)).channels[0][3], 0.5)
})
