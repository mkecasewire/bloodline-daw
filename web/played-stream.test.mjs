import assert from 'node:assert/strict'
import test from 'node:test'
import { createBridge } from './companion-worker.js'
import { BEND, MODULATION, PlayedStream } from './played-stream.js'

const BLOCK = 128
const RATE = 48000

/** A stream whose plugin plays the sum of its keys' velocities, and answers when `answer` is called. */
function rig(lead = 2, held = []) {
  const asked = []
  const keys = new Map()
  const port = { postMessage: (message) => asked.push(message), close: () => (port.closed = true) }
  const stream = new PlayedStream({ port, rate: RATE, lead, bpm: 120, beatsPerBar: 4, held })
  const heard = []
  const seen = []
  return {
    stream, port, heard, seen, keys, asked,
    answer() {
      for (const { serial, data } of asked.splice(0)) {
        const view = new DataView(data)
        const frames = view.getUint32(12, true)
        seen.push(view.getFloat64(16, true))
        for (let i = 0; i < view.getUint32(44, true); i++) {
          const place = 48 + frames * 8 + i * 16
          keys.set(view.getUint32(place + 4, true), view.getFloat32(place + 8, true))
        }
        new Float32Array(data, 48, frames * 2).fill([...keys.values()].reduce((sum, x) => sum + x, 0))
        port.onmessage({ data: { serial, data } })
      }
    },
    pull(at) {
      const sides = [new Float32Array(BLOCK), new Float32Array(BLOCK)]
      const on = stream.pull(...sides, at)
      assert.deepEqual(sides[0], sides[1])
      heard.push(sides[0])
      return on
    },
  }
}

test('a key is heard after the lead, and the stream ends when its sound has', () => {
  const r = rig(2, [40])
  r.keys.set(40, 1)
  r.stream.note(60, 0.5, true)
  for (let i = 0; i < 6; i++) assert.ok((r.pull(), r.answer(), true))
  // Key 40, still down from before, was let go first.
  assert.deepEqual(r.heard.map((data) => data.at(-1)), [0, 0, 0.5, 0.5, 0.5, 0.5])
  assert.equal(r.stream.lead, 2)
  r.stream.note(60, 0, false)
  let blocks = 0
  while (r.pull()) r.answer(), blocks++
  assert.ok(blocks * BLOCK > RATE && blocks * BLOCK < RATE * 1.1)
  r.stream.end()
  assert.ok(r.port.closed && r.asked.length === 1)
})

test('sound that comes too late leaves a gap without a click, and from then on comes a block later', () => {
  const r = rig(2)
  r.stream.note(60, 0.5, true)
  for (let i = 0; i < 40; i++) {
    r.pull()
    if (i < 20 || i > 22) r.answer()
  }
  assert.equal(r.stream.lead, 4)
  const all = r.heard.slice(3).flatMap((data) => [...data])
  for (let i = 1; i < all.length; i++) assert.ok(Math.abs(all[i] - all[i - 1]) < 0.005)
  assert.equal(all.at(-1), 0.5)
  // Silence takes back what was not needed, except for one block.
  r.stream.note(60, 0, false)
  for (let i = 0; i < RATE / BLOCK / 2 + 10; i++) assert.ok((r.pull(), r.answer(), true))
  assert.equal(r.stream.lead, 2)
})

test('a plugin that never answers ends the stream, and is not asked for too much', () => {
  const r = rig(2)
  r.stream.note(60, 0.5, true)
  let blocks = 0
  while (r.pull()) blocks++
  assert.ok(r.asked.length <= 24 && blocks * BLOCK < RATE * 1.1)
  // It lets go of the key all the same.
  r.asked.length = 0
  r.stream.end()
  assert.equal(new DataView(r.asked[0].data).getUint32(44, true), 1)
})

test('the plugin is told the place in the song where its sound will be', () => {
  const r = rig(3)
  for (const at of [undefined, undefined, 10000, 10128]) r.pull(at), r.answer()
  assert.deepEqual(r.seen, [128, 256, 10000 + 3 * BLOCK, 10128 + 3 * BLOCK])
})

test('the wheels move in straight lines, start where the hand has them and rest at the end', () => {
  const asked = []
  const port = { postMessage: ({ data }) => asked.push(data), close() {} }
  const movesOf = () => {
    const data = asked.pop()
    const view = new DataView(data)
    const [frames, notes] = [view.getUint32(12, true), view.getUint32(44, true)]
    const place = (i) => 48 + frames * 8 + notes * 16 + i * 16
    assert.equal(data.byteLength, place(view.getUint32(40, true)))
    return Array.from({ length: view.getUint32(40, true) }, (_, i) => [view.getUint32(place(i), true), view.getUint32(place(i) + 4, true), view.getFloat64(place(i) + 8, true)])
  }
  const sides = [new Float32Array(BLOCK), new Float32Array(BLOCK)]
  const start = (wheels) => new PlayedStream({ port, rate: RATE, lead: 2, bpm: 120, beatsPerBar: 4, held: [], wheels })
  // The song has left the modulation wheel somewhere.
  const stream = start([MODULATION])
  stream.turn(1, 0)
  stream.note(60, 1, true)
  stream.pull(...sides)
  assert.deepEqual(movesOf(), [[0, BEND, 0.5], [127, BEND, 1], [0, MODULATION, 0]])
  stream.pull(...sides)
  assert.deepEqual(movesOf(), [])
  stream.turn(1, 0.5)
  stream.pull(...sides)
  assert.deepEqual(movesOf(), [[0, MODULATION, 0], [127, MODULATION, 0.5]])
  stream.end()
  assert.deepEqual(movesOf(), [[0, BEND, 0.5], [0, MODULATION, 0]])
  // An older companion refuses them.
  const plain = start(undefined)
  plain.turn(1, 1)
  plain.pull(...sides)
  assert.deepEqual(movesOf(), [])
})

test('the worker sends streamed sound through each plugin and leaves the page its own answers', () => {
  const posts = []
  const sent = []
  let socket
  const receive = createBridge((message) => posts.push(message), class {
    readyState = 1
    constructor() { socket = this }
    send(data) { sent.push(data) }
    close() { this.onclose() }
  })
  receive({ id: 1, url: 'ws://x' })
  socket.onopen()
  const answers = []
  const port = { postMessage: (message) => answers.push(message) }
  receive({ id: 1, chain: [7, 9], port })
  const data = new ArrayBuffer(48 + 8 + 16)
  new DataView(data).setUint32(44, 1, true)
  port.onmessage({ data: { serial: 5, data } })
  const head = (at) => new DataView(sent.at(-1)).getUint32(at, true)
  assert.deepEqual([head(0), head(8), head(44)], [1, 7, 1])
  const back = sent[0].slice(0, 56)
  socket.onmessage({ data: back })
  assert.deepEqual([head(8), head(44), answers.length], [9, 0, 0])
  socket.onmessage({ data: sent[1] })
  assert.deepEqual([answers[0].serial, !!answers[0].data], [5, true])
  port.onmessage({ data: { serial: 6, data: data.slice() } })
  socket.onmessage({ data: `{"re":${head(4)},"error":"no"}` })
  assert.deepEqual(answers[1], { serial: 6 })
  // What the page asked for goes to the page.
  receive({ id: 1, send: '3 list' })
  socket.onmessage({ data: '{"re":3,"error":"no"}' })
  assert.deepEqual([sent.at(-1), posts.at(-1).data], ['3 list', '{"re":3,"error":"no"}'])
  receive({ id: 1, close: true })
  assert.deepEqual(posts.at(-1), { id: 1, type: 'close' })
})
