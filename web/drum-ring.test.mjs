// "Tune to the song…" from end to end: the real app makes the plans, the real engine plays them, and the kick is measured again
// after it was tuned.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { A11Y, STRIDE } from './blood-ui/abi.js'
import { createPlayer } from './capture-worker.js'
import { createDrumRing, kickParts } from './drum-ring.js'
import { drainEffects, instantiate, lend, pull } from './wasm.js'

const RATE = 48000
const LISTEN = 370
const DRUM_MACHINE = 103
const wasm = await readFile(new URL('../dist/engine.wasm', import.meta.url))
const appModule = new WebAssembly.Module(await readFile(new URL('../dist/app.wasm', import.meta.url)))
const encode = (text) => new TextEncoder().encode(text)
const decode = (bytes) => new TextDecoder().decode(bytes)

/** A kick that falls to `hz`. */
function kick(hz) {
  let turn = 0
  return Float32Array.from({ length: RATE }, (_, i) => {
    turn += (hz + 200 * Math.exp(-i / RATE / 0.012)) / RATE
    return 0.8 * Math.sin(2 * Math.PI * turn) * Math.exp(-i / RATE / 0.12)
  })
}

function open() {
  const x = instantiate(appModule)
  const handle = x.open_surface(1440, 900, 0)
  const samples = new Map()
  const save = () => JSON.parse(decode(pull(x, Uint8Array, (ptr, n) => x.app_save(handle, ptr, n))))
  const load = (song) => assert(lend(x, [encode(JSON.stringify(song))], (ptr, n) => x.app_load(handle, ptr, n)))
  const add = (name, data) => {
    const id = lend(x, [encode(name)], (ptr, n) => x.app_import_begin(handle, ptr, n, RATE, 1, data.length))
    assert(id && lend(x, [data, data], (...slices) => x.app_import_feed(handle, id, ...slices)))
    assert(x.app_import_end(handle, id, -1, -1))
    samples.set(id, { rate: RATE, channels: [data] })
    return id
  }
  const ring = createDrumRing({
    ui: () => ({ exports: x, handle, wake() {} }), audio: { sampleRate: () => RATE, load: async (id) => samples.get(id) },
    store: { sample: async (id) => samples.get(id) }, wasm: async () => wasm, player: createPlayer,
    hits: async () => [[0, 0, 1], [0.1, 2, 0.5], [0.5, 1, 1], [1, 0, 0.5], [1.02, 1, 1]],
  })
  let now = 0n
  const step = (kind = 0, a = 0, b = 0) => {
    now += 16_666_667n
    lend(x, [new Uint32Array(32)], (ptr, n) => x.step_surface(handle, now, kind, 0, a, b, ptr, n))
  }
  function controls() {
    step()
    const names = x.blood_alloc(65536, 16) >>> 0
    const nodes = x.blood_alloc(500 * STRIDE.control, 16) >>> 0
    const length = x.read_surface_names(handle, names, 65536)
    const count = x.read_surface_controls(handle, nodes, 500)
    const view = new DataView(x.memory.buffer, nodes)
    const text = new Uint8Array(x.memory.buffer, names, length)
    const all = Array.from({ length: count }, (_, i) => {
      const at = i * STRIDE.control
      const [left, top, w, h] = [0, 4, 8, 12].map((k) => view.getFloat32(at + A11Y.x + k, true))
      const from = view.getUint32(at + A11Y.labelAt, true)
      return { name: decode(text.slice(from, from + view.getUint32(at + A11Y.labelLen, true))), x: left + w / 2, y: top + h / 2 }
    })
    x.blood_free(names, 65536)
    x.blood_free(nodes, 500 * STRIDE.control)
    return all
  }
  return {
    x, handle, save, load, add, ring,
    names: () => controls().map(({ name }) => name),
    press(name) {
      const found = controls().findLast((one) => one.name === name)
      assert(found, `there is no "${name}"`)
      for (const kind of [3, 4, 5]) step(kind, found.x * 16, found.y * 16)
      now += 1_000_000_000n
      step()
    },
    run: (name) => assert(lend(x, [encode(name)], (ptr, n) => x.app_run(handle, ptr, n)), name),
    asked: () => drainEffects(x, handle).filter(([effect]) => effect === LISTEN).map(([, argument]) => argument),
  }
}

test('the kick of a drum machine is heard at 58 Hz, tuned to C2 and heard there again', async () => {
  const app = open()
  const id = app.add('Kick', kick(58))
  const [{ name }] = app.save().project.tracks
  for (const step of [`${name} menu`, 'Instrument', 'Drum machine']) app.press(step)
  const song = app.save()
  song.project.key = { tonic: 5, scale: 1 }
  const drums = song.project.tracks.find(({ instrument }) => instrument)
  assert.equal(drums.instrument.kind, DRUM_MACHINE)
  const { params, samples } = drums.instrument
  // The recording is on the first pad, with a long decay.
  Object.assign(params, { 0: 6, 1: 0, 4: 8 })
  samples[0] = id
  app.load(song)
  const pitches = () => app.save().project.tracks.find((track) => track.id === drums.id).instrument.params.filter((_, i) => i % 13 === 1)
  async function tune() {
    for (const step of [`${drums.name} menu`, 'Sound and layers', 'Tune to the song…']) app.press(step)
    assert(app.asked().includes(1))
    await app.ring.start()
    assert.equal(app.x.app_drum_ring_done(app.handle, 0, 0), 0, 'the app still waits')
    app.press('Apply')
    return pitches()
  }
  const before = pitches()
  const after = await tune()
  // 58 Hz lies 2.08 semitones below C2, the fifth of F.
  assert(Math.abs(after[0] - 2.08) < 0.12, `the kick moved by ${after[0]}`)
  // The hats and the cymbals have no pitch.
  for (const pad of [6, 8, 10, 13, 15]) assert.equal(after[pad], before[pad])
  assert(after.every((pitch, pad) => Math.abs(pitch - before[pad]) <= 3))
  // Heard again, everything fits.
  assert.deepEqual(await tune(), after)
  app.run('Undo')
  assert.deepEqual(pitches(), before)
})

test('the kick of a loop is heard as the clip has it, and nothing changes', async () => {
  const app = open()
  const hit = kick(58)
  app.add('Loop', Float32Array.from({ length: 2 * RATE }, (_, i) => hit[i % RATE]))
  app.run('Select all clips')
  const before = app.save()
  app.run('Pitch of the kick…')
  assert.deepEqual(app.asked(), [1])
  await app.ring.start()
  assert(app.names().includes('Close') && !app.names().includes('Listen again'))
  assert.deepEqual(app.save(), before)
})

test('only kicks that ring alone but for hats are measured, the strongest first', () => {
  const rows = [[0, 0, 0.5], [0.2, 2, 1], [0.5, 0, 1], [0.55, 1, 1], [1, 0, 0.9]]
  assert.deepEqual(kickParts(rows, 1.4), [[1, 1.4], [0, 0.5]])
})
