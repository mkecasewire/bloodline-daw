import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { packProject, unpackProject } from './bundle.js'
import { Engine } from './engine.js'
import { copySize, onlyParts, whatGoes } from './give-away.js'
import { chunks, instantiate, lend, planSeconds, pull } from './wasm.js'
import { renderMix } from './wav.js'

test('a recording keeps the parts that are heard where they were, and nothing else', () => {
  const left = Float32Array.from([1, 2, 3, 4, 5, 6, 7, 8]), right = left.map((x) => -x)
  const { rate, channels } = onlyParts({ rate: 8000, channels: [left, right] }, [1, 3, 5, 6])
  assert.equal(rate, 8000)
  assert.deepEqual(channels.map((x) => [...x]), [[0, 2, 3, 0, 0, 6], [0, -2, -3, 0, 0, -6]])
  assert.equal(left[7], 8)
})

test('the list names only what there is, and the size counts the audio', () => {
  assert.deepEqual(whatGoes([0, 0, 0, 0, 0, 0]).length, 1)
  const lines = whatGoes([1, 3, 130, 1, 2, 0])
  assert.equal(lines.length, 6)
  assert.match(whatGoes([0, 0, 0.3, 0, 0])[0], /^300 ms of sound/)
  assert.match(lines[0], /^1 original recording of/)
  assert.match(lines[2], /^2 min of sound/)
  const json = new TextEncoder().encode(JSON.stringify({ samples: [{ channels: 2, frames: 1000 }] }))
  assert.equal(copySize(json), json.length + 8000)
})

test('a copy without what cannot be heard sounds the same to the bit', async () => {
  const [app, engine] = await Promise.all(['app', 'engine'].map(async (name) => WebAssembly.compile(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url)))))
  const x = instantiate(app)
  const text = new TextEncoder()
  const rate = 48000
  const open = (saved) => {
    const h = x.open_surface(1440, 900, 0)
    if (saved) assert.ok(lend(x, [text.encode(JSON.stringify(saved))], (p, n) => x.app_load(h, p, n)))
    return h
  }
  const saveOf = (h) => JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (p, n) => x.app_save(h, p, n))))
  let seed = 1
  const noise = () => Float32Array.from({ length: 6 * rate }, () => (seed = seed * 48271 % 2147483647) / 2147483647 - 0.5)
  const own = open()
  const samples = new Map()
  for (const name of ['Secret voice.wav', 'Second.wav']) {
    const channels = [noise(), noise()]
    // A 300 ms word cut from the first recording. Both ends fall inside waveform bins.
    if (!samples.size) for (const side of channels) side.fill(1, 105600, 120000)
    const id = lend(x, [text.encode(name)], (p, n) => x.app_import_begin(own, p, n, rate, 2, channels[0].length))
    for (const { parts } of chunks(channels)) assert.ok(lend(x, parts, (...args) => x.app_import_feed(own, id, ...args)))
    assert.ok(x.app_import_end(own, id, -1, -1))
    samples.set(id, { rate, channels })
  }
  const song = saveOf(own)
  const [first, second] = song.project.clips
  const clip = (of, edits) => ({ ...of, track: first.track, id: song.project.next_id++, tempo: 0, ...edits })
  // Two parts of the first recording, one at the speed of a tape, and one of the second.
  song.project.clips = [
    clip(first, { start: 0, offset: 1.20001, dur: 1, fade_in: 0.1 }),
    clip(second, { start: 2, offset: 2.5, dur: 1 }),
    clip(first, { start: 4, offset: 2.5, dur: 0.5, stretch_mode: 3, pitch: 3 }),
  ]
  const whole = open(song), given = open(song)
  const left = pull(x, Float64Array, (p, n) => x.app_leave_unheard(given, p, n), 6)
  assert.equal(left[5], 0)
  assert.ok(left[2] > 4)
  const less = saveOf(given)
  assert.doesNotMatch(JSON.stringify(less), /Secret|Second/)
  const cut = new Map(less.samples.map(({ id, frames }) => {
    const sample = onlyParts(samples.get(id), pull(x, Float64Array, (p, n) => x.app_given_parts(given, id, p, n)))
    assert.equal(sample.channels[0].length, frames)
    return [id, sample]
  }))
  const file = await unpackProject(await packProject(text.encode(JSON.stringify(less)), cut))
  const saved = JSON.parse(new TextDecoder().decode(file.json))
  const voice = saved.samples.find(({ id }) => id === first.sample)
  assert.ok(Buffer.from(voice.peaks, 'base64').every((n) => n !== 127))
  for (const channel of file.samples.get(first.sample).channels) {
    assert.equal(channel[1000], 0)
    assert.ok(channel.subarray(105600, 120000).every((v) => v === 0))
    assert.notEqual(channel[105599], 0)
    assert.notEqual(channel[120000], 0)
  }

  async function sound(saved, audio) {
    const h = open(saved)
    const plan = pull(x, Float64Array, (p, n) => x.app_plan(h, 0, p, n))
    const e = new Engine(engine, rate)
    for (const [id, { channels }] of audio) {
      assert.ok(e.begin(id, 2, channels[0].length))
      for (const { at, parts } of chunks(channels)) assert.ok(e.write(id, at, parts))
    }
    assert.ok(planSeconds(plan) > 2)
    const out = []
    for (const [l, r] of (await renderMix(e, plan, rate)).blocks) out.push(Buffer.from(l.slice().buffer), Buffer.from(r.slice().buffer))
    e.x.bl_close(e.handle)
    return Buffer.concat(out)
  }
  const [a, b] = [await sound(saveOf(whole), samples), await sound(saved, file.samples)]
  assert.ok(a.some((x) => x))
  assert.ok(a.equals(b))
})

