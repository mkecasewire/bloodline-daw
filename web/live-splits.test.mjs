// A rack of a Live set with chains side by side, from the set to the sound. Needs dist/app.wasm and dist/engine.wasm.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Engine } from './engine.js'
import { chunks, instantiate, lend, planSamples, pull } from './wasm.js'

const RATE = 48000
const wasm = async (name) => new WebAssembly.Module(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url)))
const [app, engine] = await Promise.all([wasm('app'), wasm('engine')])
const encode = (value) => new TextEncoder().encode(value)
const v = (name, value) => `<${name} Value="${value}" />`
const setting = (name, value) => `<${name}>${v('Manual', value)}</${name}>`

// Noise that is too quiet for the limiter to touch.
let seed = 7
const noise = Float32Array.from({ length: RATE }, () => 0.1 * (((seed = (seed * 48271) % 2147483647) / 2147483647) * 2 - 1))

/** The left side of a track with the noise through these devices of Live. */
function heard(devices) {
  const clip = `<AudioClip>${v('CurrentStart', 0)}${v('CurrentEnd', 2)}<Loop>${v('LoopStart', 0)}${v('LoopEnd', 1)}${v('LoopOn', false)}</Loop>${v('IsWarped', false)}<SampleRef><FileRef>${v('Path', 'D:/noise.wav')}</FileRef>${v('DefaultDuration', RATE)}${v('DefaultSampleRate', RATE)}</SampleRef></AudioClip>`
  const xml = `<Ableton><LiveSet><Tracks><AudioTrack Id="9"><DeviceChain><MainSequencer><Sample><ArrangerAutomation><Events>${clip}</Events></ArrangerAutomation></Sample></MainSequencer><DeviceChain><Devices>${devices}</Devices></DeviceChain></DeviceChain></AudioTrack></Tracks></LiveSet></Ableton>`
  const x = instantiate(app)
  const h = x.open_surface(800, 600, 0)
  assert.ok(lend(x, [encode('Set'), encode(xml)], (...slices) => x.app_live_open(h, ...slices)))
  const id = lend(x, [encode('Noise')], (name, length) => x.app_import_begin(h, name, length, RATE, 1, noise.length))
  lend(x, [noise], (ptr, length) => x.app_import_feed(h, id, ptr, length, ptr, length))
  assert.ok(lend(x, [Uint32Array.of(id)], (ptr, length) => x.app_live_build(h, ptr, length)))
  const { project } = JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (ptr, length) => x.app_save(h, ptr, length))))
  const plan = pull(x, Float64Array, (ptr, length) => x.app_plan(h, 0, ptr, length))
  const e = new Engine(engine, RATE)
  for (const sample of planSamples(plan)) {
    assert.ok(e.begin(sample, 1, noise.length))
    for (const { at, parts } of chunks([noise])) e.write(sample, at, parts)
  }
  assert.equal(lend(e.x, [plan], (ptr, length) => e.x.bl_plan(e.handle, ptr, length)), 0)
  e.x.bl_play(e.handle, 0)
  const ptr = e.x.blood_alloc(4096 * 8, 16) >>> 0
  const out = new Float32Array(4096 * 10)
  for (let at = 0; at < out.length; at += 4096) {
    e.x.bl_render(e.handle, ptr, 4096, ptr + 4096 * 4, 4096)
    out.set(new Float32Array(e.x.memory.buffer, ptr, 4096), at)
  }
  return { out, late: e.x.bl_latency(e.handle), tracks: project.tracks }
}

test('a clean and a distorted chain of a Live rack sound together at their levels, without a delay between them', () => {
  const on = setting('On', true)
  const chain = (level, devices) => `<AudioEffectBranch><DeviceChain><AudioToAudioDeviceChain><Devices>${devices}</Devices></AudioToAudioDeviceChain></DeviceChain><MixerDevice>${setting('Volume', level)}${setting('Panorama', 0)}${setting('Speaker', true)}</MixerDevice></AudioEffectBranch>`
  const limiter = `<Limiter>${on}${setting('Ceiling', 0)}</Limiter>`
  const dirt = `<Saturator>${on}${setting('PreDrive', 18)}${setting('PostDrive', -18)}</Saturator>${limiter}`
  const both = heard(`<AudioEffectGroupDevice>${on}<Branches>${chain(0.5, '')}${chain(0.25, dirt)}</Branches></AudioEffectGroupDevice>`)
  assert.equal(both.tracks.length, 1)
  assert.deepEqual(both.tracks[0].effects.map(({ branch }) => branch ?? 0), [0, 2, 2])
  // The distorted chain comes late, and the clean one has to wait for it.
  const dirty = heard(dirt)
  assert.ok(both.late > 0 && both.late === dirty.late)
  let [apart, difference] = [0, 0]
  for (let i = 8192; i < both.out.length; i++) {
    apart = Math.max(apart, Math.abs(both.out[i] - 0.5 * noise[i - both.late] - 0.25 * dirty.out[i]))
    difference = Math.max(difference, Math.abs(noise[i - both.late] - dirty.out[i]))
  }
  assert.ok(difference > 0.005, 'the distortion does nothing')
  assert.ok(apart < 1e-5, `${apart} apart`)
})
