// Run after `node tools/build.mjs`: node --test web/zones.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { unzip } from './reaper.js'
import { loadSampled, readHeader, readInstrument } from './sampled.js'
import { chunks, instantiate, lend, pull } from './wasm.js'
import { zoneWork } from './zones-worker.js'
import { createZones, wavFile } from './zones.js'
import { zipFiles } from './export-zip.js'

const RATE = 24000
const text = (s) => new TextEncoder().encode(s)
const load = async (name) => instantiate(await WebAssembly.compile(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url))))
const [edits, engine] = await Promise.all([load('edits'), load('engine')])

// A tone after a quarter of a second of silence.
const tone = (hz, seconds, level = 0.5) => Float32Array.from({ length: seconds * RATE }, (_, i) =>
  i < RATE / 4 ? 0 : level * Math.sin(2 * Math.PI * hz * i / RATE) * Math.min(1, (i - RATE / 4) / 500))

const file = (path, channels) => {
  const out = new File([wavFile({ rate: RATE, channels })], path.split('/').at(-1))
  Object.defineProperty(out, 'webkitRelativePath', { value: path })
  return out
}

async function decode(blob) {
  const { rate, channels: count, frames } = await readHeader(blob)
  const view = new DataView(await blob.arrayBuffer())
  const at = (i) => (view.getUint16(44 + 3 * i, true) + view.getInt8(46 + 3 * i) * 65536) / 8388608
  return { rate, channels: Array.from({ length: count }, (_, c) => Float32Array.from({ length: frames }, (_, i) => at(i * count + c))) }
}

/** The built app with the song and its own `zones`. */
async function openApp(melody) {
  const x = await load('app')
  const handle = x.open_surface(1440, 900, 0)
  const store = new Map()
  const saved = []
  const add = async (name, { rate, channels }) => {
    const id = lend(x, [text(name)], (ptr, n) => x.app_import_begin(handle, ptr, n, rate, channels.length, channels[0].length))
    for (const { parts } of chunks(channels)) lend(x, [parts[0], parts[1] ?? parts[0]], (...slices) => assert(x.app_import_feed(handle, id, ...slices)))
    return id
  }
  const json = (name) => {
    const bytes = pull(x, Uint8Array, (ptr, n) => x[name](handle, ptr, n))
    return bytes.length ? JSON.parse(new TextDecoder().decode(bytes)) : null
  }
  const zones = createZones({
    ui: () => ({ exports: x, handle, wake() {} }), read: async (id) => store.get(id), add, cancel: (id) => x.app_import_cancel(handle, id),
    keep: (id, sample) => store.set(id, sample), decode, melody, zip: zipFiles, engine: async () => engine, download: (blob, name) => saved.push([blob, name]), status() {},
  })
  const song = {
    rate: RATE, decode, add, needs: () => json('app_sampled_needs'), cancel: (id) => x.app_import_cancel(handle, id),
    store: (id, sample) => store.set(id, sample), twin: (id, after) => x.app_sampled_twin(handle, id, after), read: async (id) => store.get(id),
    finish: (ids, about) => lend(x, [ids, about], (...slices) => x.app_sampled_add(handle, ...slices)), progress() {},
  }
  // Two sounds in a file open the dialog, and none is loaded yet.
  const list = text(JSON.stringify(['a', 'b'].map((name) => ({ path: `${name}.sfz`, text: '<region> sample=x.wav' }))))
  const dialog = () => lend(x, [text('Keys'), list], (...slices) => x.app_sampled_open(handle, 1, ...slices, 0))
  return { x, handle, store, saved, zones, song, dialog, json }
}

test('an instrument of recordings is loaded, saved as SFZ and read again', async () => {
  const heard = []
  const app = await openApp(async ({ channels }) => {
    heard.push(channels[0].length)
    // The one without a key is an A4; the others are as their names say.
    return heard.length === 1 ? [[0.3, 1, 69, 0.8, 0]] : [[0.3, 1, heard.length === 2 ? 60 : 48, 0.8, 0]]
  })
  const files = [file('Piano/Piano C3.wav', [tone(130.8, 1)]), file('Piano/Piano C4.wav', [tone(261.6, 1), tone(262, 1)]), file('Piano/Piano x.wav', [tone(440, 1)])]
  assert.deepEqual(app.zones.wanted(files), [])
  assert(app.dialog())
  assert.equal(app.zones.wanted([...files, new File([], 'notes.txt')]).length, 3)
  const source = await app.zones.open(files)
  assert.equal(heard.length, 3)
  await loadSampled(source, app.song)
  assert.equal(app.store.size, 3)
  const device = () => app.json('app_save').project.tracks[0].instrument.id
  await app.zones.save(2 * device())
  const [[blob, name]] = app.saved
  assert.equal(name, 'Piano.zip')
  const unpacked = await unzip(new File([blob], name))
  assert.deepEqual(unpacked.map((x) => x.webkitRelativePath || x.name).sort(), ['Piano.sfz', 'samples/Piano C3.wav', 'samples/Piano C4.wav', 'samples/Piano x.wav'])
  const sfz = await unpacked.find((x) => x.name.endsWith('.sfz')).text()
  assert.match(sfz, /sample=samples\/Piano x\.wav\n lokey=65 hikey=127 pitch_keycenter=69/)
  // The reader takes what the writer wrote, and the sounds are the same.
  const again = await readInstrument(unpacked)
  assert(lend(app.x, [text(again.name), again.data], (...slices) => app.x.app_sampled_open(app.handle, 1, ...slices, 0)))
  const ids = app.json('app_save').samples.map((s) => s.id)
  await loadSampled(again.source, app.song)
  assert.deepEqual(app.json('app_save').samples.map((s) => s.id), ids)
  // As FLAC, but not the one that is louder than such a file can hold.
  for (const data of app.store.get(ids[0]).channels) data[RATE / 2] = 1.5
  await app.zones.save(2 * device() + 1)
  const small = await unzip(new File([app.saved[1][0]], 'Piano.zip'))
  const names = small.map((x) => x.webkitRelativePath || x.name).filter((x) => x.startsWith('samples/')).sort()
  assert.equal(names.filter((x) => x.endsWith('.flac')).length, 2)
  const written = await small.find((x) => x.name.endsWith('.sfz')).text()
  assert.deepEqual([...written.matchAll(/sample=(.+)\n/g)].map((x) => x[1]).sort(), names)
  for (const x of small.filter((x) => x.name.endsWith('.flac'))) assert.equal(await x.slice(0, 4).text(), 'fLaC')
})

