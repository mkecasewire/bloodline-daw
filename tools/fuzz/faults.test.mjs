// Proves that tools/fuzz.mjs finds faults. Run after a change to the tool: node --test tools/fuzz/faults.test.mjs
// CI leaves it out, because it breaks when one of the lines that it damages is rewritten.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fuzz, repeat } from '../fuzz.mjs'
import { buildCopy } from './targets.mjs'

test('faults built into copies of the code are found, made smaller and repeated', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'bloodline-faults-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const readers = join(folder, 'readers.wasm')
  buildCopy('readers', readers, [
    // Reads past the end.
    ['midi/read.blood', '    if at == data.len() { fail .Truncated }\n    at += 1', '    at += 1'],
    // Tries the same label again for ever.
    ['wave/metadata.blood', '        at += 8\n        if n > b.len() - at { return false }', '        at += 8\n        if n > b.len() - at { at -= 8; continue }'],
  ])
  const engine = join(folder, 'engine.wasm')
  // Keep non-finite samples through both the scalar and four-sample mixing paths.
  buildCopy('engine', engine, [
    ['engine/engine.blood', 'if std.f32.is_finite(data[i]) { data[i] } else { 0.0 }', 'data[i]'],
    ['engine/routing.blood', 'if std.f32.is_finite(x) { x } else { 0.0 }', 'x'],
    ['engine/routing.blood', 'let x = std.simd.f32x4.select(std.simd.f32x4.abs(scaled) <= max, scaled, zero)\n        let sum', 'let x = scaled\n        let sum'],
    ['engine/routing.blood', 'let x = std.simd.f32x4.select(std.simd.f32x4.abs(scaled) <= max, scaled, zero)\n        std.simd.f32x4.store_slice(x', 'let x = scaled\n        std.simd.f32x4.store_slice(x'],
  ])
  for (const [name, files, expected, most] of [
    ['midi', { readers }, /^read_midi: trap/, 100],
    ['wave', { readers }, /^read_wave: takes more than 2 seconds/, 200],
    ['engine', { engine }, /not finite/, 300],
  ]) {
    const { failures } = await fuzz(name, { seed: 1, seconds: 10, files, stop: true })
    assert.equal(failures.length, 1, name)
    const [{ failure, file, bytes }] = failures
    assert.match(failure, expected)
    assert.ok(bytes.length <= most, `${name}: still ${bytes.length} bytes`)
    assert.equal((await repeat(file, files)).failure, failure)
    assert.equal((await repeat(file)).failure, undefined, 'the real code has the fault too')
  }
})
