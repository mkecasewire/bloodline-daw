import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createTuner, findPitch, nearestString, tunings } from './tuner.js'

const hz = (midi) => 440 * 2 ** ((midi - 69) / 12)
const cents = (actual, expected) => 1200 * Math.log2(actual / expected)
const sine = (x) => Math.sin(2 * Math.PI * x)
const saw = (x) => 2 * (x - Math.floor(x)) - 1
const weak = 10 ** (-30 / 20)
const string = (x) => weak * sine(x) + sine(2 * x) + 0.4 * sine(3 * x) + 0.15 * sine(4 * x)

function tone(frequency, rate, wave = sine) {
  return Float32Array.from({ length: 0.12 * rate }, (_, i) => 0.5 * wave(0.17 + frequency * i / rate))
}

test('B0 to E6, including weak fundamentals and detuning, within one cent', () => {
  let worst = 0
  let which
  let elapsed = 0
  let count = 0
  for (const rate of [44100, 48000, 96000]) {
    for (const wave of [sine, saw, string]) {
      for (let key = 23; key <= 88; key++) {
        for (const offset of [0, -1, 1, -5, 5, -49, 49]) {
          const frequency = hz(key + offset / 100)
          const input = tone(frequency, rate, wave)
          const start = performance.now()
          const result = findPitch(input, rate)
          elapsed += performance.now() - start
          count++
          const label = `${wave.name} at ${frequency} Hz, ${rate} samples/s`
          assert.ok(result && result.clarity > 0 && result.clarity <= 1, label)
          const error = Math.abs(cents(result.hz, frequency))
          if (error > worst) {
            worst = error
            which = label
          }
        }
      }
    }
  }
  console.log(`${count} readings, mean ${(elapsed / count).toFixed(3)} ms, largest error ${worst.toFixed(4)} cents (${which})`)
  assert.ok(worst <= 1)
})

test('an almost missing fundamental still sets the octave', () => {
  for (const key of [23, 28, 40, 57, 69, 82, 88]) {
    const input = tone(hz(key), 48000, (x) => weak * sine(x) + sine(2 * x))
    const result = findPitch(input, 48000)
    assert.ok(result && Math.abs(cents(result.hz, hz(key))) < 1, `note ${key}: ${result?.hz}`)
  }
})

test('rejects silence, noise, speech-like noise, chords and bad input', () => {
  const rate = 48000
  let seed = 101
  const noise = tone(1, rate, () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 2 ** 31 - 1
  })
  let low = 0
  const speech = noise.map((x, i) => {
    low += 0.18 * (x - low)
    return low * (1 + 0.6 * sine(6 * i / rate))
  })
  const chord = noise.map((_, i) => (sine(hz(60) * i / rate) + sine(hz(64) * i / rate) + sine(hz(67) * i / rate)) / 3)
  const bad = tone(440, rate)
  bad[0] = NaN
  for (const input of [[], [1, 2, 3], new Float32Array(6000), noise, speech, chord, bad]) {
    assert.equal(findPitch(input, rate), null)
  }
  assert.equal(findPitch(tone(440, rate), NaN), null)
  const nyquist = Float32Array.from({ length: 960 }, (_, i) => i % 2 ? 1 : -1)
  assert.equal(findPitch(nyquist, 8000), null)
  assert.equal(findPitch(tone(440, rate), rate, { minHz: 500, maxHz: 800 }), null)
})

test('50 Hz hum under a plucked note does not take over', () => {
  const rate = 48000
  for (const key of [40, 45, 57, 69]) {
    const input = tone(hz(key), rate, string).map((v, i) => v + 0.12 * sine(50 * i / rate))
    const pitch = findPitch(input, rate)
    assert.ok(pitch && Math.abs(cents(pitch.hz, hz(key))) <= 1, `note ${key}: ${pitch?.hz}`)
  }
})

