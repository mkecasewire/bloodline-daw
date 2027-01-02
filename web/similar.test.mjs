// Run after `node tools/build.mjs`: node --test web/similar.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { createSimilar, openDescriptions } from './similar.js'
import { describe, FEATURES, nearest } from './similar-worker.js'
import { instantiate, lend, pull } from './wasm.js'

const load = async (name) => new WebAssembly.Module(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url)))
const [app, alike] = await Promise.all([load('app'), load('alike')])
const RATE = 16000
const FIRST = 1000
const LIST = [{ index: 0, id: 'one', stereo: false }]

let seed = 1
const noise = () => ((seed = (seed * 48271) % 2147483647) / 2147483647) * 2 - 1
const sound = (seconds, wave, gain = 0.5) => Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => gain * wave(i / RATE))
const kick = (pitch, long) => (t) => Math.sin(2 * Math.PI * (pitch * t + 3 * (1 - Math.exp(-t * 40)))) * Math.exp(-t / long)
const hat = (long) => (t) => (noise() - noise()) * 0.5 * Math.exp(-t / long)
const tone = (pitch) => (t) => [1, 2, 3].reduce((sum, n) => sum + Math.sin(2 * Math.PI * pitch * n * t) / n, 0) * 0.5 * Math.min(1, t * 50)

/** Invented sounds under the names of files. */
const sounds = () => ({
  'kick a': sound(0.4, kick(50, 0.1)), 'kick b': sound(0.5, kick(58, 0.12)), 'kick c': sound(0.4, kick(45, 0.09)),
  'hat a': sound(0.1, hat(0.02)), 'hat b': sound(0.12, hat(0.025)), 'hat c': sound(0.09, hat(0.018)),
  'tone a': sound(1, tone(220)), 'tone b': sound(1.2, tone(260)), 'tone c': sound(0.9, tone(196)),
  'kick a, louder': sound(0.4, kick(50, 0.1), 0.95), silence: new Float32Array(4000),
})

const memory = () => {
  const kept = new Map()
  return { kept, all: async () => new Map(kept), put: async (entries) => entries.forEach(([key, value]) => kept.set(key, value)) }
}

/** The worker without a thread. */
function start() {
  const x = instantiate(alike)
  let table
  const answer = ({ count, rows, want, most, sample }) => {
    if (count !== undefined) table = new Float32Array(count * FEATURES).fill(NaN)
    if (!rows) return sample ? describe(x, sample) : null
    for (const [at, words] of rows) words ? table.set(words, at * FEATURES) : table.fill(NaN, at * FEATURES, (at + 1) * FEATURES)
    return want && nearest(x, want, table, most)
  }
  return { terminate() {}, postMessage(data) { queueMicrotask(() => this.onmessage({ data: { result: answer(data) } })) } }
}

/** What a page has: a list of files, and the app's side of a search for the sound `of`. */
function host(files, storage = memory()) {
  const log = { read: [], news: [], reports: [] }
  const names = Object.keys(files)
  const dates = names.map(() => 1)
  const host = { log, storage, dates, turn: 1, of: { sound: FIRST, sample: null, offset: 0, dur: 0, plan: [], bpm: 0, beats: 0 }, recording: undefined }
  const memoryOf = instantiate(alike)
  host.similar = createSimilar({
    ui: () => ({
      handle: 1,
      wake() {},
      exports: {
        memory: memoryOf.memory, blood_alloc: memoryOf.blood_alloc, blood_free: memoryOf.blood_free,
        app_similar_ask(handle, ptr, size) {
          const json = new TextEncoder().encode(JSON.stringify({ of: host.of, sounds: LIST, first: FIRST }))
          if (size >= json.length) new Uint8Array(memoryOf.memory.buffer, ptr, json.length).set(json)
          return json.length
        },
        app_similar_found(handle, turn, ptr, n, spots, count) {
          log.news.push([...new Float64Array(memoryOf.memory.buffer, ptr, n)])
          log.spots = [...new Float64Array(memoryOf.memory.buffer, spots, count)]
          return true
        },
      },
    }),
    folders: {
      files: async () => names.map((name, number) => ({ number, key: name, ready: true, costly: false, turn: host.turn })),
      file: async (number) => ({ size: files[names[number]].length, lastModified: dates[number], name: names[number] }),
    },
    read: async () => host.recording,
    async decode({ name }) {
      log.read.push(name)
      if (log.read.length === host.stopAfter) host.similar.stop()
      return { rate: RATE, channels: [files[name].slice()] }
    },
    report: (text) => log.reports.push(text),
    storage,
    start,
  })
  /** The names of the nearest files when the search has ended. */
  host.find = async (name) => {
    if (name) host.of.sound = FIRST + names.indexOf(name)
    log.news.length = 0
    await host.similar.search(1)
    const [known, all, ended, ...found] = log.news.at(-1)
    assert.equal(ended, 1)
    assert.equal(known, all)
    return found.map((index) => names[index - FIRST])
  }
  return host
}

