import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HeardInputs } from './heard-inputs.js'

/** An engine that takes an input for two more blocks after it was turned off, as a fade does. */
function fakeEngine() {
  const log = []
  const fading = new Map()
  return {
    log,
    x: { bl_hear: (_, number, track) => (log.push([number, track]), fading.set(number, track ? Infinity : 2), true) },
    hear(number, left, right) {
      if (!fading.get(number)) return false
      fading.set(number, fading.get(number) - 1)
      log.push(`${number}:${left[0]}/${right[0]}`)
      return true
    },
  }
}

const block = Array.from({ length: 4 }, (_, i) => Float32Array.of(i + 1))
const a = { track: 7, left: 0, right: 0 }
const b = { track: 8, left: 2, right: 3 }

test('two inputs are heard at once, and one that stays is not touched when the other changes', () => {
  const engine = fakeEngine()
  const heard = new HeardInputs(engine)
  heard.give(block)
  assert.equal(heard.on, false)
  heard.set([a, b])
  heard.give(block)
  assert.deepEqual(engine.log.splice(0), [[0, 7], [1, 8], '0:1/1', '1:3/4'])
  heard.set([{ ...a, left: 1, right: 1 }, b])
  // The old one fades out under its own number while the new one comes in.
  assert.deepEqual(engine.log.splice(0), [[0, 0], [2, 7]])
  for (let i = 0; i < 3; i++) heard.give(block)
  assert.deepEqual(engine.log.splice(0), ['0:1/1', '1:3/4', '2:2/2', '0:1/1', '1:3/4', '2:2/2', '1:3/4', '2:2/2'])
  heard.set([])
  assert.equal(heard.on, false)
  for (let i = 0; i < 3; i++) heard.give(block)
  heard.set([a])
  assert.deepEqual(engine.log.at(-1), [0, 7])
})

test('an input that has gone is silent, and channels it does not have are left out', () => {
  const engine = fakeEngine()
  const heard = new HeardInputs(engine)
  heard.set([{ track: 7, left: 9, right: 9 }, b])
  engine.log.length = 0
  heard.give([])
  heard.give(undefined)
  heard.give(block)
  assert.deepEqual(engine.log, ['1:3/4'])
})
