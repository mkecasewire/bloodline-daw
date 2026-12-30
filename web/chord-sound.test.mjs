import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createChordSound, unpackChord } from './chord-sound.js'

const pack = (keys) => keys.reduceRight((sum, key) => sum * 128 + key, 0)

test('the keys of a chord survive as one number', () => {
  for (const keys of [[36, 60, 64, 67], [47, 55, 57, 60, 62, 65, 66], [40]]) assert.deepEqual(unpackChord(pack(keys)), keys)
  for (const none of [0, -1, NaN]) assert.deepEqual(unpackChord(none), [])
})

test('a chord plays every key, never too loud, and ends the one before', () => {
  const tones = []
  const levels = []
  const ctx = {
    currentTime: 2,
    destination: {},
    createGain() {
      const events = []
      const gain = Object.fromEntries(['setValueAtTime', 'linearRampToValueAtTime', 'setTargetAtTime', 'cancelScheduledValues'].map((name) => [name, (...args) => events.push([name, ...args])]))
      const node = { events, gain, connect(to) { this.to = to }, disconnect() { this.to = null } }
      levels.push(node)
      return node
    },
    createOscillator() {
      const tone = { frequency: {}, connect(to) { this.to = to }, start(at) { this.from = at }, stop(at) { this.end = at } }
      tones.push(tone)
      return tone
    },
  }
  const play = createChordSound(() => ctx)
  play(pack([45, 57, 60, 64]))
  assert.deepEqual(tones.map((x) => Math.round(x.frequency.value)), [110, 220, 262, 330])
  assert.ok(tones.every((x) => x.end > x.from && x.to === levels[0]))
  const peak = levels[0].events.find(([name]) => name === 'linearRampToValueAtTime')[1]
  assert.ok(peak * tones.length <= 1)
  play(pack([36, 60, 64, 67]))
  assert.deepEqual(levels[0].events.at(-1).slice(0, 2), ['setTargetAtTime', 0])
  tones[3].onended()
  assert.equal(levels[0].to, null)
  play(0)
  assert.equal(tones.length, 8)
})
