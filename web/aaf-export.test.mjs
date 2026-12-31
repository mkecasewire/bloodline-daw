import assert from 'node:assert/strict'
import { test } from 'node:test'
import { saveAaf, wav24 } from './aaf-export.js'

const bytes = async (blob) => new DataView(await blob.arrayBuffer())

test('a WAV file of 24 bits fills whole pages, and sound above full level is made lower', async () => {
  const { blob, frames, louder } = wav24({ rate: 48000, channels: [Float32Array.of(0.5, -2), Float32Array.of(1, 0)] })
  const data = await bytes(blob)
  assert.equal(louder, 2)
  assert.equal(blob.size, 8192)
  assert.equal(data.getUint32(40, true), frames * 6)
  assert.ok(44 + frames * 6 >= 4096)
  const at = (n) => (data.getUint8(44 + n * 3) | (data.getUint8(45 + n * 3) << 8) | (data.getInt8(46 + n * 3) << 16)) / 0x7fffff
  assert.deepEqual([0, 1, 2, 3, 4].map((n) => Math.round(at(n) * 1000) / 1000), [0.25, 0.5, -1, 0, 0])
})

test('recordings and what was rendered lie in the file in the order of the plan', async () => {
  const told = []
  const plan = {
    name: 'Größe',
    files: [{ file: 1, sample: 7, name: 'Voice' }, { file: 3, sample: 8, name: 'Lost' }],
    renders: [{ name: 'Dialog', first: 0, end: 1, pieces: [{ file: 0, first: 10, frames: 2000 }, { file: 2, first: 3000, frames: 0 }] }],
  }
  const app = { plan: () => plan, input: () => new Float64Array(3), made: (facts) => told.push(facts), file: (tail) => Uint8Array.of(tail ? 2 : 1) }
  const load = async (id) => (id === 7 ? { channels: [new Float32Array(5000).fill(0.5)] } : null)
  const make = async (job) => ({ channels: [0, 1].map(() => Float32Array.from({ length: 6000 }, (_, i) => i / 6000)) })
  const { file, name, missing } = await saveAaf({ app, rate: 48000, load, make, now: new Date(2026, 11, 31, 8, 5, 9) })
  assert.equal(name, 'Größe.aaf')
  assert.deepEqual(missing, ['Lost'])
  assert.deepEqual(told[0].slice(0, 6), [2026, 12, 31, 8, 5, 9])
  assert.deepEqual(told[0].slice(8), [2000, 2, 1, 5000, 1, 1, 3000, 2, 1, 0, 1, 1])
  const data = await bytes(file)
  const pages = [2000 * 6, 5000 * 3, 3000 * 6].map((size) => Math.ceil((44 + size) / 4096) * 4096)
  assert.equal(file.size, 2 + pages[0] + pages[1] + pages[2])
  assert.equal(data.getUint8(0), 1)
  assert.equal(data.getUint8(file.size - 1), 2)
  assert.equal(data.getUint32(1 + pages[0] + 40, true), 15000)
})
