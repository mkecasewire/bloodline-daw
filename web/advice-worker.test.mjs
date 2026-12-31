// Drive the complete offline path, including both wasm bridges, with deterministic test signals.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { checkMix } from './advice-worker.js'

const rate = 16000
const analyser = new WebAssembly.Module(readFileSync(new URL('../dist/advice.wasm', import.meta.url)))
const wasm = readFileSync(new URL('../dist/engine.wasm', import.meta.url))

async function report(sources) {
  const n = sources.length
  const tracks = sources.flatMap(({ mute }, i) => [i + 1, 1, 0, mute ? 0 : 1, 0, n])
  const clips = sources.flatMap(({ start = 0, channels }, i) => [i, i + 1, start, 0, channels[0].length / rate, 1, 0, 0, 1])
  const plan = Float64Array.from([
    2, 120, 4, 0, 0, 0, 8, 0.01, n, 0, 0, 0, 0, 1, 1, n, 0, 0, 0, 0,
    ...tracks, ...clips, ...Array(n).fill(0),
  ])
  const result = await checkMix({
    plan, rate, wasm, analyser,
    sample(id) {
      assert.ok(!sources[id - 1].mute)
      return sources[id - 1]
    },
    progress(fraction) { assert.ok(fraction >= 0 && fraction < 1) },
  })
  return JSON.parse(new TextDecoder().decode(result))
}

test('an empty song has no mix findings', async () => {
  assert.deepEqual(await report([]), [])
})

test('a song with every mix fault reports where, how much and what to try', async () => {
  const tone = (hz, gain) => Float32Array.from({ length: rate * 2 }, (_, i) => gain * Math.sin(2 * Math.PI * hz * i / rate))
  const clipped = tone(440, 0.1)
  clipped[1234] = -1.25
  const noisy = tone(440, 0.25)
  let seed = 232
  for (let i = rate / 2; i < noisy.length; i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    noisy[i] = (seed / 2 ** 31 - 1) * 0.004
  }
  const rows = await report([
    { channels: [clipped] },
    { channels: [tone(1000, 0.2)] },
    { channels: [tone(1030, 0.17)] },
    { channels: [tone(90, 0.3), tone(90, -0.27)] },
    { channels: [tone(220, 0.25).map((x) => x - 0.02)] },
    { channels: [tone(50, 0.01)] },
    { channels: [noisy] },
    { channels: [new Float32Array(rate * 2)] },
    { channels: [tone(100, 0.25).subarray(8064)], start: 8064 / rate },
    { channels: [clipped], mute: true },
  ])
  const expected = [
    [0, 'Loudness outside the target'],
    [1, 'Clipping'],
    [1, 'High true peak'],
    [2, 'Tracks share a frequency range'],
    [4, 'Bass lost in mono'],
    [5, 'DC offset'],
    [6, 'Mains hum'],
    [7, 'Noise in a gap'],
    [8, 'Silent track'],
    [9, 'Click at a clip edge'],
  ]
  for (const [id, title] of expected) {
    const row = rows.find((r) => r.id === id && r.title === title)
    assert.ok(row, title)
    assert.ok(row.at >= 0 && row.at <= 2 && row.detail && row.action)
  }
  assert.equal(rows.find((r) => r.title === 'Clipping').at, 1234 / rate)
  assert.equal(rows.find((r) => r.title === 'Tracks share a frequency range').other, 3)
  assert.ok(rows.every((r) => r.id !== 10))
})

