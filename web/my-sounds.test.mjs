// Run after `node tools/build.mjs engine`: node --test web/my-sounds.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { packSounds } from './sound-file.js'
import { createMySounds, openSoundStore } from './my-sounds.js'
import { instantiate } from './wasm.js'
import { convertChannels } from './wav.js'

const engine = instantiate(await WebAssembly.compile(await readFile(new URL('../dist/engine.wasm', import.meta.url))))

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
  const at = { messages: [], files: [], placed: [], song: new Map(), same: [], made: [], played: [], plan: new Float64Array(0) }
  let list = { version: 1, sounds: [], samples: [] }
  let fresh = []
  let jobs = Promise.resolve()
  at.list = () => list
  at.jobs = () => jobs
  at.change = (next, pairs = []) => {
    list = next
    fresh = pairs
  }
  const app = {
    json: () => bytes(list),
    fresh: () => Uint32Array.from(fresh.flat()),
    load(json) {
      const read = parse(json)
      if (read.version !== 1) return false
      ;[list, fresh] = [read, []]
      return true
    },
    chosen: () => bytes(list),
    // The panel of the app shows what it can read.
    open(json) {
      at.matches = parse(json).matches
      at.offer = parse(json).sounds.map((text) => JSON.parse(text)).filter(({ sounds }) => sounds[0]?.name)
      return at.offer.length > 0
    },
    plan: () => at.plan,
    heard: () => at.messages.push('ended'),
    same(id, known) {
      at.same.push([id, known])
      const name = (one) => (one === id ? known : one)
      for (const sound of list.sounds) for (const device of sound.devices) device.samples = device.samples.map(name)
      const listed = list.samples.map((one) => ({ ...one, id: name(one.id) }))
      list.samples = listed.filter((one, i) => listed.findIndex((other) => other.id === one.id) === i)
    },
  }
  /** Adds sounds of the open file after those here, with ids from `first`. */
  at.add = (first, wanted = at.offer) => {
    const samples = new Map(wanted.flatMap((one) => one.samples).map((one) => [one.id, one]))
    fresh = [...samples.keys()].map((id) => [id + first, id])
    const sounds = wanted.map(({ sounds: [one] }, i) => ({ ...one, id: first + 5000 + i, devices: one.devices.map((device) => ({ ...device, samples: device.samples.map((id) => id && id + first) })) }))
    list = { version: 1, sounds: [...list.sounds, ...sounds], samples: [...list.samples, ...[...samples.values()].map((one) => ({ ...one, id: one.id + first }))] }
    return at.sounds.keepChosen()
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
    make: async (job) => at.made.push(job) && { channels: [new Float32Array(9), new Float32Array(9)] },
    rate: () => 24000,
    engine: async () => engine,
    preview: () => ({ select: (id) => at.played.push(id), play: () => at.played.push('play'), stop: () => at.played.push('stop') }),
    select: () => at.played.push('back'),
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
  assert.equal(file.name, 'Bell.bloodsounds')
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
  to.sounds.open(file)
  await settled()
  // Nothing is stored before it is chosen.
  assert.deepEqual([to.messages, to.offer, disk.list.size], [[], [bell], 0])
  await to.add(20)
  assert.equal((await openSoundStore().audio(21)).channels[0][3], 0.5)
  assert.deepEqual(parse(disk.list.get('list')).sounds[0].devices[0].samples, [21, 0])
})

test('the same recording is stored once', async () => {
  const disk = fakeDisk()
  const at = await withBell()
  await at.sounds.save()
  at.sounds.open(at.files[0])
  await settled()
  await at.add(20)
  assert.deepEqual([at.same, [...disk.audio.keys()], at.messages], [[[21, 1]], [1], []])
  assert.deepEqual([at.list(), at.list().samples.length], [parse(disk.list.get('list')), 1])
  // Another change that was made before the first of these was compared.
  at.sounds.open(at.files[0])
  await settled()
  const adding = at.add(40)
  at.change({ ...at.list(), sounds: at.list().sounds.slice(2) })
  await Promise.all([adding, at.sounds.keep()])
  assert.deepEqual([[...disk.audio.keys()], at.list().sounds.map((one) => one.devices[0].samples)], [[1], [[1, 0]]])
  assert.deepEqual(at.list(), parse(disk.list.get('list')))
  // Other audio with the same name and length is another recording.
  const other = page(new Map([[7, tone(0.25)]]))
  await other.sounds.start()
  const list = other.list()
  other.change({ ...list, sounds: [...list.sounds, { id: 99, name: 'B', devices: [{ samples: [98] }] }], samples: [...list.samples, { ...bell.samples[0], id: 98 }] }, [[98, 7]])
  await other.sounds.keep()
  assert.deepEqual([...disk.audio.keys()], [1, 98])
})

