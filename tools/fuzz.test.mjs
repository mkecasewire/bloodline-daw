// Run after `node tools/build.mjs`. The faults are built into copies of the code, which needs Blood.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fuzz, repeat } from './fuzz.mjs'
import { damageBytes, damageJson, Random, randomFlac, randomMidi, randomWave } from './fuzz/damage.mjs'
import { buildCopy, open, TARGETS, uncovered } from './fuzz/targets.mjs'

const CASES = { project: 150, plan: 25, app: 15, engine: 15, flac: 1000, midi: 2000, wave: 2000 }

test('the readers and exports survive a short attack', async () => {
  for (const name of TARGETS) {
    const { cases, accepted, failures } = await fuzz(name, { seed: 1, cases: CASES[name] })
    assert.deepEqual(failures.map((f) => `${f.failure}, see ${f.file}`), [], name)
    assert.equal(cases, CASES[name], name)
    assert.ok(accepted > 0, `${name}: no case was accepted, so little was tried`)
  }
})

test('every export is attacked', () => {
  assert.deepEqual(uncovered(open('app').modules), [])
})

test('a seed always makes the same cases', () => {
  const bytes = Uint8Array.from({ length: 300 }, (_, i) => i)
  for (const make of [randomFlac, randomMidi, randomWave, (r) => damageBytes(r, bytes), (r) => damageJson(r, '{"a":[1,2,{"b":"c"}]}')]) {
    for (let seed = 0; seed < 50; seed++) assert.deepEqual(make(new Random(seed)), make(new Random(seed)))
  }
})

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
  buildCopy('engine', engine, [['engine/engine.blood', 'if std.f32.is_finite(data[i]) { data[i] } else { 0.0 }', 'data[i]']])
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
