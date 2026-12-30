// The effect Space in a whole song: node --test web/space.test.mjs, after node tools/build.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Engine } from './engine.js'
import { instantiate, lend, pull } from './wasm.js'
import { renderMix } from './wav.js'

const RATE = 48000
const load = async (name) => new WebAssembly.Module(await readFile(new URL('../dist/' + name, import.meta.url)))
const engineModule = await load('engine.wasm')
const appModule = await load('app.wasm')

/** A tone of half a second with a space on its track, saved and opened again. */
function song(params, lanes = []) {
  const x = instantiate(appModule)
  const h = x.open_surface(1440, 900, 0)
  const encode = (text) => new TextEncoder().encode(text)
  const save = () => JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (p, n) => x.app_save(h, p, n))))
  const tone = Float32Array.from({ length: RATE / 2 }, (_, i) => 0.4 * Math.sin(i * 0.06))
  const sample = lend(x, [encode('Tone')], (p, n) => x.app_import_begin(h, p, n, RATE, 1, tone.length))
  assert(sample && lend(x, [tone, tone], (...args) => x.app_import_feed(h, sample, ...args)))
  assert(x.app_import_end(h, sample, -1, -1))
  const made = save()
  const track = made.project.tracks.find(({ id }) => id === made.project.clips[0].track)
  track.effects = [{ id: made.project.next_id++, kind: 24, on: true, params }]
  track.lanes = lanes.map(([param, points]) => ({ target: track.effects[0].id, param, points: points.map(([beat, value]) => ({ beat, value })) }))
  assert(lend(x, [encode(JSON.stringify(made))], (p, n) => x.app_load(h, p, n)))
  const again = save().project.tracks.find(({ id }) => id === track.id)
  assert.deepEqual(again.effects[0].params, params)
  assert.deepEqual(again.lanes.map(({ param, points }) => [param, points.map(({ beat, value }) => [beat, value])]), lanes)
  return { sample, tone, plan: pull(x, Float64Array, (p, n) => x.app_plan(h, 0, p, n)) }
}

async function exported({ sample, tone, plan }) {
  const engine = new Engine(engineModule, RATE)
  assert(engine.begin(sample, 1, tone.length) && engine.write(sample, 0, [tone]))
  const { blocks, frames } = await renderMix(engine, plan, RATE)
  const left = new Float32Array(frames)
  let at = 0
  for (const [l, r] of blocks) {
    assert(l.every(Number.isFinite) && r.every(Number.isFinite))
    left.set(l, at)
    at += l.length
  }
  return { left, seconds: frames / RATE }
}
const loudness = (xs) => Math.sqrt(xs.reduce((sum, x) => sum + x * x, 0) / xs.length)

const settings = [2, 150, 20, 0, 0, 0, 0, 350, 40, 60, 20, 120, 30, 85, 30, 0, 0, 0]
const set = (changes) => settings.map((value, i) => changes[i] ?? value)

test('a space is saved, opened and exported with its whole tail', async () => {
  const long = await exported(song(settings))
  const short = await exported(song(set({ 0: 0.5 })))
  assert.ok(short.seconds > 0.7 && short.seconds < 2, `${short.seconds} s`)
  assert.ok(long.seconds > 2.5 && long.seconds < 6, `${long.seconds} s`)
  // A tail that never ends is faded out after 30 seconds.
  const frozen = await exported(song(settings, [[5, [[0, 0], [0.8, 0], [0.8, 1]]]]))
  assert.ok(frozen.seconds > 30 && frozen.seconds < 31, `${frozen.seconds} s`)
  const [early, late] = [2, 25].map((s) => loudness(frozen.left.subarray(s * RATE, (s + 3) * RATE)))
  // One tone lives in a few resonances that beat, so its level sways. With all pitches it holds, see fx/space_tests.blood.
  assert.ok(early > 0.01 && Math.abs(20 * Math.log10(late / early)) < 4)
})

test('a lane of a space is heard in the export', async () => {
  const { left } = await exported(song(settings, [[9, [[0, 0], [0.5, 0], [0.5, 100]]]]))
  // Dry until half a beat, a quarter of a second. Then only the space, without the tone.
  const dry = left.subarray(4800, 11000)
  const wave = Float32Array.from(dry, (_, i) => Math.sin((i + 4800) * 0.06))
  const scale = loudness(dry) / loudness(wave)
  assert.ok(dry.every((x, i) => Math.abs(x - scale * wave[i]) < 0.002))
  assert.ok(left.subarray(15000, 24000).some((x, i) => Math.abs(x - scale * Math.sin((i + 15000) * 0.06)) > 0.05))
})
