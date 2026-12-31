import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createGapLog, createLoad } from './load.js'

/** Seconds, from 1, after which it said it was too busy. A block takes `cost(second)` milliseconds. */
function busySeconds(cost, seconds = 5) {
  // Starts between two ticks, as a real clock does.
  let time = 0.37
  const load = createLoad(48000, () => Math.floor(time))
  const found = []
  for (let block = 0; block < seconds * 375; block++) {
    const second = Math.floor(block / 375) + 1
    // The gap before the next block.
    if (load.overloaded(() => (time += cost(second)), 128)) found.push(second)
    time += Math.max(0, 128 / 48 - cost(second))
  }
  return found
}

test('a second is too busy above 85% of the time, though the clock counts whole milliseconds', () => {
  const block = 128 / 48
  assert.deepEqual(busySeconds(() => 0), [])
  assert.deepEqual(busySeconds(() => 0.8 * block), [])
  assert.deepEqual(busySeconds(() => 0.9 * block), [1, 2, 3, 4, 5])
  assert.deepEqual(busySeconds(() => 3 * block), [1, 2, 3, 4, 5])
  assert.deepEqual(busySeconds((second) => (second === 3 ? 1.2 : 0.4) * block), [3])
})

test('a clock that is set back and a reset do not count', () => {
  let time = 1e6
  const load = createLoad(1000, () => time)
  assert.equal(load.overloaded(() => (time -= 5e5), 500), false)
  assert.equal(load.overloaded(() => (time += 500), 500), false)
  load.overloaded(() => (time += 999), 999)
  load.reset()
  assert.equal(load.overloaded(() => (time += 1), 1000), false)
})

test('the load panel reads the same timed second and only counts gaps the device reported', () => {
  let time = 0
  const load = createLoad(48000, () => time)
  assert.equal(load.last, -1)
  assert.equal(load.overloaded(() => { time += 900 }, 48000), true)
  assert.equal(load.last, 0.9)
  const gaps = createGapLog()
  const context = { playbackStats: { underrunEvents: 7 } }
  gaps.begin(context)
  context.playbackStats.underrunEvents += 2
  assert.deepEqual([...gaps.read(context, null, 0.9)].slice(1), [2, -1, -1, -1])
  for (let n = 1; n <= 4; n++) {
    context.playbackStats.underrunEvents++
    gaps.read(context, n, 0.5)
  }
  assert.deepEqual([...gaps.read(context, 5, 0.5)], [0.5, 6, 4, 3, 2])
  gaps.begin(context)
  assert.deepEqual([...gaps.current], [-1, 0, -1, -1, -1])
  gaps.begin({})
  assert.equal(gaps.read({}, 4, 0.9)[1], -1)
  load.reset()
  assert.equal(load.last, -1)
})
