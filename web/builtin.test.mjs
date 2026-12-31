// Run after `node tools/build.mjs`: node --test web/builtin.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { createBuiltin, createMaker, makeUnfinished, noteUnfinished, renderBuiltin, unfinishedSounds } from './builtin.js'
import { chunks, instantiate, lend, pull } from './wasm.js'

const RATE = 48000
const load = async (name) => instantiate(new WebAssembly.Module(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url))))
const engine = await load('engine')
const app = await load('app')

/** The host around a real app whose wishes are the texts in `wishes`. `make` waits for `hold`. */
function host({ hold, keep, make = async (request, rate) => renderBuiltin(engine, request, rate) } = {}) {
  const handle = app.open_surface(1440, 900, 0)
  const wishes = new Map()
  const stored = new Map()
  const log = { made: 0, reports: [], placed: [] }
  const exports = {
    ...app,
    app_builtin_request(_, wish, ptr, length) {
      const bytes = new TextEncoder().encode(wishes.get(wish) ?? '')
      if (length >= bytes.length) new Uint8Array(app.memory.buffer, ptr, bytes.length).set(bytes)
      return bytes.length
    },
    app_builtin_place(_, wish, id) {
      log.placed.push(id)
      return wishes.delete(wish)
    },
  }
  const builtin = createBuiltin({
    ui: () => ({ exports, handle, wake() {} }),
    rate: () => 8000,
    preview: () => ({ select() {}, play() {}, stop() {} }),
    select() {},
    async importSample(name, { rate, channels }, begun) {
      const id = lend(app, [new TextEncoder().encode(name)], (...text) => app.app_import_begin(handle, ...text, rate, channels.length, channels[0].length))
      begun(id)
      for (const { parts } of chunks(channels)) lend(app, [parts[0], parts[1] ?? parts[0]], (...slices) => app.app_import_feed(handle, id, ...slices))
      return id
    },
    cancel: (id) => app.app_import_cancel(handle, id),
    keep: keep ?? ((id, sample) => stored.set(id, sample)),
    samples: () => JSON.parse(new TextDecoder().decode(pull(app, Uint8Array, (...out) => app.app_save(handle, ...out)))).samples,
    read: async (id) => stored.get(id),
    report: (text) => log.reports.push(text),
    status() {},
    async make(...args) {
      log.made++
      await hold?.()
      return make(...args)
    },
  })
  return { builtin, wishes, log, stored }
}

const request = (bpm) => JSON.stringify({ id: 'attic-bass', name: `Attic Bass, ${bpm} BPM`, bpm, semitones: 0, stereo: false, repeats: true })

test('placing a sound twice makes it once and uses one sample', async () => {
  const { builtin, wishes, log, stored } = host()
  wishes.set(1, request(120)).set(2, request(120)).set(3, request(100))
  for (const wish of [1, 2, 3]) await builtin.place(wish)
  const [first, second, other] = log.placed
  assert.ok(first > 0 && second === first && other !== first)
  assert.deepEqual([log.made, stored.size, log.reports], [2, 2, []])
  assert.equal(stored.get(other).channels[0].length, 16 * 0.6 * 8000)
})

test('a tempo changed while the sound is made gives the sound at the new tempo', async () => {
  const { builtin, wishes, log, stored } = host({ hold: () => wishes.set(1, request(100)) })
  wishes.set(1, request(120))
  await builtin.place(1)
  assert.equal(log.placed.length, 1)
  assert.equal(stored.get(log.placed[0]).channels[0].length, 16 * 0.6 * 8000)
})

test('a sound that is no longer wanted, or cannot be made, leaves nothing behind', async () => {
  const gone = host({ hold: () => gone.wishes.clear() })
  gone.wishes.set(1, request(120))
  await gone.builtin.place(1)
  assert.deepEqual([gone.log.placed, gone.log.reports, gone.stored.size], [[], [], 0])
  const broken = host({ make: async () => { throw Error('no memory') } })
  broken.wishes.set(1, request(120))
  await broken.builtin.place(1)
  assert.deepEqual([broken.log.placed, broken.stored.size], [[0], 0])
  assert.match(broken.log.reports[0], /Attic Bass, 120 BPM was not added: no memory/)
})

test('makes mono and stereo sounds and loops of the right length, and refuses the rest', () => {
  const rim = renderBuiltin(engine, { id: 'rim', bpm: 120, semitones: 0, stereo: false }, RATE)
  assert.equal(rim.channels.length, 1)
  const loop = renderBuiltin(engine, { id: 'harbour-drums', bpm: 96, semitones: 0, stereo: true }, RATE)
  assert.deepEqual(loop.channels.map((c) => c.length), [240000, 240000])
  assert.ok(loop.channels[0].some((v) => Math.abs(v) > 0.1))
  for (const bad of [{ id: 'none' }, { bpm: 5 }, { bpm: NaN }, { semitones: 40 }, { stereo: false }]) {
    assert.throws(() => renderBuiltin(engine, { id: 'harbour-drums', bpm: 120, semitones: 0, stereo: true, ...bad }, RATE), /refused/)
  }
})

