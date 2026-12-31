import assert from 'node:assert/strict'
import test from 'node:test'
import { createKeptExports, LIMIT, shrink, tempoOf } from './kept-exports.js'

function memory() {
  let rows = []
  return async (add, gone = []) => {
    rows = rows.filter((x) => !gone.includes(x.id))
    if (add) rows.push(add)
    return [...rows]
  }
}

test('the oldest export goes when a fourth comes, and other songs keep theirs', async () => {
  const kept = createKeptExports({ store: memory(), estimate: () => ({}), now: () => 5 })
  await kept.keep(2, 'Other', { size: 10 })
  for (const name of ['One', 'Two', 'Three', 'Four']) await kept.keep(1, name, { size: 10 })
  assert.deepEqual((await kept.list(1)).map((x) => x.name), ['Four', 'Three', 'Two'])
  assert.deepEqual((await kept.list(2)).map((x) => x.name), ['Other'])
  await kept.forget(1)
  assert.deepEqual([(await kept.list(1)).length, (await kept.list(2)).length], [0, 1])
})

test('all songs share one limit, and nothing is kept when the browser is nearly full', async () => {
  const kept = createKeptExports({ store: memory(), estimate: () => ({ usage: 0, quota: 1e12 }) })
  for (const song of [1, 2, 3]) await kept.keep(song, 'Song', { size: LIMIT * 0.4 })
  assert.deepEqual([(await kept.list(1)).length, (await kept.list(2)).length, (await kept.list(3)).length], [0, 1, 1])
  assert.equal(await kept.keep(4, 'Long', { size: LIMIT + 1 }), false)
  assert.equal(await createKeptExports({ store: memory(), estimate: () => ({ usage: 99, quota: 100 }) }).keep(4, 'Song', { size: 1 }), false)
})

test('a large file becomes Opus, or MP3 without an encoder for Opus, and a small one stays', async () => {
  const blob = new Blob(['x'])
  assert.equal(await shrink({ blob, format: 'mp3' }, {}), blob)
  const decode = async () => ({ rate: 48000, channels: [new Float32Array(4)] })
  assert.equal(await shrink({ blob, format: 'wav' }, { decode, encode: async (mix, rate, { format }) => format + mix.frames }), 'opus4')
  const encode = async (mix, rate, { format }) => { if (format === 'opus') throw Error('no'); return format }
  assert.equal(await shrink({ blob, format: 'flac' }, { decode, encode }), 'mp3')
})

test('an export is kept with its tempo, and each change of it counts', async () => {
  const kept = createKeptExports({ store: memory(), estimate: () => ({}) })
  // An empty song, and the same with a slide to another tempo at beat 8.
  const plain = Float64Array.from({ length: 20 }, (_, i) => ({ 0: 2, 1: 120, 2: 4, 14: 1 })[i] ?? 0)
  const slide = (bpm) => Float64Array.from([...plain.with(14, 6), 1, 0, 8, bpm, 1])
  await kept.keep(1, 'Song', { size: 10 }, tempoOf(slide(90)))
  const [{ tempo }] = await kept.list(1)
  assert.equal(tempo, tempoOf(slide(90)))
  assert.equal(new Set([plain, plain.with(1, 121), slide(90), slide(91)].map(tempoOf)).size, 4)
})
