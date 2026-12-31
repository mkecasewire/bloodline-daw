import assert from 'node:assert/strict'
import test from 'node:test'
import { jumps, spread, summary } from './speed_history.mjs'

test('spread picks count evenly spaced items including first and last', () => {
  const items = Array.from({ length: 19 }, (_, i) => `c${i}`)
  const picked = spread(items, 5)
  assert.equal(picked.length, 5)
  assert.equal(picked[0], 'c0')
  assert.equal(picked[picked.length - 1], 'c18')
  const indices = picked.map(id => Number(id.slice(1)))
  for (let i = 1; i < indices.length; i++) {
    assert.ok(indices[i] > indices[i - 1], `expected strictly increasing: ${indices}`)
  }
  assert.deepEqual(picked, ['c0', 'c5', 'c9', 'c14', 'c18'])
})

test('spread returns all items when count >= length', () => {
  const items = ['a', 'b', 'c']
  assert.deepEqual(spread(items, 3), items)
  assert.deepEqual(spread(items, 10), items)
})

test('summary computes median for odd and even runs and preserves key order', () => {
  const odd = summary([
    { first: 10, second: 300, third: 2 },
    { first: 30, second: 100, third: 2 },
    { first: 20, second: 200, third: 4 },
  ])
  assert.deepEqual(Object.keys(odd), ['first', 'second', 'third'])
  assert.deepEqual(odd, { first: 20, second: 200, third: 2 })

  const even = summary([
    { a: 1, b: 40 },
    { a: 4, b: 10 },
    { a: 2, b: 30 },
    { a: 10, b: 20 },
  ])
  assert.deepEqual(Object.keys(even), ['a', 'b'])
  assert.deepEqual(even, { a: 3, b: 25 })
})

test('summary drops metrics that are missing or non-finite in any run', () => {
  const result = summary([
    { kept: 5, missingLater: 1, nanValue: 2, infValue: 3, nullValue: 4 },
    { kept: 9, nanValue: Number.NaN, infValue: Number.POSITIVE_INFINITY, nullValue: null },
  ])
  assert.deepEqual(Object.keys(result), ['kept'])
  assert.deepEqual(result, { kept: 7 })
})

test('jumps flags only increases strictly above 10 percent', () => {
  const before = {
    exactlyTen: 100,
    overTen: 100,
    smaller: 100,
    improved: 100,
    zeroBefore: 0,
    missingAfter: 50,
  }
  const after = {
    exactlyTen: 110,
    overTen: 110.01,
    smaller: 105,
    improved: 80,
    zeroBefore: 200,
  }
  assert.deepEqual(jumps(before, after), ['overTen'])
})
