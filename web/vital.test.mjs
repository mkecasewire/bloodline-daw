import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { connectFolders } from './folders.js'
import { readVital } from './vital.js'
import { instantiate, lend, pull } from './wasm.js'

const FRAMES = 2048
const wave = (harmonics) => Buffer.from(Float32Array.from({ length: FRAMES }, (_, i) => harmonics.reduce((sum, size, h) => sum + size * Math.sin((2 * Math.PI * (h + 1) * i) / FRAMES), 0)).buffer).toString('base64')
const sine = wave([1])
const saw = wave(Array.from({ length: 16 }, (_, h) => 1 / (h + 1)))

/** An invented sound with a table of `count` waves, from a sine to a saw. */
const sound = (count = 2) => JSON.stringify({
  preset_name: 'Two waves',
  settings: {
    osc_1_on: 1, osc_1_level: 0.7, osc_1_wave_frame: 64, reverb_on: 1,
    wavetables: [{ name: 'Pair', groups: [{ components: [{ type: 'Wave Source', keyframes: Array.from({ length: count }, (_, i) => ({ position: (256 * i) / (count - 1), wave_data: 2 * i < count ? sine : saw })) }] }] }],
  },
})
const module = readFile(new URL('../dist/app.wasm', import.meta.url)).then((bytes) => new WebAssembly.Module(bytes))

test('an invented sound with two waves is read, shown and leaves the song alone until Import', async () => {
  const x = instantiate(await module)
  const { sounds, waves } = await readVital([new File([sound()], 'a.vital'), new File([sound().slice(0, 900)], 'b.vital')], () => x)
  assert.deepEqual([sounds[0].name, sounds[0].params.length, sounds[0].params[1]], ['Two waves', 62, 0.25])
  assert.ok(sounds[0].left_out.includes('effect: reverb'))
  assert.deepEqual([sounds[0].tables, waves.length], [[2], 2 * FRAMES])
  assert.ok(waves.every((x) => Math.abs(x) <= 1) && Math.max(...waves) > 0.99)
  assert.deepEqual(sounds[1], { name: 'b', params: [], came: '', left_out: ['this sound: the file is damaged'], tables: [], noise: [] })
  const h = x.open_surface(1440, 900, 0)
  const save = () => new TextDecoder().decode(pull(x, Uint8Array, (ptr, size) => x.app_save(h, ptr, size)))
  const before = save()
  assert.equal(lend(x, [new TextEncoder().encode(JSON.stringify(sounds)), waves], (...slices) => x.app_vital_open(h, ...slices, -1, -1)), 1)
  assert.equal(save(), before)
})

test('a file of 30 MB is read by the worker, and a trap or a file too large spoils only itself', async (t) => {
  const x = await module
  const file = new File([sound(2800)], 'large.vital')
  assert.ok(file.size > 30e6)
  const start = performance.now()
  const { sounds: [large], waves } = await readVital([file], () => instantiate(x))
  t.diagnostic(`${(file.size / 1e6).toFixed(1)} MB read in ${Math.round(performance.now() - start)} ms, ${waves.length / FRAMES} waves for the page`)
  assert.deepEqual([large.params.length, waves.length / FRAMES], [62, 65])
  // All that the page itself does with it.
  const app = instantiate(x)
  const h = app.open_surface(1440, 900, 0)
  const at = performance.now()
  assert.equal(lend(app, [new TextEncoder().encode(JSON.stringify([large])), waves], (...slices) => app.app_vital_open(h, ...slices, -1, -1)), 1)
  const pause = performance.now() - at
  t.diagnostic(`the page is busy for ${pause.toFixed(1)} ms`)
  assert.ok(pause < 100, `${pause} ms`)
  const huge = Object.defineProperty(new File([''], 'huge.vital'), 'size', { value: 1e9 })
  const trap = { ...instantiate(x), app_vital_read: () => { throw new WebAssembly.RuntimeError('unreachable') } }
  const makes = [trap, instantiate(x)]
  const { sounds: answers } = await readVital([huge, new File([sound()], 'a.vital'), new File([sound()], 'b.vital')], () => makes.shift())
  assert.deepEqual(answers.map((s) => s.left_out[0]).slice(0, 2), ['this sound: the file is larger than 64 MB', 'this sound: the file cannot be read'])
  assert.equal(answers[2].params.length, 62)
})

test('dropped sounds go to the preview together, and beside recordings they are named', async () => {
  const drop = async (...names) => {
    const did = []
    let work
    const folders = connectFolders({
      picker: new EventTarget(), enqueue: (run) => (work = run()), status() {}, show: (text) => did.push(text),
      decode: async () => ({ rate: 48000, channels: [new Float32Array(4)] }), importFile: async () => 1,
      openVital: (files, point) => did.push([files.map((f) => f.path), point]),
    })
    folders.start(names.map((name) => new File([name.endsWith('.wav') ? 'RIFF\0\0\0\0WAVE' : '{}'], name)), [10, 20])
    await work
    return did
  }
  assert.deepEqual(await drop('b.vital', 'a.vital'), [[['a.vital', 'b.vital'], [10, 20]]])
  assert.match((await drop('a.vital', 'x.wav'))[0], /a\.vital was skipped: a sound made for Vital\./)
})
