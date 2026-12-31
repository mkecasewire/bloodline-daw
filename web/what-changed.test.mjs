// A track of another version with the real app and engine: node --test web/what-changed.test.mjs, after node tools/build.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { A11Y, STRIDE } from './blood-ui/abi.js'
import { Engine } from './engine.js'
import { addTracks } from './exchange.js'
import { drainEffects, instantiate, lend, planSamples, pull } from './wasm.js'
import { renderMix } from './wav.js'
import { createWhatChanged } from './what-changed.js'

const RATE = 48000
const [engineModule, appModule] = await Promise.all(['engine', 'app'].map(async (name) =>
  new WebAssembly.Module(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url)))))
const encode = (text) => new TextEncoder().encode(text)
const decode = (bytes) => new TextDecoder().decode(bytes)
const wave = (step) => ({ rate: RATE, channels: [Float32Array.from({ length: RATE }, (_, i) => 0.5 * Math.sin(i * step) * Math.exp(-(i % 12000) / 3000))] })

/** The app on a surface that is never shown, with one recording on a track. */
function openApp(sound) {
  const x = instantiate(appModule)
  const handle = x.open_surface(1440, 900, 0)
  const samples = new Map()
  let now = 0n
  const read = (name, Type) => pull(x, Type, (ptr, length) => x[name](handle, ptr, length))
  function step(kind = 0, a = 0, b = 0) {
    now += 1_000_000_000n
    lend(x, [new Uint32Array(32)], (ptr, length) => x.step_surface(handle, now, kind, 0, a, b, ptr, length))
  }
  function press(name) {
    step()
    const names = x.blood_alloc(65536, 16) >>> 0
    const nodes = x.blood_alloc(500 * STRIDE.control, 16) >>> 0
    const length = x.read_surface_names(handle, names, 65536)
    const count = x.read_surface_controls(handle, nodes, 500)
    const view = new DataView(x.memory.buffer, nodes)
    let place
    for (let at = 0; at < count * STRIDE.control; at += STRIDE.control) {
      const from = view.getUint32(at + A11Y.labelAt, true)
      if (decode(new Uint8Array(x.memory.buffer, names, length).slice(from, from + view.getUint32(at + A11Y.labelLen, true))) !== name) continue
      const [left, top, w, h] = [0, 4, 8, 12].map((k) => view.getFloat32(at + A11Y.x + k, true))
      place = [(left + w / 2) * 16, (top + h / 2) * 16]
    }
    x.blood_free(names, 65536)
    x.blood_free(nodes, 500 * STRIDE.control)
    assert(place, `there is no "${name}"`)
    for (const kind of [3, 4, 5]) step(kind, ...place)
    step()
  }
  const app = {
    x, handle, samples, step, press, read,
    begin: ({ name, rate, channels, frames }) => lend(x, [encode(name)], (ptr, n) => x.app_import_begin(handle, ptr, n, rate, channels, frames)),
    feed: (id, left, right) => lend(x, [left, right], (...slices) => x.app_import_feed(handle, id, ...slices)),
    json: () => JSON.parse(decode(read('app_save', Uint8Array))),
    load: (json) => lend(x, [encode(JSON.stringify(json))], (ptr, n) => x.app_load(handle, ptr, n)),
    asked: () => drainEffects(x, handle).map(([effect, argument]) => [effect, argument]),
  }
  const id = app.begin({ name: 'Loop', rate: RATE, channels: 1, frames: RATE })
  assert(id && app.feed(id, sound.channels[0], sound.channels[0]))
  samples.set(id, sound)
  x.app_import_end(handle, id, 500, 150)
  return app
}

