// Proves that tools/fuzz/devices.mjs catches a device broken on purpose.
// Run: PATH="/home/antigravity/.local/blood-0.0.28:$PATH" node --test tools/fuzz/devices.test.mjs
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Random } from './damage.mjs'
import { loadCatalog, makeDeviceCase, outputBoost, runDeviceCase } from './devices.mjs'
import { buildCopy, check, Failure, Instance, open } from './targets.mjs'

test('peak allowance follows requested output, not drive, resonance or dry effects', () => {
  const { modules } = open('devices')
  const catalog = loadCatalog(Instance, modules.readers)
  function boost(kind, changes) {
    const defaults = catalog.kinds.find(k => k.kind === kind).params.map(p => p.default)
    assert.equal(outputBoost(kind, defaults, defaults), 1)
    return outputBoost(kind, Object.assign([...defaults], changes), defaults)
  }
  for (const [kind, level, initial] of [[106, 15, 0.3], [119, 8, 0.11], [126, 145, 0.3]]) {
    assert.equal(boost(kind, { [level]: initial * 2 }), 2)
  }
  for (const [kind, output] of [[6, 3], [17, 11], [34, 8]]) {
    assert.equal(boost(kind, { [output]: 12 }), 10 ** (12 / 20))
  }
  assert.equal(boost(6, { 1: 36, 3: 12, 4: 0 }), 1)
  assert.equal(boost(34, { 2: 48 }), 1)
  assert.equal(boost(38, { 3: 12, 4: 18 }), 10 ** (12 / 20))
  assert.equal(boost(38, { 0: 0, 3: 24, 9: 18 }), 1)
  assert.equal(boost(38, { 1: 6, 3: -24 }), 10 ** (12 / 20))
})

test('Distortion offsets Output with active band cuts and passes bypassed bands at unity', () => {
  const p = Object.assign(Array(25).fill(0), { 8: 24, 9: 100, 10: -24, 11: 1 })
  assert.equal(outputBoost(34, p), 1)
  p[0] = 1
  p[18] = -12
  p[19] = 1
  assert.equal(outputBoost(34, p), 10 ** (12 / 20))
  p[19] = 0
  assert.equal(outputBoost(34, p), 10 ** (24 / 20))
})

test('drawbars add power, parallel distortion bands share Output, and stacked EQ stays bounded', () => {
  const defaults = Array(16).fill(0)
  defaults[2] = 8
  defaults[15] = 0.3
  assert.equal(outputBoost(106, Object.assign([...defaults], { 1: 8 }), defaults), Math.SQRT2)
  const bands = Object.assign(Array(25).fill(0), { 0: 1, 8: 12, 9: 100, 10: 8, 11: 1, 18: 6, 19: 1, 23: 12, 24: 1 })
  assert.equal(outputBoost(34, bands), 10)
  const eq = Array(59).fill(0)
  eq[56] = 100
  for (let i = 0; i < 40; i += 5) eq.splice(i, 5, 1, 6, 20000, 24, 18)
  assert.equal(outputBoost(38, eq), 10 ** (24 / 20))
})

test('loadCatalog returns instruments, effects and note effects', () => {
  const { modules } = open('devices')
  const catalog = loadCatalog(Instance, modules.readers)
  assert.ok(catalog.kinds.length >= 100, `expected >= 100 kinds, got ${catalog.kinds.length}`)
  const roles = new Set(catalog.kinds.map((k) => k.role))
  assert.deepEqual([...roles].sort(), ['effect', 'instrument', 'notefx'])
  assert.ok(catalog.drip_runs.length >= 1)
})

test('same seed always produces identical device fuzz cases', () => {
  const { modules } = open('devices')
  const catalog = loadCatalog(Instance, modules.readers)
  const eq = catalog.kinds.find((k) => k.kind === 1)
  assert.deepEqual(
    makeDeviceCase(new Random(42), catalog, eq, 48000),
    makeDeviceCase(new Random(42), catalog, eq, 48000),
  )
})

