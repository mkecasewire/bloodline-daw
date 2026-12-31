// Run after `node tools/build.mjs engine`: node --test web/finer.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { finerNote, tryFiner } from './finer.js'
import { exportFiles } from './wav.js'

const RATE = 48000
const module = new WebAssembly.Module(await readFile(new URL('../dist/engine.wasm', import.meta.url)))
const HZ = 5011
const sine = Float32Array.from({ length: 3 * RATE }, (_, i) => 0.5 * Math.sin((2 * Math.PI * HZ * i) / RATE))
const samples = new Map([[1, { rate: RATE, channels: [sine] }]])
// Distortion of the kind Hard with one band, 24 dB of drive. It is finer inside by itself, as the saturator is, but only so far.
const HARD = [34, 25, 0, 0, 4, 24, 0, 0, 20000, -90, 0, -6, 100, 0, 1, 20, 0, 220, 150, 2, 12, 0, 1, 2500, 2, 12, 0, 1]
// The saturator with its hard curve.
const SATURATOR = [6, 5, 0, 2, 24, 20000, -6, 100]

/** A song with a sine from 0.25 s on, for `seconds`, through one effect. */
function plan(effect, seconds = 2) {
  const device = effect ? [1000, 0, 0, ...effect] : []
  return Float64Array.from([
    2, 120, 4, 1, 1, 0, 1, 1, 1, effect ? 1 : 0, effect ? effect[1] : 0, 0, 0, 1, 1, 1, 0, 0, 0, 0,
    1, 1, 0, 1, 0, 1, ...device, 0, 1, 0.25, 0, seconds, 1, 0, 0, 1, 0,
  ])
}

async function run(settings, effect, seconds) {
  const { files: [file] } = await exportFiles({
    module, plan: plan(effect, seconds), samples, projectRate: RATE, settings: { range: 'song', format: 'wav', bits: 32, ...settings },
  })
  const bytes = Buffer.concat(file.parts)
  const at = bytes.indexOf('data') + 8
  return { ...file, left: Float32Array.from({ length: file.frames }, (_, i) => bytes.readFloatLE(at + 8 * i)) }
}

/** What of a second from the middle is not a harmonic of the sine, in dB below the whole. */
function rubbish({ left }) {
  const second = left.subarray(RATE, 2 * RATE)
  const part = (hz) => {
    let [re, im] = [0, 0]
    second.forEach((v, i) => {
      re += v * Math.cos((2 * Math.PI * hz * i) / RATE)
      im += v * Math.sin((2 * Math.PI * hz * i) / RATE)
    })
    return ((re * re + im * im) / RATE) * (hz ? 2 : 1)
  }
  const all = second.reduce((sum, v) => sum + v * v, 0)
  let rest = all
  for (let hz = 0; hz < RATE / 2; hz += HZ) rest -= part(hz)
  return 10 * Math.log10(rest / all)
}

test('a sine through hard distortion has at least 20 dB less of what does not belong', async () => {
  for (const [name, effect] of Object.entries({ HARD, SATURATOR })) {
    const [usual, finer] = [rubbish(await run({}, effect)), rubbish(await run({ finer: true }, effect))]
    assert.ok(finer < usual - 20, `${name}: ${usual} dB, finer ${finer} dB`)
  }
})

test('a finer export is as long and as loud, and lies at the same place', async () => {
  for (const [settings, seconds] of [[{}, 1.00001], [{ rate: 44100 }, 1.3], [{ range: 'selection', start_s: 0.1, end_s: 0.90001 }, 1], [{ range: 'loop', start_s: 0, end_s: 1, fold_tail: true }, 1]]) {
    const usual = await run(settings, null, seconds)
    const finer = await run({ ...settings, finer: true }, null, seconds)
    assert.equal(finer.frames, usual.frames)
    let most = 0
    // Not at the edges of the clip, where each rate has its own short fade.
    for (let i = 0.4 * RATE; i < 0.6 * RATE; i++) most = Math.max(most, Math.abs(finer.left[i] - usual.left[i]))
    assert.ok(most < 1e-3, `${JSON.stringify(settings)}: ${most}`)
  }
})

test('a finer loop with its tail folded in has as little that does not belong as one without', async () => {
  for (const rate of [0, 44100]) {
    const loop = { range: 'loop', start_s: 0.4, end_s: 1.7, finer: true, rate }
    const [cut, folded] = [await run(loop, HARD, 1.45), await run({ ...loop, fold_tail: true }, HARD, 1.45)]
    let most = 0
    for (let i = 4000; i < cut.frames - 4000; i++) most = Math.max(most, Math.abs(folded.left[i] - cut.left[i]))
    assert.ok(most < 1e-5, `${rate}: ${most}`)
    // A loop that is no whole number of frames long at any rate keeps its length too.
    const uneven = { ...loop, end_s: 1.700006 }
    assert.equal((await run({ ...uneven, fold_tail: true }, HARD, 1.45)).frames, (await run(uneven, HARD, 1.45)).frames)
  }
})

test('finer versions of a song are as long as the longest of them', async () => {
  const version = async (seconds, least) => {
    const { longest, files: [file] } = await exportFiles({
      module, plan: plan(null, seconds), samples, projectRate: RATE, settings: { range: 'song', format: 'wav', finer: true, least_peak: 0, least_frames: least },
    })
    return { longest, frames: file.frames }
  }
  const long = await version(1.30001, 0)
  const short = await version(1, long.longest)
  assert.equal(short.longest, long.longest)
  assert.equal(short.frames, long.frames)
})

test('a short trial says how long both take', async () => {
  let now = 0
  // A clock that goes on by 10 ms each time it is asked.
  const times = await tryFiner({ module, plan: plan(HARD), samples, projectRate: RATE, start: 0, end: 2.25, seconds: 3, clock: () => (now += 10) })
  assert.ok(times.plain > 0.02 && times.finer > times.plain)
  assert.equal(finerNote({ plain: 30, finer: 69 }), 'About 69 s instead of 30 s')
  assert.equal(finerNote({ plain: 0, finer: 250 }), 'About 4 min instead of 1 s')
})