test('500 sounds of a file are stored, or none of them if storage is full', async () => {
  fakeDisk()
  const sounds = Array.from({ length: 500 }, (_, i) => ({ id: i + 10, name: `Bell ${i}`, devices: [{ samples: [i % 50 + 1000] }] }))
  const samples = Array.from({ length: 50 }, (_, i) => ({ ...bell.samples[0], id: i + 1000 }))
  const recordings = page(new Map(samples.map(({ id }) => [id, tone(id / 2000)])))
  await recordings.sounds.start()
  recordings.change({ version: 1, sounds, samples }, samples.map(({ id }) => [id, id]))
  await recordings.sounds.keep()
  await recordings.sounds.save()
  const [file] = recordings.files
  assert.equal(file.name, 'My sounds.bloodsounds')
  const disk = fakeDisk()
  const to = page()
  await to.sounds.start()
  to.sounds.open(file)
  while (!to.offer) await settled()
  assert.equal(to.offer.length, 500)
  disk.full = true
  await to.add(2000)
  assert.match(to.messages.pop(), /no storage space left.*taken back/)
  assert.deepEqual([to.list().sounds, disk.list.size, disk.audio.size], [[], 0, 0])
  disk.full = false
  to.offer = undefined
  to.sounds.open(file)
  while (!to.offer) await settled()
  await to.add(4000)
  assert.deepEqual([to.messages, parse(disk.list.get('list')).sounds.length, disk.audio.size], [[], 500, 50])
})

test('a sound of an open file is played at the rate of the output, and one that is ready too late is not', async () => {
  fakeDisk()
  const at = await withBell()
  await at.sounds.save()
  at.sounds.open(at.files[0])
  await settled()
  // A plan with one device sample: recording 1.
  at.plan = new Float64Array(200)
  at.plan[11] = 1
  at.plan[20] = 1
  const late = at.sounds.hear()
  await Promise.all([late, at.sounds.hear()])
  assert.deepEqual(at.made.map(({ rate, samples }) => [rate, samples[0][0], samples[0][1][0].length]), [[24000, 1, 200], [24000, 1, 200]])
  assert.deepEqual(at.made[0].samples[0][1], await convertChannels(engine, tone(0.5).channels, 48000, 24000))
  assert.deepEqual(at.played, [-(2 ** 31) - 1, 'play'])
  const id = at.sounds.playing()
  assert.equal(at.sounds.sample(id).channels.length, 2)
  assert.deepEqual([at.sounds.onPreview(5, false), at.sounds.onPreview(id, false), at.messages, at.sounds.playing()], [false, true, ['ended'], 0])
})

test('a plan without recordings is heard while no file is open', async () => {
  fakeDisk()
  const at = page()
  at.plan = new Float64Array(200)
  await at.sounds.hear()
  assert.deepEqual([at.made.length, at.made[0]?.samples, at.played.at(-1)], [1, [], 'play'])
  at.sounds.hush()
  assert.equal(at.sounds.playing(), 0)
})

test('library details survive a stale window and a file round trip with the original recording', async () => {
  fakeDisk()
  const first = await withBell()
  const second = page()
  await second.sounds.start()
  const saved = { ...bell.sounds[0], favourite: true, folder: 'Keys', tags: 'soft glass' }
  first.change({ ...bell, sounds: [saved] })
  await first.sounds.keep()
  second.change({ ...bell, sounds: [{ ...bell.sounds[0], folder: 'Other' }] })
  await second.sounds.keep()
  assert.match(second.messages.pop(), /another tab/)
  assert.deepEqual(second.list().sounds, [saved])
  await second.sounds.save()
  second.sounds.open(second.files[0])
  await settled()
  assert.deepEqual(second.offer[0].sounds, [saved])
  assert.equal(second.offer[0].samples[0].name, 'bell')
})

test('a large plugin preset comes back from the backup file with its class and settings', async () => {
  fakeDisk()
  const at = page()
  await at.sounds.start()
  const plugin = { id: 'AB13', name: 'Keys', state: 'QUJD'.repeat(256 * 1024) }
  at.change({ version: 1, sounds: [{ id: 23, name: 'Soft keys', chain: false, devices: [{ plugin, samples: [] }] }], samples: [] })
  await at.sounds.keep()
  const file = await at.sounds.file()
  fakeDisk()
  const other = page()
  await other.sounds.start()
  other.sounds.open(Object.assign(file, { name: 'Keys.bloodsounds' }))
  await other.jobs()
  await other.add(1)
  assert.deepEqual(other.sounds.preset(0), plugin)
})

test('the offer distinguishes different takes even if file and library ids and descriptions agree', async () => {
  fakeDisk()
  const at = await withBell()
  for (const value of [0.25, 0.5]) {
    const incoming = { ...bell, sounds: [{ ...bell.sounds[0], tags: 'soft' }] }
    const file = await packSounds(bytes(incoming), new Map([[1, tone(value)]]))
    at.sounds.open(Object.assign(file, { name: 'Bell.bloodsounds' }))
    await at.jobs()
    assert.deepEqual(at.matches, value === 0.5 ? [{ incoming: 1, stored: 1 }] : [])
    assert.deepEqual(at.list(), bell)
  }
})
