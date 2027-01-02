// Run after `node tools/build.mjs`: node --test web/template-sound.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Engine } from './engine.js'
import { createTemplateSound, pieces, readTemplate } from './template-sound.js'
import { instantiate } from './wasm.js'

const RATE = 44100
const load = async (name) => new WebAssembly.Module(await readFile(new URL(`../dist/${name}.wasm`, import.meta.url)))
const x = instantiate(await load('app'))
const engine = await load('engine')

function hidden(use) {
  const app = x.open_surface(1, 1, 0)
  try {
    return use(app)
  } finally {
    x.close_surface(app)
  }
}

test('a template is heard from the start of its main part, at once, and fades out', () => {
  // House: its main part starts after 16 bars at 122 BPM.
  const song = hidden((app) => readTemplate(x, app, 5))
  assert.ok(Math.abs(song.from - (64 * 60) / 122) < 1e-9)
  assert.ok(Math.abs(song.seconds - (16 * 60) / 122) < 1e-9)
  const all = [...pieces(new Engine(engine, RATE), song, RATE)]
  assert.equal(all.reduce((sum, [left]) => sum + left.length, 0), Math.round(song.seconds * RATE))
  const peak = (data) => data.reduce((top, v) => Math.max(top, Math.abs(v)), 0)
  // The kick is in the first piece, and the last sample is all but silent.
  assert.ok(peak(all[0][0]) > 0.1)
  assert.ok(all.every(([left, right]) => peak(left) < 1 && peak(right) < 1))
  assert.ok(Math.abs(all.at(-1)[0].at(-1)) < 1e-3)
  assert.throws(() => hidden((app) => readTemplate(x, app, 99)), /no such template/)
})

/** A page whose worker does nothing by itself and whose output only keeps the pieces. */
function page() {
  const log = { sent: [], started: [], sources: [], stopped: 0, ended: 0, reports: [] }
  const worker = { postMessage: (data) => log.sent.push(data), terminate() { log.terminated = true } }
  const context = {
    sampleRate: RATE, currentTime: 0, destination: {},
    createGain: () => ({ connect() {}, gain: { setValueAtTime() {}, linearRampToValueAtTime() {} } }),
    createBuffer: () => ({ copyToChannel() {} }),
    createBufferSource() {
      const source = { connect() {}, start(at) { log.started.push(at) }, stop() { log.stopped++ } }
      log.sources.push(source)
      return source
    },
  }
  const sound = createTemplateSound({
    ui: () => ({ exports: x }), hidden, context: () => context, loadEngine: async () => 'bytes', start: () => worker,
    ended: () => log.ended++, report: (text) => log.reports.push(text),
  })
  const give = (data) => worker.onmessage({ data })
  return { sound, log, give, context }
}

const PIECE = [new Float32Array(RATE / 2), new Float32Array(RATE / 2)]

test('pieces follow each other without a gap, and the app hears of the end', async () => {
  const { sound, log, give } = page()
  await sound.hear(5)
  const { turn, wasm, rate } = log.sent[0]
  assert.deepEqual([wasm, rate], ['bytes', RATE])
  give({ turn, piece: PIECE, rate })
  give({ turn, piece: PIECE, rate })
  assert.ok(log.started[0] < 0.1 && Math.abs(log.started[1] - log.started[0] - 0.5) < 1e-9)
  log.sources[0].onended()
  give({ turn })
  assert.equal(log.ended, 0)
  log.sources[1].onended()
  assert.deepEqual([log.ended, log.stopped], [1, 0])
})

test('another template takes the place of the one that plays, whose late pieces are left out', async () => {
  const { sound, log, give } = page()
  await sound.hear(5)
  const old = log.sent[0].turn
  give({ turn: old, piece: PIECE, rate: RATE })
  await sound.hear(7)
  assert.equal(log.stopped, 1)
  assert.equal(log.sent[1].wasm, undefined, 'the worker has the engine already')
  give({ turn: old, piece: PIECE, rate: RATE })
  assert.equal(log.started.length, 1)
  await sound.hear(0)
  give({ turn: log.sent[1].turn, piece: PIECE, rate: RATE })
  assert.equal(log.started.length, 1)
  assert.equal(log.ended, 0)
})

test('a failure is reported and ends the listening', async () => {
  const { sound, log, give } = page()
  await sound.hear(5)
  give({ turn: log.sent[0].turn, error: 'out of memory' })
  assert.deepEqual([log.ended, log.reports.length, log.terminated], [1, 1, true])
  assert.match(log.reports[0], /out of memory/)
})
