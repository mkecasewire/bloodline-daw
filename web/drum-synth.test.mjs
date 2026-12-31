// The drum synth in the real app and engine: a drum part of a MIDI file is put on it, saved, exported, frozen and split.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { A11Y, STRIDE } from './blood-ui/abi.js'
import { Engine } from './engine.js'
import { createFreezer } from './freeze.js'
import { renderPart } from './render-worker.js'
import { drainEffects, instantiate, lend, planSamples, pull } from './wasm.js'
import { renderMix } from './wav.js'

const RATE = 48000
const DRUM_SYNTH = 114
const bytes = await readFile(new URL('../dist/engine.wasm', import.meta.url))
const engineModule = new WebAssembly.Module(bytes)
const appModule = new WebAssembly.Module(await readFile(new URL('../dist/app.wasm', import.meta.url)))
const encode = (value) => new TextEncoder().encode(value)
const decode = (data) => new TextDecoder().decode(data)

/** The app on a surface that is never shown. Controls are pressed by the name a screen reader gives them. */
function openApp(samples = new Map()) {
  const x = instantiate(appModule)
  const handle = x.open_surface(1440, 900, 0)
  let now = 0n
  const read = (name, Type, ...args) => pull(x, Type, (ptr, length) => x[name](handle, ...args, ptr, length))
  function step(kind = 0, mods = 0, a = 0, b = 0) {
    now += 16_666_667n
    lend(x, [new Uint32Array(32)], (ptr, length) => x.step_surface(handle, now, kind, mods, a, b, ptr, length))
  }
  function controls() {
    step()
    const names = x.blood_alloc(65536, 16) >>> 0
    const nodes = x.blood_alloc(500 * STRIDE.control, 16) >>> 0
    const length = x.read_surface_names(handle, names, 65536)
    const count = x.read_surface_controls(handle, nodes, 500)
    const view = new DataView(x.memory.buffer, nodes)
    const all = Array.from({ length: count }, (_, i) => {
      const at = i * STRIDE.control
      const [left, top, w, h] = [0, 4, 8, 12].map((k) => view.getFloat32(at + A11Y.x + k, true))
      const from = view.getUint32(at + A11Y.labelAt, true)
      return { name: decode(new Uint8Array(x.memory.buffer, names, length).slice(from, from + view.getUint32(at + A11Y.labelLen, true))), x: left + w / 2, y: top + h / 2 }
    })
    x.blood_free(names, 65536)
    x.blood_free(nodes, 500 * STRIDE.control)
    return all
  }
  return {
    x, handle, samples, step,
    press(...path) {
      for (const name of path) {
        const found = controls().findLast((one) => one.name === name)
        assert(found, `there is no "${name}" among ${controls().map((one) => one.name).join(', ')}`)
        for (const kind of [3, 4, 5]) step(kind, 0, found.x * 16, found.y * 16)
        now += 1_000_000_000n
        step()
      }
    },
    import(name, { rate, channels }) {
      const id = lend(x, [encode(name)], (ptr, n) => x.app_import_begin(handle, ptr, n, rate, channels.length, channels[0].length))
      assert(id && lend(x, [channels[0], channels[1] ?? channels[0]], (...slices) => x.app_import_feed(handle, id, ...slices)))
      return id
    },
    plan: () => read('app_plan', Float64Array, 0),
    json: () => JSON.parse(decode(read('app_save', Uint8Array))),
    load: (json) => lend(x, [encode(JSON.stringify(json))], (ptr, n) => x.app_load(handle, ptr, n)),
    render: {
      request: () => JSON.parse(decode(read('app_render_request', Uint8Array)) || '[]'),
      input: (place) => read('app_render_input', Float64Array, place),
      done: (ids) => lend(x, [Uint32Array.from(ids)], (ptr, n) => x.app_render_done(handle, ptr, n)),
      cancel: (id) => x.app_import_cancel(handle, id),
    },
  }
}

/** A MIDI file with notes `[beat, key]` on the channel of drums. */
function midi(notes) {
  const events = notes.flatMap(([beat, key]) => [[beat * 96, [0x99, key, 100]], [beat * 96 + 12, [0x89, key, 0]]]).sort((a, b) => a[0] - b[0])
  let now = 0
  const track = events.flatMap(([at, event]) => {
    const wait = at - now
    now = at
    return [0x80 | (wait >> 7), wait & 127, ...event]
  }).concat(0, 0xff, 0x2f, 0)
  return Uint8Array.from([...encode('MThd'), 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, ...encode('MTrk'), 0, 0, track.length >> 8, track.length & 255, ...track])
}

