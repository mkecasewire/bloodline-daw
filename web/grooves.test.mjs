import assert from 'node:assert/strict'
import { test } from 'node:test'
import { playHats, savedGrooves } from './grooves.js'

test('the feel kept in one song is there in a fresh page and can be replaced by name', () => {
  const data = new Map()
  const storage = { getItem: key => data.get(key), setItem: (key, item) => data.set(key, item) }
  const groove = { name: 'Small hours', beats: 3, steps: 2, hits: [{ beat: 0.53, strength: 0.8 }] }
  savedGrooves(storage).keep(groove)
  assert.deepEqual(savedGrooves(storage).list(), [groove])
  savedGrooves(storage).keep({ ...groove, beats: 7 })
  assert.deepEqual(savedGrooves(storage).list(), [{ ...groove, beats: 7 }])
})

test('the hi-hat plays one sound with the chosen timing and accents and stops on request', () => {
  const hits = []
  const ctx = {
    sampleRate: 48000, currentTime: 0,
    createBuffer: (_, size) => ({ getChannelData: () => new Float32Array(size) }),
    createGain: () => ({ gain: {}, connect() {} }),
    createBufferSource() {
      const source = { connect(node) { this.level = node.gain.value }, start(time) { this.time = time }, stop() { this.done = true } }
      hits.push(source)
      return source
    },
  }
  const stop = playHats(ctx, [{ beat: 0, strength: 1 }, { beat: 0.3, strength: 0.5 }])
  assert.equal(hits[0].buffer, hits[1].buffer)
  assert.equal(hits[1].time - hits[0].time, 0.3)
  assert.deepEqual(hits.map(x => x.level), [1, 0.5])
  stop()
  assert.ok(hits.every(x => x.done))
})
