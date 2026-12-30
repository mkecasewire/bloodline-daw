import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { instantiate, lend, pull } from './wasm.js'
import { MAX_REF_SECONDS, matchGains, measureReference } from './match.js'

const RATE = 48000
const SECONDS = 2
const FRAMES = RATE * SECONDS
const referenceWasm = readFileSync(new URL('../dist/reference.wasm', import.meta.url))
const referenceModule = new WebAssembly.Module(referenceWasm)

function refInstance() {
  return instantiate(referenceModule)
}

/** Two-band stereo test mix: dull (strong bass, soft treble) or bright (soft bass, strong treble). */
function toneMix(bright) {
  const left = new Float32Array(FRAMES)
  const right = new Float32Array(FRAMES)
  const bassAmp = bright ? 0.08 : 0.35
  const midAmp = 0.15
  const trebleAmp = bright ? 0.35 : 0.08
  for (let i = 0; i < FRAMES; i++) {
    const t = i / RATE
    const s =
      bassAmp * Math.sin(2 * Math.PI * 80 * t) +
      midAmp * Math.sin(2 * Math.PI * 400 * t) +
      trebleAmp * Math.sin(2 * Math.PI * 10000 * t)
    left[i] = s
    right[i] = s
  }
  return [left, right]
}

function runSuggest(x, left, right, goal, goalValues, amount) {
  const h = x.reference_suggest_open(RATE, left.length)
  assert.ok(h)
  try {
    assert.ok(lend(x, [left, right], (...slices) => x.reference_suggest_feed(h, ...slices)))
    assert.ok(lend(x, [Float64Array.from(goalValues)], (ptr, len) => x.reference_suggest_run(h, goal, ptr, len, amount)))
    const report = pull(x, Float64Array, (ptr, len) => x.reference_suggest_report(h, ptr, len))
    assert.equal(report.length, 21)
    return report
  } finally {
    assert.ok(x.reference_suggest_close(h))
  }
}

test('reference.wasm has zero imports and refuses bad inputs without trapping', () => {
  const module = new WebAssembly.Module(referenceWasm)
  assert.deepEqual(WebAssembly.Module.imports(module), [])
  const x = refInstance()
  assert.equal(x.reference_measure_open(0), 0n)
  assert.equal(x.reference_suggest_open(0, 100), 0n)
  assert.equal(x.reference_suggest_open(RATE, 0), 0n)
  assert.equal(x.reference_measure_close(99999n), 0)
  assert.equal(x.reference_suggest_close(99999n), 0)
})

test('dull and bright test mixes produce opposite EQ suggestions against Balanced', () => {
  const x = refInstance()
  const dull = toneMix(false)
  const bright = toneMix(true)
  const dullReport = runSuggest(x, dull[0], dull[1], 1, [], 100)
  const brightReport = runSuggest(x, bright[0], bright[1], 1, [], 100)
  // Report: [enabled, eq0(bass), eq1(lowMid), eq2(highMid), eq3(treble), ...]
  assert.equal(dullReport[0], 1)
  assert.equal(brightReport[0], 1)
  // Dull mix needs less bass and more treble than bright mix.
  assert.ok(dullReport[4] > brightReport[4], `expected dull treble ${dullReport[4]} > bright treble ${brightReport[4]}`)
  assert.ok(dullReport[1] < brightReport[1], `expected dull bass ${dullReport[1]} < bright bass ${brightReport[1]}`)
})

test('built-in goals work without a file and equal-loudness gains never boost', () => {
  const x = refInstance()
  const [left, right] = toneMix(false)
  for (const goal of [0, 1, 2, 3]) {
    const report = runSuggest(x, left, right, goal, [], 75)
    assert.equal(report.length, 21)
    assert.equal(report[0], 1)
    const [b, a] = matchGains(report)
    assert.ok(b > 0 && b <= 1)
    assert.ok(a > 0 && a <= 1)
  }
})

test('measureReference measures valid audio and refuses silent or too-long files', () => {
  const x = refInstance()
  const [left, right] = toneMix(true)
  const profile = measureReference(x, RATE, left, right)
  assert.equal(profile.length, 9)
  assert.equal(profile[8], 1)
  // Silent file is refused with a plain-English reason.
  const silence = new Float32Array(FRAMES)
  assert.throws(() => measureReference(x, RATE, silence, silence), /silent/i)
  // Empty / mismatched file is refused.
  assert.throws(() => measureReference(x, RATE, new Float32Array(0)), /could not be read/i)
  // Too-long file (> 20 minutes) is refused.
  const tooLong = { length: (MAX_REF_SECONDS + 60) * RATE }
  assert.throws(() => measureReference(x, RATE, tooLong, tooLong), /too long/i)
})
