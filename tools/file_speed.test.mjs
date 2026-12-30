import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { cases, measure, music } from './file_speed.mjs'
import { instantiate } from '../web/wasm.js'

const engine = new WebAssembly.Module(readFileSync(new URL('../dist/engine.wasm', import.meta.url)))

test('every way to read, convert, pack and unpack is measured, and a build agrees with itself', () => {
  const rows = measure([engine, engine], 0.25, 1)
  for (const word of ['read', 'rate', 'pack', 'unpack']) assert(rows.some((row) => row.name.startsWith(word)), word)
  for (const { name, speeds, same } of rows) {
    assert(same, name)
    assert(speeds.length === 2 && speeds.every((v) => v > 0 && Number.isFinite(v)), name)
  }
})

test('packed sound comes back the same, whether the length of a block is known or not', () => {
  const x = instantiate(engine)
  const [left, right] = music(48000, 0.25)
  const whole = Int32Array.from({ length: left.length * 2 }, (_, i) => (i % 2 ? right : left)[i >> 1])
  const floats = Float32Array.from(whole, (v) => v / 8388608)
  const sum = (data) => createHash('sha256').update(new Uint8Array(data.buffer)).digest('hex')
  const got = new Map(cases(x, 0.25).filter(([name]) => name.startsWith('unpack')).map(([name, , work]) => [name, work(x).sum]))
  assert.equal(got.get('unpack flac24 48 kHz'), sum(whole))
  assert.equal(got.get('unpack stored flac24 48 kHz'), sum(floats))
})
