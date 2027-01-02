// One short recording, once on each of three tracks. Inspect the exported PCM, including the quiet third slot.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Engine } from './engine.js'
import { instantiate, lend, pull } from './wasm.js'
import { encodeWav, renderMix } from './wav.js'

test('a WAV with a solo keeps the guide and leaves the third track silent', async () => {
  const load = async name => WebAssembly.compile(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url)))
  const x = instantiate(await load('app'))
  const handle = x.open_surface(1440, 900, 0)
  const bytes = text => new TextEncoder().encode(text)
  const rate = 48000, tone = new Float32Array(4800).fill(0.25)
  const sample = lend(x, [bytes('Tone')], (...name) => x.app_import_begin(handle, ...name, rate, 1, tone.length))
  assert.ok(sample && lend(x, [tone, tone], (...data) => x.app_import_feed(handle, sample, ...data)))
  assert.ok(x.app_import_end(handle, sample, -1, -1))
  const song = JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (...out) => x.app_save(handle, ...out))))
  const p = song.project
  p.bpm = [{ beat: 0, bpm: 120, ramp: false }]
  p.tracks = ['Voice', 'Guide', 'Other'].map((name, i) => ({
    ...p.tracks[0], id: i + 1, name, solo: i === 0, solo_safe: i === 1,
  }))
  p.clips = p.tracks.map(({ id }, i) => ({ ...p.clips[0], id: i + 4, track: id, start: i }))
  p.next_id = 7
  assert.ok(lend(x, [bytes(JSON.stringify(song))], (...data) => x.app_load(handle, ...data)))

  const plan = pull(x, Float64Array, (...out) => x.app_plan(handle, 0, ...out))
  const player = new Engine(await load('engine'), rate)
  assert.ok(player.begin(sample, 1, tone.length))
  player.write(sample, 0, [tone])
  const file = Buffer.concat(await encodeWav(await renderMix(player, plan, rate), rate, { dither: false }))
  const left = beat => file.readIntLE(44 + 6 * (beat * rate / 2 + 2400), 3)
  assert.ok(left(0) > 0)
  assert.equal(left(1), left(0))
  assert.equal(left(2), 0)
})