async function listen(app) {
  const engine = new Engine(engineModule, RATE)
  const plan = pull(app.x, Float64Array, (...out) => app.x.app_plan(app.handle, 0, ...out))
  for (const id of planSamples(plan)) {
    const { channels } = app.samples.get(id)
    assert(engine.begin(id, channels.length, channels[0].length))
    for (let at = 0; at < channels[0].length; at += 16384) engine.write(id, at, channels.map((data) => data.subarray(at, at + 16384)))
  }
  const { blocks } = await renderMix(engine, plan, RATE)
  return [0, 1].map((side) => blocks.flatMap((block) => [...block[side]]))
}

test('a track of a file sounds in the song as it did there, though its recording has a number that is taken', async () => {
  const [old, now] = [openApp(wave(0.06)), openApp(wave(0.031))]
  const saved = old.json()
  Object.assign(saved.project.tracks[0], { name: 'Good chorus', gain: 0.4, pan: -0.5, effects: [{ id: 900, kind: 3, on: true, params: [0.25, 60, 20, 20000, 0, 50] }] })
  saved.project.next_id = 1000
  assert(old.load(saved))
  assert.deepEqual(now.json().samples.map(({ id }) => id), saved.samples.map(({ id }) => id))
  const before = now.json()

  let offered
  const file = { name: 'old.bloodline' }
  const changed = createWhatChanged({
    ui: () => ({ exports: now.x, handle: now.handle, wake() {} }), store: {},
    readSong: async (asked) => { assert.equal(asked, file); return { json: encode(JSON.stringify(old.json())), samples: old.samples } },
    offer: (name, tracks) => {
      offered = tracks
      assert(lend(now.x, [encode(name), tracks.json, Uint32Array.from(tracks.samples.keys())], (...args) => now.x.app_tracks_open(now.handle, ...args)))
    },
  })
  await changed.compare(file)
  now.asked()
  now.press('Take this track…')
  assert.deepEqual(now.asked().filter(([effect]) => effect === 424), [[424, 0]])
  await changed.bring(0, now.read('app_tracks_json', Uint8Array))
  assert.deepEqual(now.json(), before, 'looking at the track changed the song')
  now.press('Add to song')
  assert(now.asked().some(([effect]) => effect === 146))
  await addTracks({ json: now.read('app_tracks_json', Uint8Array), samples: offered.samples }, {
    samples: () => now.json().samples, read: async (id) => now.samples.get(id), begin: now.begin, feed: now.feed,
    drop: (id) => now.x.app_import_cancel(now.handle, id), store: (id, sample) => now.samples.set(id, sample),
    add: (json, pairs) => lend(now.x, [json, Uint32Array.from(pairs.flat())], (...args) => now.x.app_tracks_add(now.handle, ...args)),
  })
  const mixed = now.json()
  assert.deepEqual(mixed.project.tracks.map(({ name }) => name), [before.project.tracks[0].name, 'Good chorus'])
  assert.equal(mixed.samples.length, 2)
  mixed.project.tracks[0].mute = true
  assert(now.load(mixed))
  const [was, is] = [await listen(old), await listen(now)]
  assert(was[0].some((v) => Math.abs(v) > 0.05))
  for (const side of [0, 1]) for (let i = 0; i < Math.max(was[side].length, is[side].length); i++) {
    assert(Math.abs((was[side][i] ?? 0) - (is[side][i] ?? 0)) < 1e-6, `sample ${i} differs`)
  }
})

test('a track of an earlier version brings the audio that its numbers meant there', async () => {
  const asked = []
  const offers = []
  const changed = createWhatChanged({
    store: {
      versions: async () => [{ id: 7, name: 'Good chorus', time: 0 }],
      sample: async (id, version) => { asked.push([id, version]); return id === 2 ? undefined : { id } },
    },
    offer: (...args) => offers.push(args),
  })
  const json = encode('{"samples":[{"id":1},{"id":2}]}')
  await changed.bring(7, json)
  assert.deepEqual(asked, [[1, 7], [2, 7]])
  assert.deepEqual(offers, [['Good chorus', { json, samples: new Map([[1, { id: 1 }]]) }]])
  await assert.rejects(changed.bring(8, json), /no longer here/)
})
