import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fault, nextKey, withMarked } from './playing-styles.js'

const style = (name, ...sends) => ({ id: 0, name, sends, held: false })

test('marked key switches come in once', () => {
  const long = style('Long', { Controller: { number: 1, value: 2 } }, { Key: { key: 24 } })
  assert.deepEqual(withMarked([long], [style('Legato', { Key: { key: 24 } }), style('Short', { Key: { key: 26 } })]).map((x) => x.name), ['Long', 'Short'])
  assert.equal(withMarked([], Array.from({ length: 128 }, (_, key) => style('x', { Key: { key } }))).length, 64)
})

test('a list says which number it lacks', () => {
  assert.equal(fault([style('Long', { Key: { key: 0 } }), style('', { Channel: { number: 16 } })]), '')
  assert.equal(fault([style('Long'), style('', { Program: { number: 0 } })]), '“Style 2” needs a number from 1 to 128 for its program.')
  assert.equal(fault([style('Long', { Controller: { number: 3, value: NaN } })]), '“Long” needs a number from 0 to 127 for its controller.')
  assert.equal(fault([style('Long', { Channel: { number: 1 } }, { Channel: { number: 2 } })]), '“Long” can have only one channel.')
})

test('a new style starts with a key of its own', () => {
  assert.equal(nextKey([]), 24)
  assert.equal(nextKey([style('Long', { Key: { key: 30 } }), style('Short', { Program: { number: 3 } }, { Key: { key: NaN } })]), 31)
  assert.equal(nextKey([style('Long', { Key: { key: 127 } })]), 127)
})
