import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createScrub } from './scrub.js'

function setup() {
  const sounds = [], reads = []
  const rate = 8000
  const plan = new Float64Array([
    2, 120, 4, 0, 0, 0, 4, 0.5, 3, 0, 0, 0, 0, 1, 1, 2, 0, 0, 0, 0,
    7, 0.5, 0, 1, 1, 3, 8, 0.5, 0, 1, 0, 0, 9, 0.25, 0, 1, 0, 3,
    1, 31, 1, 2, 1, 0.5, 0, 0, 1,
    2, 32, 1, 0, 2, 1, 0, 0, 1,
  ])
  const store = {
    sampleInfo: () => ({ rate }),
    sampleRange(id, at, n) {
      reads.push([id, at, n])
      return { rate, channels: [Float32Array.from({ length: n }, (_, i) => id === 31 ? (at + i) / 20000 : 0.5)] }
    },
  }
  const ctx = {
    currentTime: 0, sampleRate: rate,
    createBuffer(_, n) {
      return { channels: [], duration: n / rate, copyToChannel(data, i) { this.channels[i] = data } }
    },
    createGain() {
      const events = []
      const gain = { events }
      for (const fn of ['cancelScheduledValues', 'setValueAtTime', 'linearRampToValueAtTime']) gain[fn] = (...args) => events.push([fn, ...args])
      return { gain, connect() {}, disconnect() {} }
    },
    createBufferSource() {
      const source = {
        connect(node) { this.events = node.gain.events }, disconnect() {},
        start(at) { this.startAt = at }, stop(at) { this.stopAt = at },
      }
      sounds.push(source)
      return source
    },
  }
  const player = createScrub({ context: () => ctx, readPlan: () => plan, store, recording: () => ctx.recording, report: assert.fail })
  return { ctx, sounds, reads, store, plan, request: player.request }
}

test('both directions give the same piece, respecting the clip, track, group and main gains', async () => {
  const { ctx, sounds, reads, request } = setup()
  request(13690, 8)
  request(13694, 1)
  request(13695, 2)
  for (const at of [1.2, 1.5, 1.8, 1.5]) {
    ctx.currentTime += 0.02
    await request(13691, at)
  }
  assert.deepEqual(sounds[1].buffer.channels, sounds[3].buffer.channels)
  assert.deepEqual(reads[1], [31, 19600, 802])
  assert.equal(reads.length, 4)
  const data = sounds[1].buffer.channels[0]
  assert.equal(data[400], 0.0625)
  assert.ok(Math.abs(data.at(-1) - data[Math.round(sounds[1].loopStart * ctx.sampleRate)]) < 0.0001)
  // A new source fades up for the same time that the old source fades out.
  assert.equal(sounds[0].stopAt, sounds[1].events[1][2])
  assert.equal(sounds[0].events.at(-1)[1], 0)
  assert.equal(sounds[1].events[0][1], 0)
  ctx.currentTime += 0.004
  request(13692)
  assert.equal(sounds[3].events.at(-1)[1], 0)
  assert.equal(sounds[3].stopAt, ctx.currentTime + 0.008)
})

test('a key plays both tracks once, with a soft end, and cannot start while recording', async () => {
  const { ctx, sounds, request } = setup()
  await request(13693, 1.5)
  assert.equal(sounds[0].loop, false)
  assert.equal(sounds[0].buffer.channels[0][400], 0.125)
  assert.deepEqual(sounds[0].events.at(-1), ['linearRampToValueAtTime', 0, 0.1])
  ctx.recording = true
  await request(13693, 1.6)
  assert.equal(sounds.length, 1)
})

test('releasing while storage is still reading cannot restart the loop', async () => {
  const { request, sounds, store } = setup()
  let start, finish
  const started = new Promise(resolve => { start = resolve })
  const read = new Promise(resolve => { finish = resolve })
  store.sampleRange = () => { start(); return read }
  request(13690, 8)
  const moving = request(13691, 1.5)
  await started
  request(13692)
  finish({ rate: 8000, channels: [new Float32Array(802).fill(1)] })
  await moving
  assert.equal(sounds.length, 0)
})

test('Shift hears only the chosen crossfade row both at its middle and at the join', async () => {
  const { plan, request, reads } = setup()
  plan.set([
    1, 31, 1, 2, 1.05, 1, 0, -0.1, 1,
    1, 32, 1.95, 0, 1.05, 1, -0.1, 0, 1,
  ], plan.length - 18)
  for (const [start, end, middle, id] of [[1, 2.05, 1.5, 31], [1.95, 3, 2.5, 32]]) {
    request(13690, 8)
    request(13694, start)
    request(13695, end)
    await request(13691, middle)
    await request(13691, 2)
    request(13692)
    assert.deepEqual(reads.splice(0).map(row => row[0]), [id, id])
  }
})
