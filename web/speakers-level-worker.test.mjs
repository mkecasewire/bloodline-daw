import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BLOCK_S, SILENCE, measureSpeakerClip } from './speakers-level-worker.js'

const RATE = 48000

function makeSpeechLike(seconds, amp = 0.25) {
  const n = Math.round(seconds * RATE)
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const t = i / RATE
    // Alternating syllables (0.28 s on, 0.22 s pause) with voiced harmonics inside 300..2400 Hz.
    const cycle = t % 0.5
    const env = cycle < 0.28 ? Math.sin((Math.PI * cycle) / 0.28) : 0
    const voice = 0.5 * Math.sin(2 * Math.PI * 380 * t)
      + 0.35 * Math.sin(2 * Math.PI * 760 * t)
      + 0.15 * Math.sin(2 * Math.PI * 1520 * t)
    out[i] = amp * env * voice
  }
  return out
}

function makeNoise(seconds, amp = 0.2) {
  const n = Math.round(seconds * RATE)
  const out = new Float32Array(n)
  let seed = 42
  for (let i = 0; i < n; i++) {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff
    out[i] = amp * (seed / 0x40000000 - 1)
  }
  return out
}

function makeJingle(seconds, amp = 0.25) {
  const n = Math.round(seconds * RATE)
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const t = i / RATE
    // Dense full-band sustained chord with heavy bass and bright top, no pauses.
    out[i] = amp * (
      0.5 * Math.sin(2 * Math.PI * 82.4 * t)
      + 0.2 * Math.sin(2 * Math.PI * 220 * t)
      + 0.15 * Math.sin(2 * Math.PI * 440 * t)
      + 0.15 * Math.sin(2 * Math.PI * 5200 * t)
    )
  }
  return out
}

function mean(xs) {
  return xs.reduce((a, b) => a + b, 0) / (xs.length || 1)
}

test('K-weighted levels track amplitude accurately and produce 20 ms blocks', () => {
  const n = RATE * 1
  const quiet = Float32Array.from({ length: n }, (_, i) => 0.1 * Math.sin((2 * Math.PI * 1000 * i) / RATE))
  const loud = Float32Array.from({ length: n }, (_, i) => 0.2 * Math.sin((2 * Math.PI * 1000 * i) / RATE))
  const a = measureSpeakerClip({ rate: RATE, channels: [quiet] })
  const b = measureSpeakerClip({ rate: RATE, channels: [loud] })
  assert.equal(a.levels.length, Math.round(1 / BLOCK_S))
  assert.equal(b.levels.length, a.levels.length)
  // Ignore the first few blocks while filters settle.
  const diff = mean([...b.levels.slice(10)]) - mean([...a.levels.slice(10)])
  assert.ok(Math.abs(diff - 6.02) < 0.15, `expected ~6.02 dB, got ${diff.toFixed(2)}`)
})

test('speech-like audio scores well above steady noise, dense jingle, and silence', () => {
  const speech = measureSpeakerClip({ rate: RATE, channels: [makeSpeechLike(3)] })
  const noise = measureSpeakerClip({ rate: RATE, channels: [makeNoise(3)] })
  const jingle = measureSpeakerClip({ rate: RATE, channels: [makeJingle(3)] })
  const silence = measureSpeakerClip({ rate: RATE, channels: [new Float32Array(RATE)] })

  const activeSpeech = [...speech.speech].filter((_, i) => speech.levels[i] > -45)
  const speechMean = mean(activeSpeech)
  const noiseMean = mean([...noise.speech])
  const jingleMean = mean([...jingle.speech])

  assert.ok(speechMean > 0.55, `speech score too low: ${speechMean.toFixed(3)}`)
  assert.ok(noiseMean < 0.2, `noise score too high: ${noiseMean.toFixed(3)}`)
  assert.ok(jingleMean < 0.2, `jingle score too high: ${jingleMean.toFixed(3)}`)
  assert.ok([...silence.levels].every((v) => v === SILENCE))
  assert.ok([...silence.speech].every((v) => v === 0))
})

test('offset, dur, stereo, and unsupported rates behave safely', () => {
  const signal = makeSpeechLike(2)
  const sliced = measureSpeakerClip({ rate: RATE, channels: [signal, signal], offset: 0.5, dur: 0.5 })
  assert.equal(sliced.levels.length, 25)
  assert.equal(sliced.speech.length, 25)
  assert.throws(() => measureSpeakerClip({ rate: 1000, channels: [signal] }), /Unsupported sample rate/)
})
