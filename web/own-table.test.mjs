// Run after `node tools/build.mjs`: node --test web/own-table.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { convert } from './audio.js'
import { decodeWaveBlob } from './decode.js'
import { TABLE_RATE, createOwnTables, readTable, tableFile } from './own-table.js'
import { resampleChannels } from './wav.js'
import { instantiate, lend } from './wasm.js'
import { wavFile } from './zones.js'

const load = async (name) => instantiate(await WebAssembly.compile(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url))))
const engine = await load('engine')
const decodeAt = (file, rate) => decodeWaveBlob(engine, file, rate)
const waves = (count) => Float32Array.from({ length: 2048 * count }, (_, i) => 0.7 * Math.sin((2 * Math.PI * (1 + Math.floor(i / 2048)) * i) / 2048))
const named = (blob, name) => new File([blob], name)

test('a saved table is read again exactly, and by its note', async () => {
  const table = waves(5)
  const file = named(tableFile(table), 'Five.wav')
  assert.deepEqual(await readTable(file), { rate: 44100, wave: 2048 })
  assert.deepEqual((await decodeAt(file, 44100)).channels[0], table)
})

test('a file is a table by its length or its note, and a recording otherwise', async () => {
  const plain = (frames) => named(wavFile({ rate: 48000, channels: [new Float32Array(frames), new Float32Array(frames)] }), 'a.wav')
  assert.deepEqual(await readTable(plain(4 * 2048)), { rate: 48000, wave: 2048 })
  assert.equal((await readTable(plain(4 * 2048 + 1))).wave, 0)
  assert.equal((await readTable(plain(300 * 2048))).wave, 0)
  const bytes = new Uint8Array(await tableFile(waves(2)).arrayBuffer())
  bytes.set(new TextEncoder().encode('<!>1024'), bytes.indexOf(60))
  assert.equal((await readTable(new Blob([bytes]))).wave, 1024)
  assert.equal(await readTable(new Blob(['no sound at all'])), null)
  // Lengths that lie do not hold it up.
  assert.equal(await readTable(new Blob([bytes.slice(0, 60)])), null)
})

test('a table is never brought to another rate', async () => {
  const sample = { rate: TABLE_RATE, channels: [waves(1)] }
  assert.equal(await convert(sample, 48000), sample)
  assert.equal(resampleChannels(sample.channels, TABLE_RATE, 48000)[0], sample.channels[0])
})

test('nothing is taken without an open wavetable, and a table is saved with its note', async () => {
  const x = await load('app')
  const handle = x.open_surface(1440, 900, 0)
  const kept = new Map()
  const saved = []
  const tables = createOwnTables({
    ui: () => ({ exports: x, handle, wake() {} }), pick: async () => null, decode: async () => { throw Error('not needed') }, decodeAt,
    read: async (id) => kept.get(id), keep: async (id, sample) => kept.set(id, sample), download: (blob, name) => saved.push({ blob, name }), report: assert.fail,
  })
  const file = named(tableFile(waves(3)), 'Three.wav')
  // No wavetable is open.
  assert.equal(tables.takes([file], [700, 800]), false)
  assert.equal(tables.takes([file, file], [700, 800]), false)
  await tables.open(file)
  assert.equal(lend(x, [new Uint8Array(0)], (ptr) => x.app_table_name(handle, 999, ptr, 0)), 0)
  await tables.perform(999)
  assert.equal(kept.size, 0)
  kept.set(7, { rate: TABLE_RATE, channels: [waves(3)] })
  await tables.save(7)
  assert.equal(saved[0].name, 'Table.wav')
  assert.deepEqual(await readTable(saved[0].blob), { rate: 44100, wave: 2048 })
})

test('the recording of a sound for Vital is kept at its own rate, not that of a table', async () => {
  const x = await load('app')
  const kept = []
  const exports = { ...x, app_table_made: () => 4, app_table_rate: (handle, id) => (id === 7 ? 22050 : 0) }
  const tables = createOwnTables({ ui: () => ({ exports, handle: 1, wake() {} }), keep: async (id, { rate, channels }) => kept.push([id, rate, channels[0].length]), report: assert.fail })
  await tables.perform(7)
  assert.deepEqual(kept, [[7, 22050, 4]])
})

test('the chosen wave is played by the preview, and it lets go of it at the end', () => {
  const turn = Float32Array.of(0, 0.5, 0, -0.5)
  const memory = new WebAssembly.Memory({ initial: 1 })
  const exports = {
    memory, blood_alloc: () => 16, blood_free() {},
    app_table_wave: (handle, ptr, n) => { if (n >= 4) new Float32Array(memory.buffer, ptr, 4).set(turn); return 4 },
  }
  const asked = []
  const tables = createOwnTables({ ui: () => ({ exports, handle: 1, wake() {} }), preview: () => ({ play: () => asked.push('play') }), select: () => asked.push(tables.playing()), report: assert.fail })
  tables.save(0)
  const first = tables.playing()
  assert.deepEqual(asked, [first, 'play'])
  const { rate, channels } = tables.sample(first)
  assert.deepEqual(channels[0].slice(4, 8), turn)
  assert.ok(channels[0].length / rate < 1)
  // The next one is another for the preview, and the end of the first one does not take it away.
  tables.save(0)
  const second = tables.playing()
  assert.ok(second !== first && tables.onPreview(first, false) && tables.playing() === second)
  assert.ok(tables.onPreview(second, false) && tables.playing() === 0 && asked.at(-1) === 0)
  assert.equal(tables.onPreview(-1.5, false), false)
})
