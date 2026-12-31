import assert from 'node:assert/strict'
import test from 'node:test'
import { report, table } from '../speed.mjs'

const options = { dist: 'new', compare: 'old' }

test('five comparisons with the same build stay quiet through pauses and drift', async () => {
  for (let offset = 0; offset < 5; offset++) {
    const calls = []
    const engine = (dir, add) => {
      calls.push(dir)
      add('block', [7, 8, 6, 7, 100][(calls.length + offset) % 5], 100)
      add('steady', 7, 100)
    }
    const { rows, errors } = await report({ dist: 'same', compare: 'same' }, { engine })
    assert.equal(calls.length, 10)
    assert.deepEqual(errors, [])
    assert.deepEqual(rows, [])
    assert.doesNotMatch(table(rows, true), /engine|block|steady/)
  }
})

test('the deliberately slower build is named, the unchanged line is not', async () => {
  const calls = []
  const app = (dir, add) => {
    calls.push(dir)
    add('open', 300, 1000)
    add('frame', dir === 'new' ? 18 : 12, 16)
  }
  const { rows, errors } = await report(options, { app })
  assert.deepEqual(calls, ['old', 'new', 'new', 'old', 'old', 'new', 'new', 'old', 'old', 'new'])
  assert.deepEqual(errors, [])
  assert.deepEqual(rows.map(row => row.name), ['frame'])
  assert.match(table(rows, true), /frame +12.00 ms +18.00 ms +50.0%/)
})

test('a failed tool is named and later rows are sorted by share of aim', async () => {
  const fail = async () => { throw Error('file missing') }
  const app = (_, add) => {
    add('open', 500, 1000)
    add('click', 80, 100)
    add('frame', 20, 16)
  }
  const tools = { fail, app }
  const { rows, errors } = await report({ dist: 'new' }, tools)
  assert.deepEqual(errors, ['fail (new): file missing'])
  assert.deepEqual(rows.map(row => row.name), ['frame', 'click', 'open'])
  assert.match(table(rows), /125.0%/)
  assert.deepEqual((await report({ dist: 'new', only: 'app' }, tools)).errors, [])
  await assert.rejects(report({ only: 'bad' }, tools), /--only/)
})