test('devices fuzzer catches an effect broken on purpose (loud blowup and NaN)', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'bloodline-devices-fault-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))

  const loudEngine = join(folder, 'engine-loud.wasm')
  buildCopy('engine', loudEngine, [
    ['fx/equaliser.blood', 'left[at + i] = y[0].to_f32()', 'left[at + i] = y[0].to_f32() * 100.0'],
  ])

  const nanEngine = join(folder, 'engine-nan.wasm')
  buildCopy('engine', nanEngine, [
    ['engine/routing.blood', 'if std.f32.is_finite(x) { x } else { 0.0 }', 'x'],
    ['engine/routing.blood', 'let x = std.simd.f32x4.select(std.simd.f32x4.abs(scaled) <= max, scaled, zero)\n        let sum', 'let x = scaled\n        let sum'],
    ['engine/routing.blood', 'let x = std.simd.f32x4.select(std.simd.f32x4.abs(scaled) <= max, scaled, zero)\n        std.simd.f32x4.store_slice(x', 'let x = scaled\n        std.simd.f32x4.store_slice(x'],
    ['fx/equaliser.blood', 'left[at + i] = y[0].to_f32()', 'left[at + i] = 0.0f32 / 0.0f32'],
  ])

  const { modules } = open('devices')
  const catalog = loadCatalog(Instance, modules.readers)
  const eq = catalog.kinds.find((k) => k.kind === 1)
  const bytes = makeDeviceCase(new Random(7), catalog, eq, 48000)

  const loudMod = new WebAssembly.Module(readFileSync(loudEngine))
  assert.throws(
    () => runDeviceCase(bytes, () => {}, { modules: { engine: loudMod }, catalog, Instance, Failure, check }),
    (err) => err instanceof Failure && /exceeds \+12 dB/.test(err.message),
  )

  const nanMod = new WebAssembly.Module(readFileSync(nanEngine))
  assert.throws(
    () => runDeviceCase(bytes, () => {}, { modules: { engine: nanMod }, catalog, Instance, Failure, check }),
    (err) => err instanceof Failure && /non-finite/.test(err.message),
  )
})

test('devices fuzzer carries note-on state from playback into drain and stops before drain', () => {
  const makeFake = (emitRelease) => {
    const calls = []
    let phase = 'init'
    let emitted = false
    class FakeInstance {
      call(name, ...args) {
        calls.push(name)
        if (name === 'bl_open') return 1
        if (name === 'bl_close') return undefined
        if (name === 'bl_plan') return 0
        if (name === 'bl_note_effects') return 0
        if (name === 'bl_play') { phase = 'play'; return true }
        if (name === 'bl_stop') { phase = 'stop'; return true }
        if (name === 'bl_note_key') return true
        if (name === 'bl_note_keys') {
          const out = args[2]
          if (phase === 'play' && !emitted && args[1] === 128) {
            emitted = true
            out[0] = 60
            out[1] = 0.8
            return 1
          }
          if (phase === 'stop' && emitRelease && emitted) {
            emitted = false
            out[0] = 60
            out[1] = 0
            return 1
          }
          return 0
        }
        if (name === 'bl_render') return undefined
        return 0
      }
    }
    return { FakeInstance, calls }
  }

  const catalog = {
    kinds: [
      { kind: 101, name: 'Synth', role: 'instrument', params: [] },
      { kind: 999, name: 'FakeNoteFx', role: 'notefx', params: [{ name: 'Amt', min: 0, max: 1, default: 0, whole: false, needs_whole: false }] },
    ],
    drip_runs: [],
  }
  const bytes = new TextEncoder().encode(
    `${JSON.stringify({ kind: 999, role: 'notefx', rate: 48000, bpm: 120 })}\n` +
    `${JSON.stringify({ op: 'play', at: 0 })}\n` +
    `${JSON.stringify({ op: 'note', key: 60, vel: 0.8, on: true })}\n` +
    `${JSON.stringify({ op: 'render', n: 128 })}\n`,
  )

  const hang = makeFake(false)
  assert.throws(
    () => runDeviceCase(bytes, () => {}, { modules: { engine: {} }, catalog, Instance: hang.FakeInstance, Failure, check }),
    (err) => err instanceof Failure && /hanging notes after release: 60/.test(err.message),
  )
  assert.ok(hang.calls.includes('bl_stop'), 'expected bl_stop before note-effect drain')

  const ok = makeFake(true)
  assert.equal(runDeviceCase(bytes, () => {}, { modules: { engine: {} }, catalog, Instance: ok.FakeInstance, Failure, check }), true)
})


// A held key followed by the fuzzer's pedal-up and release. These all outlast
// the old check of six seconds for notes and four for audio.
for (const [name, kind, settings] of [
  ['Note length', 206, { 0: 16 }],
  ['Kick maker', 127, { 3: 4, 18: 1, 19: 1, 20: 1, 22: 0 }],
  ['Sibyl', 141, { 47: 20, 48: 1, 62: 0.4, 63: 0.8, 64: 0.6 }],
  ['Synth-80', 137, { 21: 20, 48: 20 }],
]) {
  test(`long release of ${name} ends without a hang`, () => {
    const target = open('devices')
    const catalog = loadCatalog(Instance, target.modules.readers)
    const defaults = catalog.kinds.find(k => k.kind === kind).params.map(p => p.default)
    const steps = [
      { kind, rate: 48000, bpm: 120 },
      { op: 'play' },
      { op: 'set_all', p: Object.assign(defaults.slice(), settings) },
      { op: 'pedal', val: 1 },
      { op: 'note', key: 60, on: true, vel: 0.8 },
      { op: 'render', n: 4096 },
      { op: 'render', n: 4096 },
    ]
    if (kind === 206 || kind === 127) steps.push({ op: 'set_all', p: defaults })
    assert.equal(target.run(Buffer.from(steps.map(x => JSON.stringify(x)).join('\n')), () => {}), true)
  })
}
