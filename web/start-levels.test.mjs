// "First balance…" from end to end: the real app makes the plans, the real engine plays them, and what is heard afterwards is
// measured again.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { checkMix } from './advice-worker.js'
import { instantiate, lend, pull } from './wasm.js'

const RATE = 16000
const file = (name) => readFileSync(new URL(`../dist/${name}.wasm`, import.meta.url))
const wasm = file('engine')
const analyser = new WebAssembly.Module(file('advice'))
const appModule = new WebAssembly.Module(file('app'))
const text = (value) => new TextEncoder().encode(value)

function open(sounds) {
  const x = instantiate(appModule)
  const h = x.open_surface(1440, 900, 0)
  const samples = new Map()
  for (const [name, wave] of Object.entries(sounds)) {
    const data = Float32Array.from({ length: 8 * RATE }, (_, i) => wave(i / RATE))
    const id = lend(x, [text(name)], (p, n) => x.app_import_begin(h, p, n, RATE, 1, data.length))
    assert.ok(id && lend(x, [data, data], (...slices) => x.app_import_feed(h, id, ...slices)) !== false)
    assert.ok(x.app_import_end(h, id, -1, -1))
    samples.set(id, { channels: [data], rate: RATE })
  }
  const save = () => JSON.parse(new TextDecoder().decode(pull(x, Uint8Array, (p, n) => x.app_save(h, p, n))))
  return {
    save,
    change(edit) {
      const song = save()
      edit(song.project)
      assert.ok(lend(x, [text(JSON.stringify(song))], (p, n) => x.app_load(h, p, n)))
    },
    run: (name) => assert.ok(lend(x, [text(name)], (p, n) => x.app_run(h, p, n))),
    answer: (bytes) => lend(x, [bytes], (p, n) => x.app_start_levels(h, 1, p, n)),
    listen: () => checkMix({
      plan: pull(x, Float64Array, (p, n) => x.app_plan(h, 0, p, n)), rate: RATE, wasm, analyser, calls: 'advice_balance',
      sample: (id) => samples.get(id), progress() {},
    }),
  }
}

const parse = (bytes) => JSON.parse(new TextDecoder().decode(bytes))
const sine = (hz, t) => Math.sin(2 * Math.PI * hz * t)
const near = (a, b, most, what) => assert.ok(Math.abs(a - b) <= most, `${what}: ${a} instead of ${b}`)

test('each track is heard at the loudness of its part, and the comparison is equally loud', async () => {
  const app = open({
    'Kick': (t) => 0.15 * Math.exp(-(t % 0.5) / 0.06) * sine(55, t % 0.5),
    'Audio 2': (t) => 0.06 * sine(55, t) + 0.02 * sine(110, t),
    'Lead vocal': (t) => 0.07 * Math.exp(-(t % 1) / 0.8) * (sine(440, t) + 0.5 * sine(880, t) + 0.08 * sine(50, t)),
    'Guitar': (t) => 0.02 * sine(330, t),
  })
  // Files that come in one after another lie one after another; here they play together.
  app.change((p) => p.clips.forEach((c) => { c.start = 0 }))
  const names = app.save().project.tracks.map((t) => t.name)
  assert.deepEqual(names, ['Kick', 'Audio 2', 'Lead vocal', 'Guitar'])
  const bytes = await app.listen()
  const first = parse(bytes)
  assert.deepEqual(first.map((x) => x.id), [0, ...app.save().project.tracks.map((t) => t.id)])
  app.run('First balance…')
  assert.ok(app.answer(bytes))
  // The song is quiet, so the proposal is louder and Main goes down while it is compared.
  const after = parse(await app.listen())
  const goals = [-28, -27, -24, -30]
  goals.forEach((goal, i) => near(after[i + 1].lufs, goal, 0.5, names[i]))
  assert.ok(after[3].under < 0.6 * first[3].under)
  near(after[0].lufs, first[0].lufs, 1, 'the mix while it is compared')
  // What is tried is not in the saved song.
  assert.ok(app.save().project.tracks.every((t) => t.gain === 1))
})

test('a volume lane counts in what is heard and stays', async () => {
  const app = open({ 'Vocals': (t) => 0.1 * sine(440, t), 'Keys': (t) => 0.1 * sine(330, t) })
  app.change((p) => {
    p.clips.forEach((c) => { c.start = 0 })
    p.tracks[0].lanes = [{ target: 0, param: 0, points: [{ beat: 0, value: 0.5 }] }]
  })
  const bytes = await app.listen()
  const first = parse(bytes)
  app.run('First balance…')
  assert.ok(app.answer(bytes))
  const after = parse(await app.listen())
  near(after[1].lufs, first[1].lufs, 0.1, 'the voice')
  // Keys belong 6 dB under a voice.
  near(after[2].lufs, first[1].lufs - 6, 0.5, 'the keys')
})
