import assert from 'node:assert/strict'
import test from 'node:test'
import { createBridge } from './companion-worker.js'
import { PlayedStream } from './played-stream.js'
import { liveSides } from './live-sides.js'
import { CLOCK } from './plugin-clock.js'

test('the bridge adds stereo to the right stage only, before notes and the final clock rows', () => {
  const messages = []
  let socket
  const bridge = createBridge(() => {}, class {
    constructor() { socket = this }
    readyState = 1
    send(data) { messages.push(data) }
  })
  const port = { postMessage(data) { this.onmessage({ data }) } }
  bridge({ id: 1, url: 'memory' })
  bridge({ id: 1, chain: [9, 10], port })
  const input = { postMessage: (data) => port.postMessage(data) }
  const clock = {
    paces: [{ beat: 0, second: 0, bpm: 120, rise: 0 }],
    bars: [{ beat: 0, second: 0, beats: 4 }],
  }
  const stream = new PlayedStream({ clock, port: input, rate: 8000, lead: 2, bpm: 120, beatsPerBar: 4, held: [], lanes: [[], []] })
  const engine = {
    x: { bl_outlet: () => true },
    outlet(number, left, right) { left.fill(number); right.fill(-number) },
  }
  liveSides()(engine, stream, [{ track: 1 }, { track: 2 }])
  stream.note(65, 0.5, true)
  stream.pull(new Float32Array(4), new Float32Array(4), 1024)
  stream.after()
  const first = new DataView(messages[0])
  assert.equal(first.getUint32(0, true), 5)
  assert.equal(first.getFloat64(16, true), 1024)
  assert.equal(first.getFloat32(80, true), 18)
  assert.equal(first.getUint32(116, true), 65)
  const reply = messages[0].slice(0, 80)
  new DataView(reply).setUint32(44, 0, true)
  socket.onmessage({ data: reply })
  const next = new DataView(messages[1])
  assert.equal(next.getUint32(8, true), 10)
  assert.equal(next.getUint32(44, true), 0)
  assert.equal(next.getFloat32(96, true), -19)
  for (const block of [first, next]) {
    assert.equal(block.getUint32(40, true), 4)
    assert.equal(block.getUint32(block.byteLength - 12, true), CLOCK + 3)
  }
})