test('a sampler and a late clip in a group are checked before the group fader', async () => {
  const plan = Float64Array.from([
    2, 120, 4, 0, 0, 0, 8, 1, 3, 1, 32, 1, 0, 1, 1, 1, 1, 0, 0, 0,
    12, 0.5, 0, 1, 1, 3, // group, half gain
    16, 1, 0, 1, 0, 0,
    18, 1, 0, 1, 0, 0,
    20, 1, 1, 102, 32, 1, // sampler on track 16
    60, 0, 0, 1, 0, 0, 0.01, 0, 0.5, 1, 0.05, 1, 1,
    0, 0, 4000, 0.1, 0, 0, 0, 0.5, 0, 0.3, 0, 0, 0.5, 0, 0.3, 0, 0, 0, 0, 19, // no filter or envelopes, then its sample
    2, 23, 1, 0, 1, 1, 0, 0, 1, // clip on track 18, starting at one second
    0, 1, 0, 0, 2, 60, 1, // one note on track 16
  ])
  function sample(id) {
    const data = new Float32Array(rate * 2)
    if (id === 19) {
      for (let i = 0; i < data.length; i++) data[i] = 0.1 * Math.sin(2 * Math.PI * 50 * i / rate)
    } else if (id === 23) data[123] = 1.3
    return { rate, channels: [data] }
  }
  const check = async (plan) => JSON.parse(new TextDecoder().decode(await checkMix({ plan, wasm, analyser, rate, sample, progress() {} })))
  const rows = await check(plan)
  assert.ok(rows.some((r) => r.id === 16 && r.title === 'Mains hum'))
  // The tracks are checked in the tuning of the song: here its key sounds as before, or not at all.
  const tuned = (place) => Float64Array.from([3, ...plan.slice(1), ...Array.from({ length: 128 }, (_, key) => (key === 60 ? place : key))])
  assert.deepEqual(await check(tuned(60)), rows)
  assert.ok(!(await check(tuned(-1))).some((r) => r.id === 16 && r.title === 'Mains hum'))
  assert.ok(rows.some((r) => r.id === 18 && r.title === 'Clipping' && r.at === 1 + 123 / rate))
  assert.ok(!rows.some((r) => r.id === 0 && r.title === 'Clipping'))
})

test('limiter delay keeps the final peak at its original time', async () => {
  const plan = Float64Array.from([
    2, 120, 4, 0, 0, 0, 8, 1, 1, 1, 2, 0, 0, 1, 1, 1, 0, 0, 0, 0,
    1, 2, 0, 1, 0, 1, // double gain after the limiter
    2, 0, 0, 5, 2, 0, -0.3, 100,
    0, 3, 0, 0, 1, 1, 0, 0, 1, 0,
  ])
  const audio = new Float32Array(rate)
  audio[rate - 2] = 0.65
  const sample = () => ({ rate, channels: [audio] })
  const bytes = await checkMix({ plan, wasm, analyser, rate, sample, progress() {} })
  const rows = JSON.parse(new TextDecoder().decode(bytes))
  for (const id of [0, 1]) {
    assert.ok(rows.some((r) => r.id === id && r.title === 'Clipping' && r.at === (rate - 2) / rate))
  }
})

test('an isolated track keeps its own volume and device automation without the main fader', async () => {
  const plan = Float64Array.from([
    2, 120, 4, 0, 0, 0, 8, 1, 2, 2, 4, 0, 0, 1, 1, 1, 0, 3, 3, 0,
    1, 1, 0, 1, 0, 2,
    2, 0, 0, 1, 0, 2,
    3, 0, 0, 5, 2, 0, 4, 1, 0, 5, 2, 0,
    -0.3, 100, -18, 100,
    1, 5, 0, 0, 1, 1, 0, 0, 1, 0, 0,
    0, 1, 0, 1, 1, 1, 0, 1, 0, 2, 0, 1, // track gain, limiter ceiling, main gain
    0, 2, 0, -0.3, 0, 0.25,
  ])
  const audio = new Float32Array(rate)
  audio[rate / 2] = 0.65
  const sample = () => ({ rate, channels: [audio] })
  const bytes = await checkMix({ plan, wasm, analyser, rate, sample, progress() {} })
  const rows = JSON.parse(new TextDecoder().decode(bytes))
  assert.ok(rows.some((r) => r.id === 2 && r.title === 'Clipping'))
  assert.ok(!rows.some((r) => r.id === 0 && r.title === 'Clipping'))
})

