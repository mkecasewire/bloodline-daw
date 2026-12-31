// Run after `node tools/build.mjs align`: node --test web/swap-recording.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { lineUpPair } from './align-worker.js'
import { createStrays } from './strays.js'
import { createSwapRecording } from './swap-recording.js'
import { instantiate } from './wasm.js'

const x = instantiate(new WebAssembly.Module(await readFile(new URL('../dist/align.wasm', import.meta.url))))
const rate = 16000

// Four seconds of clicks and noise that never repeat.
let state = 7
const noise = () => ((state = (state * 48271) % 2147483647) / 2147483647) * 2 - 1
const old = Float32Array.from({ length: 4 * rate }, (_, i) => noise() * (Math.floor(i / 1700) % 3 ? 0.05 : 0.6))

/** The page with the panel open for recording 1. The song uses the ids in `used`. */
function page(files) {
  const audio = new Map([[1, { rate, channels: [old] }]])
  const app = { used: new Set([1]), stored: [], told: [], reports: [], wanted: 0, shifts: [], tempos: [] }
  let next = 10
  const store = { sample: async (id) => audio.get(id), hold: (id, s) => audio.set(id, s), letGo() {}, putSample: (id) => app.stored.push(id) }
  const strays = createStrays({
    store, changed() {}, cancel: (id) => !app.used.has(id) && audio.delete(id),
    async importSample(name, sample, begun) { begun(next); return next++ },
  })
  const exports = {
    ...x,
    app_import_tempo: (_, id, bpm) => app.tempos.push([id, bpm]),
    app_swap_file: (_, id) => { app.told.push(id); app.wanted = id || app.wanted },
    app_swap_pair: (_, ptr) => { new Uint32Array(x.memory.buffer, ptr, 2).set([1, app.wanted]); return app.wanted > 0 },
    app_swap_shift: (_, a, b, from, flipped) => { app.shifts.push([a, b, from, flipped]); app.heard?.() },
  }
  const work = () => ({
    terminate() { this.onmessage = () => {} },
    postMessage({ ref, targets }) { setImmediate(() => this.onmessage({ data: { done: true, results: targets.map((t) => lineUpPair(x, ref, t)) } })) },
  })
  const perform = createSwapRecording({
    ui: () => ({ exports, handle: 1, wake() {} }), store, strays, work,
    pick: async () => files.shift() ?? null, decode: async (file) => file.sound(), tempo: async () => 96, report: (text) => app.reports.push(text),
  })
  return { app, audio, strays, perform }
}

const file = (name, sound) => ({ name, sound: async () => sound })

test('a file that was only heard is no part of the song, and one that was used is', async () => {
  const { app, audio, strays, perform } = page([file('One.wav', { rate, channels: [old] }), file('Two.wav', { rate, channels: [old] })])
  await perform(1)
  await perform(1)
  assert.deepEqual([app.told, [...strays.ids], app.tempos], [[10, 11], [10, 11], [[10, 96], [11, 96]]])
  app.used.add(11)
  await perform(0)
  assert.deepEqual([[...audio.keys()], [...strays.ids], app.stored], [[1, 11], [], [11]])
})

test('a file that is read after the panel closed leaves nothing', async () => {
  let done
  const { app, audio, strays, perform } = page([{ name: 'Slow.wav', sound: () => new Promise((resolve) => { done = resolve }) }])
  const reading = perform(1)
  await new Promise(setImmediate)
  await perform(0)
  done({ rate, channels: [old] })
  await reading
  assert.deepEqual([app.told, [...audio.keys()], strays.ids.size], [[], [1], 0])
})

test('a late decode cannot answer for a newer file in the same panel', async () => {
  let done
  const { app, perform } = page([
    { name: 'Slow.wav', sound: () => new Promise((resolve) => { done = resolve }) },
    file('New.wav', { rate, channels: [old] }),
  ])
  const reading = perform(1)
  await new Promise(setImmediate)
  await perform(1)
  done({ rate, channels: [old] })
  await reading
  assert.deepEqual(app.told, [10])
})

test('no file and a damaged one are told, and the second also to the person', async () => {
  const { app, perform } = page([{ name: 'Bad.wav', sound: async () => { throw Error('no audio') } }])
  await perform(1)
  await perform(1)
  assert.deepEqual([app.told, app.reports], [[0, 0], ['The file was not read: no audio.']])
})

test('where the new one begins in the old one is heard, also at another rate', async () => {
  // It begins three quarters of a second later, and has every second value of a rate twice as high.
  const late = old.slice(0.75 * rate)
  const double = Float32Array.from({ length: 2 * late.length }, (_, i) => (late[i >> 1] + late[Math.min(late.length - 1, (i + 1) >> 1)]) / 2)
  const { app, perform } = page([file('Late.wav', { rate, channels: [late] }), file('Double.wav', { rate: 2 * rate, channels: [double] })])
  for (const [i, id] of [10, 11].entries()) {
    await perform(1)
    const heard = new Promise((resolve) => { app.heard = resolve })
    await perform(2)
    await heard
    const [a, b, from, flipped] = app.shifts[i]
    assert.deepEqual([a, b, flipped], [1, id, false])
    assert.ok(Math.abs(from - 0.75) < 0.001, `${from}`)
  }
})
