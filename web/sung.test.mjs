import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sungLetters, sungPart } from './sung.js'

const words = [{ at: 0, from: 1 }, { at: 6, from: 2 }, { at: 12, from: 3 }]

test('the words of a line are sung one after the other, also over two rows', () => {
  const parts = (time) => {
    const sung = sungLetters('Paper boats sail', words, time)
    const first = sungPart('Paper boats', sung, 0)
    return [first.part, sungPart('sail', sung, first.next).part]
  }
  assert.deepEqual(parts(0.5), ['', ''])
  assert.deepEqual(parts(1), ['Paper', ''])
  assert.deepEqual(parts(2.9), ['Paper boats', ''])
  assert.deepEqual(parts(3), ['Paper boats', 'sail'])
  assert.ok(sungLetters('No times', undefined, 0).every(Boolean))
})
