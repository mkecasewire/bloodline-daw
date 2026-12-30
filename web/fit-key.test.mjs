// Run after `node tools/build.mjs`: node --test web/fit-key.test.mjs
// What the search for a key hears in the built-in loops, and what the list of sounds makes of it.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { renderBuiltin } from './builtin.js'
import { chunks, instantiate, lend, pull } from './wasm.js'

const load = async (name) => instantiate(new WebAssembly.Module(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url))))
const [engine, listen, app] = await Promise.all(['engine', 'listen', 'app'].map(load))

/** As listen-worker.js does it. */
function findKey({ rate, channels }) {
  const handle = listen.listen_open(0, rate, channels.length, channels[0].length)
  for (const { parts } of chunks(channels)) lend(listen, [parts[0], parts[1] ?? new Float32Array(0)], (...slices) => listen.listen_feed(handle, ...slices))
  const words = pull(listen, Float64Array, (...out) => listen.listen_finish(handle, ...out))
  listen.listen_close(handle)
  return { tonic: words[1], minor: words[2], clear: words[3], next: words[6] }
}

/** Semitones to A minor from what is found in a loop, by the app itself, or null where it finds no key. */
function shiftOf(id, semitones = 0) {
  const handle = app.open_surface(1440, 900, 0)
  const text = (value) => new TextEncoder().encode(JSON.stringify(value))
  const song = JSON.parse(new TextDecoder().decode(pull(app, Uint8Array, (...out) => app.app_save(handle, ...out))))
  // Nothing moves by 0 in this key if the loop is not in A minor or C major, so a shift of 0 without a key is told by a second song.
  const shifts = [9, 10].map((tonic) => {
    song.project.key = { tonic, scale: 1 }
    assert.ok(lend(app, [text(song)], (...json) => app.app_load(handle, ...json)))
    if (tonic === 9) {
      const news = { roots: [{ id: 1, name: 'A', state: 0 }], folders: [{ at: 0, root: 1, name: 'A' }], files: [{ folder: 0, first: 0, names: ['x.wav'] }] }
      assert.ok(lend(app, [text(news)], (...json) => app.app_samples(handle, ...json)))
      const { tonic: found, minor, clear, next } = findKey(renderBuiltin(engine, { id, bpm: 120, semitones, stereo: !id.endsWith('bass') }, 48000))
      assert.ok(app.app_samples_key(handle, 0, found, minor, clear, next))
    }
    return app.app_samples_shift(handle, 0)
  })
  return shifts[0] || shifts[1] ? shifts[0] : null
}

test('the built-in loops are brought to A minor from their own keys', () => {
  // In D, G, F, E and C minor, and F major.
  const right = { 'attic-chords': -5, 'attic-texture': -5, 'harbour-bass': 2, 'harbour-chords': 2, 'undertow-bass': 4, 'undertow-chords': 4, 'undertow-texture': 4,
    'slipstream-bass': 5, 'boulevard-bass': -3, 'boulevard-chords': -3, 'boulevard-texture': -3, 'courtyard-bass': -5, 'courtyard-chords': -5, 'courtyard-texture': -5 }
  for (const [id, shift] of Object.entries(right)) assert.equal(shiftOf(id), shift, id)
  assert.equal(shiftOf('undertow-bass', 3), 1)
})

test('no key is found in the built-in drum loops', () => {
  for (const set of ['attic', 'harbour', 'undertow', 'slipstream', 'boulevard', 'courtyard']) assert.equal(shiftOf(`${set}-drums`), null, set)
})

test('minor is told from major', () => {
  const chord = (notes) => {
    const channel = Float32Array.from({ length: 4 * 48000 }, (_, i) =>
      notes.reduce((sum, note) => sum + [1, 2, 3].reduce((a, k) => a + Math.sin((2 * Math.PI * k * 440 * 2 ** ((note - 69) / 12) * i) / 48000) / k, 0), 0) * 0.08)
    const { tonic, minor } = findKey({ rate: 48000, channels: [channel] })
    return [tonic, minor]
  }
  assert.deepEqual([chord([57, 60, 64, 69]), chord([57, 61, 64, 69])], [[9, 1], [9, 0]])
})