test('the maker runs one sound at a time, sends the engine once and starts again after a failure', async () => {
  let workers = 0
  let loads = 0
  const seen = []
  const make = createMaker(async () => ++loads, () => {
    workers++
    return {
      terminate() {},
      postMessage({ wasm, request }) {
        seen.push([wasm, request])
        setTimeout(() => this.onmessage({ data: request === 'bad' ? { error: 'broken' } : { sample: request } }))
      },
    }
  })
  assert.deepEqual(await Promise.all([make('a'), make('b')]), ['a', 'b'])
  await assert.rejects(make('bad'), /broken/)
  assert.equal(await make('c'), 'c')
  assert.deepEqual(seen, [[1, 'a'], [undefined, 'b'], [undefined, 'bad'], [2, 'c']])
  assert.equal(workers, 2)
})

test('sounds that were made but not stored when the page closed are made again, and only those', async () => {
  const notes = new Map()
  globalThis.localStorage = { getItem: (key) => notes.get(key) ?? null, setItem: (key, text) => notes.set(key, text), removeItem: (key) => notes.delete(key) }
  // The disk never answers for the first sound.
  const audio = new Map()
  const { builtin, wishes } = host({ keep: (id, sample) => (audio.set(id, sample), audio.size === 1 ? new Promise(() => {}) : undefined) })
  wishes.set(1, request(120)).set(2, request(100))
  await builtin.place(1)
  await builtin.place(2)
  await new Promise(setImmediate)
  const [first] = audio.keys()
  const left = builtin.unfinished()
  assert.deepEqual([Object.keys(left.sounds), left.kits], [[String(first)], []])
  noteUnfinished(3, { ...left, kits: [7] })

  const samples = [...audio].map(([id, { rate, channels }]) => ({ id, rate, channels: channels.length, frames: channels[0].length }))
  const again = new Map()
  const next = (song, has = () => false) => makeUnfinished(song, { samples: [...samples, { id: 99, rate: 1, channels: 1, frames: 1 }], has, make: async (...args) => renderBuiltin(engine, ...args), keep: (id, sample) => again.set(id, sample) })
  assert.deepEqual([await next(1), again.size], [[], 0], 'another song')
  assert.deepEqual([await next(3, () => true), again.size], [[7], 0], 'stored after all')
  assert.deepEqual(await next(3), [7])
  assert.deepEqual(again, new Map([[first, audio.get(first)]]))
  notes.set('bloodline.unfinished:3', '{"sounds":7,"kits":[-1,"x",2]}')
  assert.deepEqual(await next(3), [2])
  noteUnfinished(3, { sounds: {}, kits: [] })
  assert.equal(notes.size, 0)
  delete globalThis.localStorage
})

test('a loop that was still being made when the page closed is placed by the next page, once', async () => {
  const notes = new Map()
  globalThis.localStorage = { getItem: (key) => notes.get(key) ?? null, setItem: (key, text) => notes.set(key, text), removeItem: (key) => notes.delete(key) }
  const text = (name, handle, ...args) => new TextDecoder().decode(pull(app, Uint8Array, (...out) => app[name](handle, ...args, ...out)))
  const finish = (handle, bytes) => lend(app, [bytes], (...slice) => app.app_sounds_finish(handle, ...slice))
  const page = (handle) => createBuiltin({ ui: () => ({ exports: app, handle, wake() {} }) })
  const first = app.open_surface(1440, 900, 0)
  const wish = [{ sound: 'built-in:attic-bass', to: 'Lane', beat: 16 }]
  assert.equal(finish(first, new TextEncoder().encode(JSON.stringify(wish))), 1)
  noteUnfinished(5, page(first).unfinished())

  const next = app.open_surface(1440, 900, 0)
  assert.equal(unfinishedSounds(4), null)
  assert.equal(finish(next, unfinishedSounds(5)), 1)
  // The page makes it as if it had been dropped just now.
  const asked = text('app_builtin_request', next, 1)
  assert.match(asked, /"id":"attic-bass"/)
  const { rate, channels } = renderBuiltin(engine, JSON.parse(asked), 8000)
  const id = lend(app, [new TextEncoder().encode('Attic Bass')], (...name) => app.app_import_begin(next, ...name, rate, channels.length, channels[0].length))
  for (const { parts } of chunks(channels)) lend(app, [parts[0], parts[1] ?? parts[0]], (...slices) => app.app_import_feed(next, id, ...slices))
  assert.ok(app.app_builtin_place(next, 1, id))
  assert.deepEqual(JSON.parse(text('app_save', next)).project.clips.map((clip) => [clip.sample, clip.start]), [[id, 16]])
  noteUnfinished(5, page(next).unfinished())
  assert.equal(notes.size, 0)
  notes.set('bloodline.unfinished:5', '{"coming":"x"}')
  assert.equal(unfinishedSounds(5), null)
  delete globalThis.localStorage
})
