// A song of another length, from the panel to the exported file and the variants. Run after `node tools/build.mjs`.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { A11Y, STRIDE } from './blood-ui/abi.js'
import { fitVariant } from './song-variants.js'
import { drainEffects, instantiate, lend, planSamples, pull } from './wasm.js'
import { exportFiles } from './wav.js'

const RATE = 48000
const module = async (name) => new WebAssembly.Module(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url)))
const [engineModule, appModule] = await Promise.all(['engine', 'app'].map(module))
const encode = (value) => new TextEncoder().encode(value)
const decode = (bytes) => new TextDecoder().decode(bytes)
const DELAY = 3

/** The app with 20 bars of two seconds, a delay on the track that rings on, and what the test does to it. */
function open() {
  const x = instantiate(appModule)
  const h = x.open_surface(1440, 900, 0)
  const header = x.blood_alloc(128, 16) >>> 0
  const read = (name, Type = Uint8Array) => pull(x, Type, (ptr, length) => x[name](h, ptr, length))
  let now = 0n
  const step = (kind = 0, a = 0, b = 0) => { now += 16_666_667n; assert.ok(x.step_surface(h, now, kind, 0, a, b, header, 32)) }
  const plane = (name, stride, most) => {
    const ptr = x.blood_alloc(stride * most, 16) >>> 0
    const bytes = new Uint8Array(x.memory.buffer, ptr, stride * x[name](h, ptr, most)).slice()
    x.blood_free(ptr, stride * most)
    return bytes
  }
  const click = (name) => {
    step()
    const cells = plane('read_surface_controls', STRIDE.control, 1000)
    const names = plane('read_surface_names', 1, 40000)
    const data = new DataView(cells.buffer)
    for (let at = 0; at < cells.length; at += STRIDE.control) {
      const from = data.getUint32(at + A11Y.labelAt, true)
      if (decode(names.subarray(from, from + data.getUint32(at + A11Y.labelLen, true))) !== name) continue
      const [left, top, w, tall] = [0, 4, 8, 12].map((k) => data.getFloat32(at + A11Y.x + k, true))
      for (const kind of [3, 4, 5]) step(kind, Math.round((left + w / 2) * 16), Math.round((top + tall / 2) * 16))
      now += 1_000_000_000n
      return step()
    }
    assert.fail(`no control ${name}`)
  }
  const run = (name) => { assert.ok(lend(x, [encode(name)], (ptr, length) => x.app_run(h, ptr, length))); step() }
  const wave = Float32Array.from({ length: 40 * RATE }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 220 * i) / RATE))
  const id = lend(x, [encode('Tone')], (ptr, length) => x.app_import_begin(h, ptr, length, RATE, 1, wave.length))
  assert.ok(lend(x, [wave, wave], (...args) => x.app_import_feed(h, id, ...args)) && x.app_import_end(h, id, 0, -1))
  step()
  run('Add effect: Delay')
  assert.ok(JSON.parse(decode(read('app_save'))).project.tracks[0].effects.some(({ kind }) => kind === DELAY))
  return { x, h, read, run, click, wave, id, effects: () => drainEffects(x, h) }
}

test('a song of 40 seconds becomes a variant of exactly 30, and the long one is untouched', async () => {
  const { x, h, read, run, click, wave, effects } = open()
  const long = decode(read('app_save'))
  run('Fit to a length…')
  click('30 s')
  click('Open as a variant')
  assert.ok(effects().some(([effect]) => effect === 308))
  assert.equal(decode(read('app_save')), long)

  let stored
  const kept = new Map()
  const told = []
  let active = 'Original'
  const store = {
    writable: () => true,
    variants: async () => ({ active, others: [...kept.keys()].map((name) => ({ name })) }),
    tryVariant: async (name) => { kept.set(active, stored); active = name },
  }
  const app = { name: () => decode(read('app_fit_name')), finish: (go) => !!x.app_fit_length(h, go) }
  await fitVariant({ store, save: async () => { stored = decode(read('app_save')) }, app, inform: (text) => told.push(text) })
  assert.equal(active, '30 seconds')
  assert.equal(kept.get('Original'), long)
  assert.notEqual(stored, long)
  assert.match(told[0], /30 seconds/)

  const plan = pull(x, Float64Array, (ptr, length) => x.app_plan(h, 0, ptr, length))
  const samples = new Map(planSamples(plan).map((id) => [id, { rate: RATE, channels: [wave] }]))
  const settings = JSON.parse(decode(read('app_export_settings')))
  const make = (more) => exportFiles({ module: engineModule, plan, samples, projectRate: RATE, settings: { ...settings, format: 'wav', bits: 32, ...more } })
  for (const rate of [48000, 44100]) {
    const { files: [file] } = await make({ rate })
    assert.equal(file.frames, 30 * rate)
    const bytes = Buffer.concat(file.parts)
    const from = bytes.indexOf('data') + 8
    const loudest = (first, last) => {
      let most = 0
      for (let i = Math.round(first * rate) * 2; i < Math.round(last * rate) * 2; i++) most = Math.max(most, Math.abs(bytes.readFloatLE(from + i * 4)))
      return most
    }
    // It plays to the end and has died away on the last frame.
    assert.ok(loudest(26, 27) > 0.1 && loudest(29.999, 30) < 0.001)
  }
  // An export that lets the delay ring as before is not as long.
  const { files: [free] } = await make({ rate: RATE, ends: false })
  assert.notEqual(free.frames, 30 * RATE)
})

test('without room for another variant the song stays as it is', async () => {
  const { x, h, read, run, click, effects } = open()
  const long = decode(read('app_save'))
  run('Fit to a length…')
  click('Open as a variant')
  effects()
  const store = { writable: () => true, variants: async () => ({ active: 'Original', others: [] }), tryVariant: async () => { throw Error('Four variants are already in use.') } }
  const app = { name: () => decode(read('app_fit_name')), finish: (go) => !!x.app_fit_length(h, go) }
  await assert.rejects(fitVariant({ store, save: async () => {}, app, inform: assert.fail }), /Four variants/)
  assert.equal(decode(read('app_save')), long)
  assert.equal(app.name(), '')
})
