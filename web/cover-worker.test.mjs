// Run after `node tools/build.mjs edits` and `listen`: node --test web/cover-worker.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { coverClip } from './cover-worker.js'
import { instantiate } from './wasm.js'

const load = async (name) => instantiate(new WebAssembly.Module(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url))))
const [edits, listen] = await Promise.all([load('edits'), load('listen')])
const RATE = 24000
// Ten seconds of a song: a guitar on the sides, and from 4 to 4.6 s a word in the middle with a moving pitch.
const guitar = (t, side) => 0.1 * Math.sin(2 * Math.PI * 330 * t) * side
const word = (t) => t < 4 || t >= 4.6 ? 0 : Math.sin(Math.PI * (t - 4) / 0.6) * [1, 2, 3, 4, 5].reduce((sum, k) => sum + 0.06 * Math.sin(2 * Math.PI * k * (200 * t + 6 * Math.sin(5 * t))), 0)
const song = () => [1, -1].map((side) => Float32Array.from({ length: 10 * RATE }, (_, i) => guitar(i / RATE, side) + word(i / RATE)))
const run = (places, more) => coverClip(edits, listen, { settings: { places }, rate: RATE, channels: song(), offset: 2, dur: 6, ...more })
const middle = ([l, r], from, to) => {
  let sum = 0
  for (let i = Math.round(from * RATE); i < to * RATE; i++) sum += ((l[i] + r[i]) / 2) ** 2
  return Math.sqrt(sum / ((to - from) * RATE))
}

test('every way changes only what lies between the borders that it reports', () => {
  const before = song().map((data) => data.slice(2 * RATE, 8 * RATE))
  for (const way of [0, 1, 2, 3, 4]) {
    const { channels, offset, dur, notes } = run([{ from: 1.99, to: 2.61, way, fresh: true }])
    assert.deepEqual([offset, dur, notes.length], [0, 6, 2])
    assert.ok(Math.abs(notes[0] - 1.99) <= 0.0301 && Math.abs(notes[1] - 2.61) <= 0.0301)
    const [from, to] = notes.map((t) => Math.round(t * RATE))
    channels.forEach((data, c) => {
      assert.equal(data.length, 6 * RATE)
      assert.deepEqual(data.slice(0, from), before[c].slice(0, from))
      assert.deepEqual(data.slice(to), before[c].slice(to))
      assert.notDeepEqual(data.slice(from, to), before[c].slice(from, to))
    })
  }
})

test('the music alone keeps the sides and turns the voice down', () => {
  const { channels } = run([{ from: 1.95, to: 2.65, way: 4 }])
  const before = song().map((data) => data.slice(2 * RATE, 8 * RATE))
  console.log(middle(channels, 2.1, 2.5), middle(before, 2.1, 2.5))
  assert.ok(middle(channels, 2.1, 2.5) < 0.4 * middle(before, 2.1, 2.5))
  const side = ([l, r]) => middle([l, r.map((v) => -v)], 2.1, 2.5)
  assert.ok(side(channels) > 0.7 * side(before))
})

test('borders that were found once stay, and without places the sound is the original', () => {
  const place = run([{ from: 1.99, to: 2.61, way: 0, fresh: true }]).notes
  assert.deepEqual(run([{ from: place[0], to: place[1], way: 1 }]).notes, place)
  assert.deepEqual(run([]).channels, song().map((data) => data.slice(2 * RATE, 8 * RATE)))
  // At the very beginning of a recording, and in mono.
  const mono = run([{ from: 0, to: 0.2, way: 3, fresh: true }], { channels: [song()[0]], offset: 0 })
  assert.equal(mono.channels.length, 1)
  assert.throws(() => run([{ from: 1, to: 2, way: 4 }], { channels: [song()[0]] }), /stereo/)
})
