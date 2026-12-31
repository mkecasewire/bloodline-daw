import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lampsOf, lampValue, outputOf, padGrid, taughtGrid } from './pads.js'

const at = (pads, number, channel = 0) => {
  const { row, col } = pads.find((p) => p.number === number && p.channel === channel)
  return [row, col]
}
const corners = (low, high) => padGrid({ channel: 0, number: low }, { channel: 0, number: high })

test('the layouts of known boxes', () => {
  // The lowest left, the highest right, how many, and a pad with its place.
  for (const [low, high, count, pad, place] of [
    [11, 88, 64, 81, [0, 0]], [0, 63, 64, 57, [0, 1]], [112, 7, 64, 17, [1, 1]], [102, 69, 64, 70, [1, 0]],
    [0, 39, 40, 8, [3, 0]], [36, 51, 16, 40, [2, 0]], [36, 43, 8, 40, [0, 0]],
  ]) {
    const pads = corners(low, high)
    assert.equal(pads.length, count)
    assert.deepEqual(at(pads, pad), place)
  }
  const apc = padGrid({ channel: 0, number: 0x39 }, { channel: 7, number: 0x35 })
  assert.equal(apc.length, 40)
  assert.deepEqual([at(apc, 0x35, 0), at(apc, 0x39, 7)], [[0, 0], [4, 7]])
  assert.equal(corners(36, 39), null)
})

test('names of boxes', () => {
  assert.equal(lampsOf('APC MINI MK2').channel, 6)
  assert.deepEqual(['Launchpad Mini', 'LPMiniMK3 MIDI In', 'APC40 mkII', 'Akai APC40', 'Something'].map((name) => lampsOf(name).values[3]), [60, 21, 21, 1, 127])
  const input = { name: 'LPX MIDI In' }
  assert.equal(outputOf(input, [input], [{ name: 'LPX DAW Out' }, { name: 'LPX MIDI Out' }])?.name, 'LPX MIDI Out')
  assert.equal(outputOf(input, [input], [{ name: 'LPX MIDI Out', state: 'disconnected' }]), null)
})

test('reject a folded grid and reserve the bright colours for performance', () => {
  assert.equal(taughtGrid([0, 7, 14, 7].map(number => ({ channel: 0, number }))), null)
  const box = lampsOf('Launchpad X')
  assert.deepEqual([0, 1, 2, 3, 4].map(state => lampValue(box, state, 6)), [0, 49, 13, 21, 5])
  assert.equal(lampValue(lampsOf('Plain'), 1, 6), 1)
})