test('a packed copy silences the word between two automated pad positions', async () => {
  const x = instantiate(await WebAssembly.compile(await readFile(new URL('../dist/app.wasm', import.meta.url))))
  const h = x.open_surface(1440, 900, 0)
  const text = new TextEncoder()
  const save = () => pull(x, Uint8Array, (p, n) => x.app_save(h, p, n))
  const rate = 8000
  const channel = new Float32Array(rate).fill(0.25, 0, 800).fill(1, 2400, 4800).fill(0.5, 6400, 7200)
  const id = lend(x, [text.encode('Hits')], (p, n) => x.app_import_begin(h, p, n, rate, 1, rate))
  assert.ok(lend(x, [channel], (p, n) => x.app_import_feed(h, id, p, n, 0, 0)))
  assert.ok(x.app_import_end(h, id, -1, -1))
  const song = JSON.parse(new TextDecoder().decode(save()))
  assert.ok(Buffer.from(song.samples[0].peaks, 'base64').includes(127))
  const track = song.project.tracks.find(t => t.id === song.project.clips[0].track)
  song.project.clips = []
  // The drum machine has sixteen pads with eight slots each. The stored Start points into the word.
  const params = Array.from({ length: 16 }, () => [0, 0, 0, 1, 0.3, 0, 0.7, 18000, 0.8, 0, 0, 1, 0]).flat()
  params.splice(0, 4, 6, 0, 0.4, 0.1)
  const target = song.project.next_id++
  track.instrument = { id: target, kind: 103, on: true, params, samples: [id, ...Array(127).fill(0)] }
  track.lanes = [{ target, param: 2, points: [{ beat: 1, value: 0 }, { beat: 1, value: 0.8 }] }]
  assert.ok(lend(x, [text.encode(JSON.stringify(song))], (p, n) => x.app_load(h, p, n)))
  pull(x, Float64Array, (p, n) => x.app_leave_unheard(h, p, n), 6)
  const parts = pull(x, Float64Array, (p, n) => x.app_given_parts(h, id, p, n))
  const cut = onlyParts({ rate, channels: [channel] }, parts)
  const file = await unpackProject(await packProject(save(), new Map([[id, cut]])))
  const peaks = Buffer.from(JSON.parse(new TextDecoder().decode(file.json)).samples[0].peaks, 'base64')
  assert.ok(!peaks.includes(127))
  assert.deepEqual(file.samples.get(id).channels[0], channel.slice().fill(0, 2400, 4800))
})