// All pads of a kit play, and the hats cut each other off.
const PART = [[0, 36], [0.25, 42], [0.5, 46], [0.75, 42], [1, 38], [1.03125, 38], [1.0625, 38], [1.5, 39], [1.5, 37], [2, 36], [2, 49], [2.5, 44],
  [2.75, 40], [3, 50], [3.125, 48], [3.25, 47], [3.375, 45], [3.5, 43], [3.625, 41], [3.75, 51]]

/** The app with the part on a kit of the drum synth, chosen in the panel. */
function song() {
  const app = openApp()
  assert(lend(app.x, [encode('Beat'), midi(PART)], (...slices) => app.x.app_midi_import(app.handle, ...slices, -1, -1)))
  const [track] = app.json().project.tracks
  app.press(`${track.name} menu`, 'Instrument', 'Drum machine', 'Drum synth')
  const [{ instrument }] = app.json().project.tracks
  assert.equal(instrument.kind, DRUM_SYNTH)
  assert.equal(instrument.params.length, 192)
  return app
}

async function listen(app) {
  const engine = new Engine(engineModule, RATE)
  for (const id of planSamples(app.plan())) {
    const { channels } = app.samples.get(id)
    assert(engine.begin(id, channels.length, channels[0].length))
    for (let at = 0; at < channels[0].length; at += 16384) engine.write(id, at, channels.map((data) => data.subarray(at, at + 16384)))
  }
  const { blocks } = await renderMix(engine, app.plan(), RATE)
  return [0, 1].map((side) => blocks.flatMap((block) => [...block[side]]))
}

/** The largest difference as a share of full level. */
function apart(a, b) {
  let most = 0
  for (const side of [0, 1]) for (let i = 0; i < Math.max(a[side].length, b[side].length); i++) most = Math.max(most, Math.abs((a[side][i] ?? 0) - (b[side][i] ?? 0)))
  return most
}

test('a kit from the list keeps the part of a MIDI file and sounds the same in every export and after opening it again', async () => {
  const app = song()
  app.press('Next')
  const first = await listen(app)
  // The kits of the list are at the level of the drum machine, about 4 dB lower than they once were.
  assert(first[0].some((x) => Math.abs(x) > 0.13) && first.flat().every(Number.isFinite))
  assert.equal(apart(first, await listen(app)), 0)
  const saved = app.json()
  assert.deepEqual(saved.notes[0].notes.filter((_, i) => i % 5 === 2).sort(), PART.map(([, key]) => key).sort())
  const again = openApp()
  assert(again.load(saved))
  assert.deepEqual(again.json(), saved)
  assert.equal(apart(first, await listen(again)), 0)
})

test('a split kit sounds as before, and so does a frozen one', async () => {
  const app = song()
  const [name] = app.json().project.tracks.map((track) => track.name)
  const before = await listen(app)
  app.press(`${name} menu`, 'Freeze and flatten', 'Freeze')
  assert(drainEffects(app.x, app.handle).some(([effect]) => effect === 181), 'the app asked for nothing')
  await createFreezer({
    app: app.render,
    audio: { sampleRate: () => RATE, load: async (id) => app.samples.get(id), provide: async () => {}, dropSample() {} },
    make: async (job) => ({ channels: await renderPart({ ...job, wasm: bytes }) }),
    ready: async () => {},
    importSample: async (label, sample) => app.import(label, sample),
    store: { putSample: (id, sample) => app.samples.set(id, sample) },
    status() {},
    report: (words) => assert.fail(words),
  }).run()
  app.step()
  assert.equal(app.plan()[9], 0)
  assert(apart(before, await listen(app)) < 1e-4)

  const other = song()
  other.press(`${name} menu`, 'Sound and layers', 'Split all drums')
  assert(other.json().project.tracks.filter((track) => track.instrument?.kind === DRUM_SYNTH).length > 10)
  assert(apart(before, await listen(other)) < 1e-5)
})