test('recordings nobody waits for any more are let go', async () => {
  const app = await openApp(async () => { throw Error('busy') })
  const files = [file('one.wav', [tone(300, 0.5)])]
  assert.equal(await app.zones.open(files), null)
  assert(app.dialog())
  // One that cannot be heard still gets a key.
  assert(await app.zones.open(files))
  assert.equal(app.json('app_sampled_needs').recordings.length, 1)
})

test('silence, level and a loop are found, and the copy repeats without a click', () => {
  const left = tone(441, 2)
  const measured = zoneWork(edits, { kind: 'measure', rate: RATE, channels: [left], from: 0, to: 2 }).row
  assert(Math.abs(measured[0] - 0.25) < 0.02 && measured[1] === 2 && Math.abs(measured[2] - 0.5 / Math.SQRT2) < 0.01)
  assert.deepEqual(zoneWork(edits, { kind: 'measure', rate: RATE, channels: [new Float32Array(RATE)], from: 0, to: 1 }).row, [0, 0, 0])
  const loops = zoneWork(edits, { kind: 'loops', rate: RATE, channels: [left, left.slice()], from: 0.25, to: 2 }).row
  const [from, to, fault] = loops
  assert(loops.length === 9 && to - from >= 0.1 && from >= 0.25 && to <= 2 && fault < 0.01)
  const { channels } = zoneWork(edits, { kind: 'fade', rate: RATE, channels: [left, left.slice()], from, to })
  const [a, b] = [Math.round(from * RATE), Math.round(to * RATE)]
  const step = Math.max(...left.slice(1).map((v, i) => Math.abs(v - left[i])))
  assert(channels.length === 2 && Math.abs(channels[0][b - 1] - channels[0][a]) <= step * 1.01)
  assert.throws(() => zoneWork(edits, { kind: 'fade', rate: RATE, channels: [left], from: 1, to: 1 }), /does not fit/)
})

function fakeApp(job, takes) {
  const memory = new WebAssembly.Memory({ initial: 1 })
  const done = []
  const state = { job }
  const x = {
    memory, blood_alloc: () => 1024, blood_free() {},
    app_zones_job(handle, ptr, n) {
      const bytes = text(state.job ? JSON.stringify(state.job) : '')
      if (n) new Uint8Array(memory.buffer, ptr, n).set(bytes)
      return bytes.length
    },
    app_zones_done(handle, id, ptr, n) {
      done.push([id, ...new Float64Array(memory.buffer, ptr, n)])
      state.job = null
      return takes
    },
  }
  return { x, done, state }
}

test('work on recordings is given back, taken back when refused, and dropped when it is no longer wanted', async () => {
  const audio = { rate: RATE, channels: [tone(441, 2)] }
  const parts = [{ sample: 5, name: 'Keys: a', from: 0.5, to: 1.5 }]
  for (const takes of [true, false]) {
    const { x, done, state } = fakeApp({ id: 7, kind: 'fade', parts }, takes)
    const [kept, gone] = [[], []]
    const zones = createZones({
      ui: () => ({ exports: x, handle: 1, wake() {} }), read: async () => audio, add: async () => 9, keep: (id) => kept.push(id), cancel: (id) => gone.push(id),
      worker: () => ({ run: async (part) => zoneWork(edits, part), stop() {} }),
    })
    await zones.work(6)
    assert.equal(done.length, 0)
    await zones.work(7)
    assert.deepEqual(done, [[7, 9]])
    assert.deepEqual([kept, gone], takes ? [[9], []] : [[], [9]])
    // The song's own audio is not touched, even by a worker that takes what it is given.
    assert.equal(audio.channels[0].length, 2 * RATE)
    state.job = { id: 8, kind: 'measure', parts: [{ ...parts[0], sample: 6 }] }
    const failing = createZones({ ui: () => ({ exports: x, handle: 1, wake() {} }), read: async () => null, worker: () => ({ stop() {} }) })
    await assert.rejects(failing.work(8), /missing/)
    assert.deepEqual(done.at(-1), [8])
  }
})

test('a WAV file keeps 24 bits, and what is louder than full scale', async () => {
  const quiet = await decode(wavFile({ rate: 44100, channels: [Float32Array.of(0.5, -1, 1), Float32Array.of(0, 0.25, -0.25)] }))
  assert.deepEqual(quiet, { rate: 44100, channels: [Float32Array.of(0.5, -1, 8388607 / 8388608), Float32Array.of(0, 0.25, -0.25)] })
  const loud = new DataView(await wavFile({ rate: 44100, channels: [Float32Array.of(1.5)] }).arrayBuffer())
  assert.deepEqual([loud.getUint16(20, true), loud.getFloat32(44, true)], [3, 1.5])
})