test('a compressor can listen to a muted sidechain without reporting the key track', async () => {
  const plan = Float64Array.from([
    2, 120, 4, 0, 0, 0, 8, 1, 2, 1, 10, 0, 0, 1, 1, 2, 0, 0, 0, 0,
    1, 1, 0, 1, 0, 2, 2, 1, 0, 0, 0, 2,
    3, 0, 4, 2, 10, 0, // key before the effects on row 1
    -18, 4, 10, 150, 6, 0, 100, 20, 20000, 1, // listen to key
    0, 5, 0, 0, 2, 1, 0, 0, 1,
    1, 6, 0, 0, 2, 1, 0, 0, 1,
    0, 0,
  ])
  const key = Float32Array.from({ length: rate * 2 }, (_, i) => 0.2 * Math.sin(2 * Math.PI * 50 * i / rate))
  const sample = (id) => ({ rate, channels: [id === 6 ? key : new Float32Array(key.length)] })
  const bytes = await checkMix({ plan, wasm, analyser, rate, sample, progress() {} })
  const rows = JSON.parse(new TextDecoder().decode(bytes))
  for (const id of [0, 1]) assert.ok(rows.some((r) => r.id === id && r.title === 'Mains hum'))
  assert.ok(rows.every((r) => r.id !== 2))
})

test('the sound of plugins on the main track is checked as the mix and belongs to no track', async () => {
  const plan = Float64Array.from([
    2, 120, 4, 0, 0, 0, 8, 1, 2, 1, 10, 0, 0, 1, 1, 3, 0, 0, 0, 0,
    1, 1, 0, 1, 0, 2, 2, 1, 0, 0, 0, 2,
    3, 0, 4, 2, 10, 0, // key before the effects on row 1
    0, 1, 10, 150, 0, 0, 100, 20, 20000, 0,
    0, 5, 0, 0, 2, 1, 0, 0, 1,
    1, 5, 0, 0, 2, 1, 0, 0, 1,
    2, 6, 0, 0, 2, 1, 0, 0, 1, // in the place of all that reaches the main track
    0, 0,
  ])
  const clipped = new Float32Array(rate * 2)
  clipped[rate] = 1.2
  const sample = (id) => ({ rate, channels: [id === 6 ? clipped : new Float32Array(rate * 2)] })
  const bytes = await checkMix({ plan, wasm, analyser, rate, sample, progress() {} })
  const clipping = JSON.parse(new TextDecoder().decode(bytes)).filter((r) => r.title === 'Clipping')
  assert.deepEqual(clipping.map(({ id, at }) => [id, at]), [[0, 1]])
})

test('clash remedies lower the measured overlap on two equal sustained tones', async () => {
  async function measure(hz, kind = 0, params = [], pan = 0, octave = false) {
    const device = kind ? [3, 1, kind === 2 ? 3 : 0, kind, params.length, 0] : []
    const plan = Float64Array.from([
      2, 120, 4, 0, 0, 0, 8, 1, 2, kind ? 1 : 0, params.length, 0, 0, 1, 1, 2, 0, 0, 0, 0,
      1, 1, -pan, 1, 0, 2, 2, 1, pan, 1, 0, 2, ...device, ...params,
      0, 5, 0, 0, 2, 1, 0, 0, 1, 1, 6, 0, 0, 2, 1, 0, 0, 1, 0, 0,
    ])
    const sample = (id) => ({
      rate, channels: [Float32Array.from({ length: rate * 2 }, (_, i) =>
        0.25 * Math.sin(2 * Math.PI * hz * (octave && id === 6 ? 2 : 1) * i / rate))],
    })
    let rows
    await checkMix({ plan, wasm, analyser, rate, sample, progress() {}, onClashes: (s) => { rows = JSON.parse(s) } })
    return rows[0]?.score ?? 0
  }
  const low = await measure(80), mid = await measure(800)
  const duck = await measure(80, 2, [-30, 4, 5, 150, 6, 0, 100, 20, 20000, 0])
  const dyn = await measure(800, 16, [80, 160, 320, 640, 1280, 2560].flatMap((f, i) =>
    [i ? 0 : 1, 1, i ? f : 800, -6, 1.4, -36, 4, 10, 150]))
  const cut = await measure(800, 1, [80, 800, 2000, 8000].flatMap((f, i) => [i === 1 ? 1 : 0, 1, f, i === 1 ? -3.5 : 0, 1.4]))
  const pan = await measure(80, 0, [], 0.35)
  const octave = await measure(800, 0, [], 0, true)
  console.log({ low, duck, pan, mid, dyn, cut, octave })
  assert.ok(duck < low && pan < low && dyn < mid && cut < mid && octave < mid)
})