test('string positions, reference changes and chromatic notes', () => {
  assert.deepEqual(Object.keys(tunings), ['Guitar', 'Bass (4 strings)', 'Bass (5 strings)', 'Ukulele', 'Violin', 'Drop D'])
  assert.equal(nearestString(tunings['Bass (5 strings)'], hz(23)).note, 'B0')
  assert.equal(nearestString(tunings['Drop D'], hz(38)).index, 0)
  assert.equal(nearestString(tunings.Ukulele, hz(67)).index, 0)
  assert.equal(nearestString(tunings.Violin, hz(76)).index, 3)
  assert.equal(nearestString(null, 442, 442).note, 'A4')
  assert.equal(nearestString(null, 442, 442).cents, 0)
  assert.equal(nearestString(null, hz(61)).note, 'C♯4')
  assert.ok(Math.abs(nearestString(tunings.Guitar, hz(39.51)).cents + 49) < 1e-8)
  assert.equal(nearestString(null, NaN), null)
})

test('the tuner follows a string down, clears quiet readings, rests and disconnects', (t) => {
  const rate = 48000
  let tick = null
  let input
  const analyser = {
    getFloatTimeDomainData(buffer) {
      assert.equal(buffer.length, this.fftSize)
      buffer.fill(0)
      buffer.set(input, buffer.length - input.length)
    },
  }
  const context = { sampleRate: rate, createAnalyser: () => analyser }
  const connections = new Set()
  const source = {
    connect(node) {
      assert.equal(node, analyser)
      connections.add(node)
    },
    disconnect(node) {
      assert.ok(connections.delete(node))
    },
  }
  const doc = new EventTarget()
  globalThis.document = doc
  t.after(() => { delete globalThis.document })
  let ms
  t.mock.method(globalThis, 'setInterval', (fn, delay) => {
    assert.equal(tick, null)
    ms = delay
    tick = fn
    return 42
  })
  t.mock.method(globalThis, 'clearInterval', (id) => {
    assert.equal(id, 42)
    tick = null
  })
  let reading
  const tuner = createTuner({ context, source, onReading: (value) => { reading = value } })
  assert.equal(connections.size, 1)
  assert.ok(ms > 0 && ms <= 100)
  const length = rate * 0.12

  // A real attack arrives in what was initially a silent analysis window.
  const bass = tone(hz(23), rate, string)
  for (let delay = ms; delay <= 200; delay += ms) {
    input = bass.subarray(0, rate * delay / 1000)
    tick()
    if (reading) {
      assert.equal(reading.note, 'B0')
      assert.ok(Math.abs(reading.cents) < 1)
      console.log(`First B0 reading after ${delay} ms`)
      break
    }
  }
  assert.ok(reading)
  input = tone(440, rate)
  tick()
  assert.equal(reading.note, 'A4')
  assert.ok(Math.abs(reading.levelDb + 9.03) < 0.1)
  assert.ok(reading.clarity > 0.99)
  assert.equal(tuner.setReference(400), true)
  assert.equal(tuner.setReference(480), true)
  assert.equal(tuner.setReference(442), true)
  for (const bad of [399, 481, NaN, Infinity]) assert.equal(tuner.setReference(bad), false)
  tick()
  assert.ok(Math.abs(reading.cents - cents(440, 442)) < 0.1)
  assert.equal(tuner.setReference(440), true)

  let phase = 0
  const pluck = Float32Array.from({ length: rate * 1.2 }, (_, i) => {
    const time = i / rate
    phase += hz(45 + 0.15 * Math.max(0, 1 - time)) / rate
    return 0.6 * Math.exp(-2 * time) * string(phase)
  })
  let previous = Infinity
  for (let end = length; end <= pluck.length; end += rate * ms / 1000) {
    input = pluck.subarray(end - length, end)
    tick()
    assert.equal(reading?.note, 'A2')
    assert.ok(reading.cents <= previous + 0.4)
    assert.ok(Math.abs(reading.cents - 15 * Math.max(0, 1 - end / rate)) < 2.5)
    previous = reading.cents
  }
  assert.ok(Math.abs(previous) < 1)
  input = tone(440, rate)
  input.fill(0, length - rate * 0.02)
  tick()
  assert.equal(reading, null)
  input = new Float32Array(length)
  tick()
  assert.equal(reading, null)
  doc.hidden = true
  doc.dispatchEvent(new Event('visibilitychange'))
  assert.equal(tick, null)
  assert.equal(connections.size, 0)
  doc.hidden = false
  doc.dispatchEvent(new Event('visibilitychange'))
  assert.equal(connections.size, 1)
  tuner.close()
  tuner.close()
  doc.dispatchEvent(new Event('visibilitychange'))
  assert.equal(tick, null)
  assert.equal(connections.size, 0)
})
