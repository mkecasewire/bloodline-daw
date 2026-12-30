import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compare, db } from './sound_check.mjs'

const stereo = (left, right = left) => [Float32Array.from(left), Float32Array.from(right)]

test('identical samples match bit for bit, including the sign of zero', () => {
  const mix = stereo([-0.5, 1, 0], [1, 0, -1])
  assert.deepEqual(compare(mix, structuredClone(mix)), {
    equal: true, first: null, invalid: null, peak: 0, mean: 0, rms: 0, length: 0,
  })
  assert.equal(compare(stereo([-0]), stereo([0])).equal, false)
})

test('one changed value in the right channel contributes once to both averages', () => {
  const a = stereo([0, 0], [1, 0])
  const b = stereo([0, 0], [1, 0.5])
  assert.deepEqual(compare(a, b), {
    equal: false, first: 1, invalid: null, peak: 0.5, mean: 0.125, rms: 0.25, length: 0,
  })
  assert.ok(Math.abs(db(0.5) + 6.0206) < 0.00001)
})

test('a one-frame delay is reported at the original onset', () => {
  const diff = compare(stereo([0, 1, 0]), stereo([0, 0, 1]))
  assert.equal(diff.first, 1)
  assert.equal(diff.peak, 1)
  assert.equal(diff.mean, 2 / 3)
})

test('a 0.1 dB gain change is measured as an absolute residual in dBFS', () => {
  const gain = 10 ** (0.1 / 20)
  const diff = compare(stereo([1, -1]), stereo([gain, -gain]))
  assert.equal(diff.first, 0)
  assert.ok(Math.abs(db(diff.peak) - 20 * Math.log10(gain - 1)) < 0.0001)
  assert.equal(diff.rms, diff.peak)
})

test('non-finite values fail even when present in both versions or past the shorter mix', () => {
  for (const bad of [NaN, Infinity, -Infinity]) {
    const mix = stereo([0, 0], [0, bad])
    for (const other of [mix, stereo([0]), stereo([0, 0])]) {
      const diff = compare(mix, other)
      assert.equal(diff.equal, false)
      assert.equal(diff.invalid, 1)
    }
  }
})

test('a missing tail is compared with silence and its signed length is reported', () => {
  const short = stereo([1])
  const long = stereo([1, 0, -0.75])
  const diff = compare(short, long)
  assert.equal(diff.length, 2)
  assert.equal(diff.first, 1)
  assert.equal(diff.peak, 0.75)
  assert.equal(diff.mean, 0.25)
  assert.equal(compare(long, short).length, -2)
  assert.equal(compare(short, stereo([1, 0])).equal, false)
})

test('silence has zero residual and no finite dB floor', () => {
  for (const mix of [stereo([]), stereo([0, 0])]) {
    const diff = compare(mix, mix)
    assert.equal(diff.equal, true)
    assert.equal(db(diff.rms), -Infinity)
    assert.equal(db(diff.mean), -Infinity)
  }
})
