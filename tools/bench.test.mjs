import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compare, measure, plan } from './bench.mjs'
import { repeated } from './speed_history.mjs'

const run = (...values) => values.map((ms) => ({ ms }))
const reference = run(1, 0.99, 1.02, 0.98, 1.01)

test('the comparison ignores identical values, random jitter and a single stall', () => {
  assert.deepEqual(compare(reference, reference), [])
  assert.deepEqual(compare(reference, run(1.04, 0.98, 0.96, 1.02, 1)), [])
  assert.deepEqual(compare(reference, run(1.05, 1.04, 7, 1.03, 1.02)), [])
  assert.deepEqual(compare(reference, run(1.04, 1.62, 1.2, 1.08, 1.9)), [])
  // A noisy tail must not appear to improve just because the fast build has less room to vary.
  assert.deepEqual(compare(run(1437, 9, 51, 97, 8), run(8.9, 7.3, 7.2, 2.4, 4.1)), [])
})

test('a repeated 15% slowdown is reported without failing the job', () => {
  const [result] = compare(reference, run(1.15, 1.14, 1.17, 1.13, 1.16))
  assert.ok(Math.abs(result.change - 0.15) < 0.01)
  assert.equal(result.failed, false)
  assert.ok(result.change > result.noise)
})

test('only a large repeated loss fails, improvements are reported too', () => {
  assert.equal(compare(reference, run(1.32, 1.31, 1.34, 1.3, 1.35))[0].failed, true)
  assert.equal(compare(reference, run(1.32, 1.31, 1.34, 1.3, 1.12))[0].failed, false)
  const [faster] = compare(reference, run(0.7, 0.69, 0.72, 0.68, 0.71))
  assert.ok(faster.change < -0.25)
  assert.equal(faster.failed, false)
})

test('builds run in pairs and alternate first place', () => {
  const order = []
  const sample = (tag) => () => order.push(tag)
  const { runs, references } = measure(sample('pr'), sample('main'))
  assert.equal(runs.length, references.length)
  assert.ok(runs.length >= 3)
  assert.deepEqual(order.slice(0, 4), ['main', 'pr', 'pr', 'main'])
})

test('full plan requests use the appropriate calling convention for each app', () => {
  for (const version of [1, 2]) {
    const memory = { buffer: new ArrayBuffer(64) }
    function read(handle, ptr, length) {
      assert.equal(handle, 1n)
      if (length) new Float64Array(memory.buffer, ptr, length).set([version, 120])
      return 2
    }
    const app_plan = version === 1 ? read : (h, material, p, n) => {
      assert.equal(material, 0)
      return read(h, p, n)
    }
    const app = { app_plan, memory, blood_alloc: () => 8, blood_free() {} }
    assert.deepEqual([...plan(app, 1n)], [version, 120])
  }
})

test('history bisects fixed sizes and repeated timing jumps, leaving noisy differences unconfirmed', () => {
  assert.ok(repeated([{ 'app.wasm (bytes)': 10 }], [{ 'app.wasm (bytes)': 12 }], 'app.wasm (bytes)'))
  assert.ok(repeated(run(10, 10, 10), run(12, 12, 12), 'ms'))
  assert.ok(!repeated(run(10), run(12), 'ms'))
  assert.ok(!repeated(run(10, 10, 10), run(8, 12, 30), 'ms'))
  assert.ok(!repeated(run(10, 0, 10), run(12, 12, 12), 'ms'))
})
