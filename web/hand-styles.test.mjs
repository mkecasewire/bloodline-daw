import assert from 'node:assert/strict'
import test from 'node:test'
import { createHandStyles } from './hand-styles.js'

test('a style goes out before the first key, once while one plays on, and again after a rest', () => {
  let time = 0
  let text = '{"channel":3,"keys":[24],"held":false,"moves":[129,9]}'
  const sent = []
  const ends = []
  const styles = createHandStyles({ read: () => text, playing: () => false, key: (...note) => sent.push(note), moves: (...move) => sent.push(move), now: () => time, later: (f) => ends.push(f) })
  styles.before(1)
  assert.equal(styles.place(1, 60, true), 60 + 3 * 1024)
  assert.deepEqual(sent.splice(0), [[1, [129 + 1536, 9]], [1, 24 + 3 * 1024, 1, true]])
  ends.pop()()
  assert.deepEqual(sent.splice(0), [[1, 24 + 3 * 1024, 0, false]])
  time = 500
  styles.before(1)
  assert.equal(sent.length, 0)
  time = 2000
  styles.before(1)
  assert.equal(sent.splice(0).length, 2)
  // A key ends where it began, also when the style is another one by then.
  text = '{"channel":0,"keys":[26],"held":true,"moves":[]}'
  styles.before(1)
  assert.equal(styles.place(1, 60, false), 60 + 3 * 1024)
  assert.deepEqual(sent.splice(0), [[1, 26, 1, true]])
  text = ''
  styles.before(1)
  assert.deepEqual(sent, [[1, 26, 0, false]])
  assert.equal(styles.place(1, 61, true), 61)
})
