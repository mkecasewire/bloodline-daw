// Run after `node tools/build.mjs process`: node --test web/process-worker.test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { processClip } from './process-worker.js'
import { instantiate } from './wasm.js'

const x = instantiate(new WebAssembly.Module(await readFile(new URL('../dist/process.wasm', import.meta.url))))
const RATE = 48000
const [EQUALISER, DELAY, REVERB, LIMITER, ROOM] = [1, 3, 4, 5, 19]
const wave = (frames, hz) => Float32Array.from({ length: frames }, (_, i) => 0.5 * Math.sin((i + 0.5) * 2 * Math.PI * hz / RATE))
// A clip that plays from 0.25 s to 0.75 s of a one-second recording.
const clip = { rate: RATE, channels: [wave(RATE, 440), wave(RATE, 300)], offset: 0.25, dur: 0.5 }
const run = (kind, values, settings, other) =>
  processClip(x, { ...clip, ...other, settings: { kind, values, bpm: 120, beat: 0, room: 10, fade: 0, ...settings } })
const peak = (data) => data.reduce((high, v) => Math.max(high, Math.abs(v)), 0)
const echo = [0.4, 50, 20, 20000, 0, 50] // Half as loud every 0.4 s.

test('what rings on is kept as far as there is room, and faded where it has to end', () => {
  const whole = run(DELAY, echo)
  // The echo of a sound of 0.5 s falls under -80 dBFS after a dozen repeats, well before 10 s.
  assert.ok(whole.dur > 4 && whole.dur < 7 && whole.channels[0].length === Math.round(whole.dur * RATE))
  assert.ok(peak(whole.channels[0].subarray(-RATE / 10)) < 0.001)

  const part = run(DELAY, echo, { room: 1 })
  assert.ok(part.dur <= 1.5 && part.dur > 1.4999)
  assert.deepEqual(part.channels[0].slice(0, 0.9 * RATE), whole.channels[0].slice(0, 0.9 * RATE))
  assert.ok(part.channels[0].at(-1) === 0)

  const none = run(DELAY, echo, { room: 0 })
  assert.equal(none.dur, 0.5)
  assert.equal(none.channels[0].length, RATE / 2)
  assert.ok(none.channels[0].at(-1) === 0)
  assert.deepEqual(none.channels[0].slice(0, 0.48 * RATE), whole.channels[0].slice(0, 0.48 * RATE))

  const long = run(REVERB, [100, 20, 10, 0, 20, 100])
  assert.ok(Math.abs(long.dur - 10.5) < 0.001 && long.channels[0].at(-1) === 0)
})

test('an effect that does not ring keeps the length, the timing and the sides', () => {
  const same = run(EQUALISER, [])
  assert.equal(same.dur, 0.5)
  for (const [c, data] of clip.channels.entries()) {
    const part = data.subarray(RATE / 4, RATE * 3 / 4)
    assert.ok(same.channels[c].every((v, i) => Math.abs(v - part[i]) < 1e-5))
  }
  // The limiter looks ahead, which must not move the sound.
  const [quiet] = run(LIMITER, []).channels
  assert.ok(quiet.every((v, i) => Math.abs(v - clip.channels[0][RATE / 4 + i]) < 1e-3))
  const mono = { channels: [clip.channels[0]] }
  assert.equal(run(EQUALISER, [], {}, mono).channels.length, 1)
  assert.equal(run(ROOM, [0, 100, 0, 0, 0, 0, 0, 100, 2], {}, mono).channels.length, 2)
})

test('each measured room adds its own stereo tail to a mono impulse', () => {
  const impulse = new Float32Array(1024)
  impulse[100] = 0.5
  // Peaks from the two channels of the original recordings at 48 kHz, in saved order.
  const peaks = [[0.06479, 0.09683], [0.02567, 0.02440], [0.06475, 0.06087], [0.03111, 0.02450]]
  for (const [index, expected] of peaks.entries()) {
    const source = 24 + index
    const { channels } = run(ROOM, [0, 100, 0, 0, 0, 0, 0, 100, source], {},
      { channels: [impulse], offset: 0, dur: impulse.length / RATE })
    assert.equal(channels.length, 2)
    for (const [side, channel] of channels.entries()) {
      assert.ok(peak(channel.subarray(impulse.length)) > 1e-4)
      assert.ok(Math.abs(peak(channel) - expected[side]) < 0.001, `room ${source}, channel ${side}`)
    }
  }
})

test('the fade-out of the clip is heard before the effect when the clip gets longer', () => {
  const once = [0.4, 0, 20, 20000, 0, 50]
  const [left] = run(DELAY, once, { fade: 0.2 }).channels
  const [plain] = run(DELAY, once).channels
  assert.deepEqual(left.slice(0, 0.29 * RATE), plain.slice(0, 0.29 * RATE))
  // The echo of the last 0.07 s, which the fade had brought down to about a third.
  assert.ok(peak(left.subarray(0.83 * RATE, 0.89 * RATE)) < 0.4 * peak(plain.subarray(0.83 * RATE, 0.89 * RATE)))
})

test('bad settings are refused with a reason', () => {
  assert.throws(() => run(999, []), /cannot use/)
  assert.throws(() => run(REVERB, [NaN]), /cannot use/)
  assert.throws(() => run(REVERB, [], { bpm: 0 }), /cannot use/)
})
