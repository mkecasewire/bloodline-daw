import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { stretchClip } from './stretch-job.js'
import { instantiate } from './wasm.js'

const engine = instantiate(await WebAssembly.compile(await readFile(new URL('../dist/engine.wasm', import.meta.url))))
const rate = 24000
const tone = Float32Array.from({ length: rate * 10 }, (_, i) => 0.4 * Math.sin(2 * Math.PI * 440 * i / rate))
const run = (ratio, semitones, dur = 1, channels = [tone]) =>
  stretchClip(engine, { settings: { ratio, semitones }, rate, channels, offset: 0.25, dur })

// Count rising zero crossings away from the start and end of the rendered audio.
function frequency(samples) {
  let count = 0
  for (let i = samples.length / 4; i < samples.length * 3 / 4; i++) {
    if (samples[i] < 0 && samples[i + 1] >= 0) count++
  }
  return count * 2 * rate / samples.length
}

test('four bars at 100 BPM fit four bars at 120 without changing pitch', () => {
  const { channels, offset, dur } = run(100 / 120, 0, 9.6)
  assert.equal(channels.length, 1)
  assert.equal(offset, 0)
  assert.equal(dur, 8)
  assert.equal(channels[0].length, 8 * rate)
  assert.ok(Math.abs(frequency(channels[0]) - 440) < 1)
})

test('an octave doubles the frequency and keeps the selected length', () => {
  const [up] = run(1, 12).channels
  assert.equal(up.length, rate)
  assert.ok(Math.abs(frequency(up) - 880) <= 2)
})

test('the audio outside a trimmed stereo clip stays out of the result', () => {
  const outside = new Float32Array(rate * 2).fill(1)
  outside.fill(0, rate / 4, rate * 5 / 4)
  const [left, right] = run(1, 0, 1, [outside, tone]).channels
  assert.ok(left.every((v) => v === 0))
  assert.deepEqual(right, tone.slice(rate / 4, rate * 5 / 4))
})

test('pitch and duration share the stretch limit', () => {
  for (const [ratio, pitch] of [[0.25, 48], [4, -48], [1, 24], [1, -24]]) {
    assert.equal(run(ratio, pitch, 0.1).channels[0].length, rate * 0.1 * ratio)
  }
  for (const [ratio, pitch] of [[0.25, 48.01], [4, -48.01], [1, 24.01], [1, -24.01], [NaN, 0]]) {
    assert.throws(() => run(ratio, pitch))
  }
  assert.throws(() => run(4, 0, 3000), /too long/)
  assert.throws(() => run(0.25, 0, 0.001), /millisecond/)
})

test('stretch choices keep drum attacks, voice resonances and tape speed', async () => {
  const module = await WebAssembly.compile(await readFile(new URL('../dist/stretch.wasm', import.meta.url)))
  const play = (data, mode, ratio, semitones = 0) =>
    stretchClip(engine, { settings: { mode, ratio, semitones }, rate, channels: [data], offset: 0, dur: data.length / rate }, module).channels[0]
  const hits = new Float32Array(rate)
  for (const at of [6000, 12000, 18000]) hits[at] = 1
  const drums = play(hits, 1, 1.25)
  for (const at of [7500, 15000, 22500]) {
    assert.ok(Math.max(...drums.subarray(at - 24, at + 25)) > 0.95, 'a sharp attack within one millisecond')
  }

  // A 100 Hz vowel with a resonance at 700 Hz. Measure the strongest harmonic after shifting its pitch.
  const voice = Float32Array.from({ length: rate }, (_, i) => {
    let sample = 0
    for (let k = 1; k <= 18; k++) {
      sample += 0.35 * Math.cos(2 * Math.PI * 100 * k * i / rate + 0.02 * k * k) / (k * (1 + ((k * 100 - 700) / 130) ** 2))
    }
    return sample
  })
  for (const shift of [-5, 5]) {
    const output = play(voice, 2, 1, shift)
    const pitch = 100 * 2 ** (shift / 12)
    let best = 0, strongest = 0
    for (let hz = pitch; hz < 1300; hz += pitch) {
      let c = 0, s = 0
      for (let i = rate / 4; i < 3 * rate / 4; i++) {
        const angle = 2 * Math.PI * hz * i / rate
        c += output[i] * Math.cos(angle)
        s += output[i] * Math.sin(angle)
      }
      const level = Math.hypot(c, s)
      if (level > strongest) { best = hz; strongest = level }
    }
    assert.ok(strongest > 50 && Math.abs(best - 700) < 110, `resonance at ${best} Hz for ${shift} semitones`)
  }
  const tape = play(tone.subarray(0, rate), 3, 0.5)
  assert.ok(tape.length === rate / 2 && Math.abs(frequency(tape) - 880) <= 4)
})
