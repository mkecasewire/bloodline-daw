// Proves that tools/fuzz/devices.mjs catches a device broken on purpose.
// Run: PATH="/home/antigravity/.local/blood-0.0.28:$PATH" node --test tools/fuzz/devices.test.mjs
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Random } from './damage.mjs'
import { loadCatalog, makeDeviceCase, runDeviceCase } from './devices.mjs'
import { buildCopy, check, Failure, Instance, open } from './targets.mjs'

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