test('invented kicks, hats and tones are nearest to their own kind, and a louder copy is nearest of all', async () => {
  const page = host(sounds())
  for (const kind of ['kick', 'hat', 'tone']) {
    const found = await page.find(`${kind} a`)
    const near = found.filter((name) => name !== 'kick a, louder').slice(0, 2).sort()
    assert.deepEqual(near, [`${kind} b`, `${kind} c`])
    assert.ok(!found.includes('silence') && !found.includes(`${kind} a`))
  }
  assert.equal((await page.find('kick a'))[0], 'kick a, louder')
  // How far each is, and how much longer and brighter.
  const found = await page.find('kick a')
  const spots = new Map(found.map((name, i) => [name, page.log.spots.slice(3 * i, 3 * i + 3)]))
  assert.equal(page.log.spots.length, 3 * found.length)
  const far = [...spots.values()].map(([one]) => one)
  assert.deepEqual(far, far.toSorted((a, b) => a - b))
  assert.ok(spots.get('hat a')[1] < -1 && spots.get('hat a')[2] > 1 && spots.get('tone a')[1] > 1)
})

test('each file is read once for all searches, also after a reload, and again when it has changed', async () => {
  const files = sounds()
  const page = host(files)
  await page.find('kick a')
  assert.deepEqual(page.log.read.toSorted(), Object.keys(files).toSorted())
  await page.find('hat a')
  assert.equal(page.log.read.length, Object.keys(files).length)

  const later = host(files, page.storage)
  await later.find('kick a')
  assert.deepEqual(later.log.read, [])
  // Its folder was read again and one file is newer.
  later.turn = 2
  later.dates[Object.keys(files).indexOf('hat b')] = 2
  files['hat b'] = files['kick a'].slice()
  assert.ok((await later.find('kick a')).slice(0, 2).includes('hat b'))
  assert.deepEqual(later.log.read, ['hat b'])
})

test('a part of a recording is compared, and a search that cannot be made says why', async () => {
  const files = sounds()
  const page = host(files)
  page.of = { ...page.of, sound: null, sample: 7, offset: 1, dur: 0.1 }
  page.recording = { rate: RATE, channels: [Float32Array.from([...files['tone a'], ...files['hat a']])] }
  assert.equal((await page.find())[0], 'hat a')

  page.recording = undefined
  await page.similar.search(2)
  assert.deepEqual(page.log.news.at(-1), [])
  assert.deepEqual(page.log.reports, ['Nothing similar was looked for: its recording is missing.'])
})

test('a stopped search reads no more files', async () => {
  const many = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`hat ${i}`, sound(0.05, hat(0.02))]))
  const page = host(many)
  page.stopAfter = 5
  await page.similar.search(1)
  // The other reader may just have begun with one.
  assert.ok(page.log.read.length <= 6)
  assert.ok(page.log.news.every(([, , ended]) => ended === 0))
})

test('the app says what is looked for only while it is, and refuses damaged news', () => {
  const x = instantiate(app)
  const handle = x.open_surface(1440, 900, 0)
  assert.equal(pull(x, Uint8Array, (ptr, n) => x.app_similar_ask(handle, ptr, n)).length, 0)
  for (const words of [[], [1, 1, 1], [NaN, Infinity, -1, 1e300]]) {
    assert.ok(!lend(x, [Float64Array.from(words), new Float64Array(0)], (...parts) => x.app_similar_found(handle, 1, ...parts)))
  }
})

test('the descriptions of an earlier version are deleted once the new ones can be stored', async (t) => {
  const log = []
  const answer = (name, result) => {
    const request = { result }
    queueMicrotask(() => (log.push(name), result ? request.onsuccess() : request.onerror()))
    return request
  }
  t.after(() => delete globalThis.indexedDB)
  let ready
  globalThis.indexedDB = { open: () => answer('open', ready), deleteDatabase: (name) => log.push(`delete ${name}`) }
  await assert.rejects(openDescriptions().all())
  assert.deepEqual(log, ['open'])
  const store = { getAllKeys: () => answer('keys', ['a']), getAll: () => answer('values', [1]) }
  ready = { transaction: () => ({ objectStore: () => store }) }
  const descriptions = openDescriptions()
  assert.deepEqual([...(await descriptions.all())], [['a', 1]])
  await descriptions.all()
  assert.deepEqual(log, ['open', 'open', 'delete bloodline-alike-1', 'keys', 'values', 'keys', 'values'])
})
