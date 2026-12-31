import assert from 'node:assert/strict'
import test from 'node:test'
import { createBridge } from './companion-worker.js'
import { CLOCK } from './plugin-clock.js'
import { BEND, BusStream, MODULATION, PRESSURE, PlayedStream } from './played-stream.js'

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

test('while the song plays, the plugin is told its tempo where the sound will be, and nothing without a song', () => {
  const asked = []
  const port = { postMessage: ({ data }) => asked.push(new DataView(data)), close() {} }
  // From 120 to 60 beats per minute at beat 1, which is frame 24,000.
  const clock = { paces: [{ beat: 0, second: 0, bpm: 120, rise: 0 }, { beat: 1, second: 0.5, bpm: 60, rise: 0 }], bars: [{ beat: 0, second: 0, beats: 4 }] }
  const stream = new PlayedStream({ port, rate: RATE, lead: 2, bpm: 120, beatsPerBar: 4, clock, held: [] })
  const rows = (at) => {
    stream.pull(new Float32Array(BLOCK), new Float32Array(BLOCK), at)
    const view = asked.pop()
    const from = 48 + BLOCK * 8
    return Array.from({ length: view.getUint32(40, true) }, (_, i) => [view.getUint32(from + i * 16, true), view.getUint32(from + i * 16 + 4, true) - CLOCK, view.getFloat64(from + i * 16 + 8, true)])
  }
  stream.note(60, 1, true)
  asked.length = 0
  assert.deepEqual(rows(undefined), [])
  const place = 24000 - 2 * BLOCK - 28
  const got = rows(place).filter(([, what]) => what === 0)
  assert.deepEqual(got, [[0, 0, 120], [28, 0, 60]])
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
  stream.turn(1, 0, 0)
  stream.note(60, 1, true)
  stream.pull(...sides)
  assert.deepEqual(movesOf(), [[0, BEND, 0.5], [127, BEND, 1], [0, MODULATION, 0]])
  stream.pull(...sides)
  assert.deepEqual(movesOf(), [])
  stream.turn(1, 0.5, 0.25)
  stream.pull(...sides)
  assert.deepEqual(movesOf(), [[0, MODULATION, 0], [127, MODULATION, 0.5], [0, PRESSURE, 0], [127, PRESSURE, 0.25]])
  stream.end()
  assert.deepEqual(movesOf(), [[0, BEND, 0.5], [0, MODULATION, 0], [0, PRESSURE, 0]])
  // An older companion refuses them.
  const plain = start(undefined)
  plain.turn(1, 1, 1)
  plain.pedal(1)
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

/** A place whose sound is the number of its block, plus one. `answer` sends back all that waits, twice as loud. */
function busRig(more = {}) {
  const asked = []
  const log = { given: [], late: [], asked }
  const port = { postMessage: (message) => asked.push(message), close: () => (port.closed = true) }
  const stream = new BusStream({ device: 9, port, rate: RATE, lead: 3, bpm: 120, beatsPerBar: 4, moves: [[]], late: (times) => log.late.push(times), ...more })
  let block = 0
  const engine = {
    leaves: true,
    giveOutside: (device, left, right) => log.given.push([block, device, left.at(-1), right.at(-1)]),
    takeOutside(device, frames) {
      if (!this.leaves) return -1
      this.outLeft = new Float32Array(frames).fill(block + 1)
      this.outRight = new Float32Array(frames).fill(-block - 1)
      return (block * frames) / RATE
    },
  }
  return {
    log, port, engine,
    step(blocks = 1, change = (data) => data) {
      for (let i = 0; i < blocks; i++, block++) {
        stream.before(engine, BLOCK)
        stream.after(engine, BLOCK)
        if (!change) continue
        for (const { serial, data } of asked.splice(0)) {
          const sound = new Float32Array(data, 48)
          for (const [k, x] of sound.entries()) sound[k] = x * 2
          port.onmessage({ data: { serial, data: change(data) } })
        }
      }
    },
  }
}

test('what leaves a group comes back exactly the lead later, however early the answer is', () => {
  const { log, engine, step } = busRig()
  step(10)
  assert.deepEqual(log.given, Array.from({ length: 7 }, (_, i) => [i + 3, 9, (i + 1) * 2, (i + 1) * -2]))
  // Nothing is due for a time in which nothing left.
  engine.leaves = false
  step(10)
  assert.equal(log.given.length, 10)
  assert.deepEqual(log.late, [])
})

test('answers that are late, missing, refused or damaged are left out, said once, and tried again later', () => {
  const again = RATE / BLOCK / 2
  for (const change of [null, () => undefined, () => new ArrayBuffer(60)]) {
    const { log, port, step } = busRig()
    step(10)
    step(10, change)
    const before = log.given.length
    // Three of them were under way, unless their answers had come already.
    assert.ok(before === 9 || before === 10, `${before}`)
    assert.deepEqual(log.late, [1])
    // Only sound of now is heard, and only once it has been in time for a while.
    step(Math.floor(again))
    assert.equal(log.given.length, before)
    step(20)
    assert.ok(log.given.length > before)
    for (const [block, , left] of log.given) assert.equal(left, (block - 2) * 2)
    assert.equal(port.closed, undefined)
  }
})

test('a plugin that never answers is not asked for too much, and is never heard', () => {
  const { log, step } = busRig()
  step(200, null)
  assert.equal(log.asked.length, 24)
  assert.deepEqual([log.given, log.late], [[], []])
})

test('each plugin of a group gets its own lanes at the place where the sound leaves', () => {
  const points = (setting) => [{ setting, points: [0, 0, (10 * BLOCK) / RATE, 1] }]
  const { log, step } = busRig({ moves: [points(5), points(6)] })
  step(3, null)
  const { serial, data, moves } = log.asked[2]
  const sent = []
  const post = () => assert.fail()
  class Socket {
    constructor() { sockets.push(this) }
    readyState = 1
    send(bytes) { sent.push(bytes) }
  }
  const sockets = []
  const bridge = createBridge(post, Socket)
  const heard = []
  const port = { postMessage: (message) => heard.push(message) }
  bridge({ id: 1, url: 'x' })
  bridge({ id: 1, chain: [71, 72], port })
  port.onmessage({ data: { serial, data, moves } })
  sockets[0].onmessage({ data: sent[0].slice() })
  const seen = sent.map((bytes) => {
    const view = new DataView(bytes)
    const place = 48 + BLOCK * 8
    assert.equal(bytes.byteLength, place + 32)
    return [view.getUint32(8, true), view.getUint32(40, true), view.getUint32(44, true), view.getUint32(place + 4, true), view.getFloat64(place + 8, true)]
  })
  assert.deepEqual(seen, [[71, 2, 0, 5, 0.2], [72, 2, 0, 6, 0.2]])
  sockets[0].onmessage({ data: sent[1].slice() })
  assert.equal(heard[0].serial, 2)
})

test('while the song plays, an instrument and the plugins after it follow their lanes in place', () => {
  const asked = []
  const port = { postMessage: (message) => asked.push(message), close() {} }
  const line = (setting) => ({ setting, points: [0, 0, 1, 1] })
  const stream = new PlayedStream({ port, rate: RATE, lead: 2, bpm: 120, beatsPerBar: 4, held: [], lanes: [[line(7)], [], [line(8)]] })
  const read = (data, from) => Array.from({ length: (data.byteLength - from) / 16 }, (_, i) => {
    const view = new DataView(data, from + i * 16)
    return [view.getUint32(0, true), view.getUint32(4, true), Math.round(view.getFloat64(8, true) * RATE)]
  })
  const pull = (at) => {
    stream.pull(new Float32Array(BLOCK), new Float32Array(BLOCK), at)
    const { data, moves } = asked.pop()
    assert.equal(new DataView(data).getUint32(40, true), (data.byteLength - 48 - BLOCK * 8) / 16)
    return [read(data, 48 + BLOCK * 8), ...moves.map((list) => read(list, 0))]
  }
  const at = 10000 + 2 * BLOCK
  assert.deepEqual(pull(10000), [[[0, 7, at], [127, 7, at + 127]], [], [[0, 8, at], [127, 8, at + 127]]])
  assert.deepEqual(pull(undefined), [[], [], []])
})

test('a hit inside a block tells its frame, and one that had to wait for an answer comes at once', () => {
  const r = rig()
  const frames = ({ data }) => {
    const view = new DataView(data)
    return Array.from({ length: view.getUint32(44, true) }, (_, i) => view.getUint32(48 + BLOCK * 8 + i * 16, true))
  }
  r.stream.note(60, 1, true)
  r.stream.note(60, 0, false, 77)
  r.pull()
  assert.deepEqual(frames(r.asked[0]), [0, 77])
  while (r.asked.length < 24) r.pull()
  r.stream.note(60, 1, true, 50)
  r.pull()
  r.answer()
  r.pull()
  r.stream.note(60, 0, false, 10)
  r.pull()
  assert.deepEqual(frames(r.asked[0]), [0, 10])
})

/** What is heard at these frames of a loop, one row for each round. `change(round)` comes before it begins. */
function rounds(r, { loop, places, count, change }) {
  const all = []
  for (let round = 0; round < count; round++) {
    change(round)
    const row = []
    for (let at = loop.start; at < loop.end; at += BLOCK) {
      r.pull(at)
      r.answer()
      for (const place of places) if (place >= at && place < at + BLOCK) row.push(+r.heard.at(-1)[place - at].toFixed(3))
    }
    all.push(row)
  }
  return all
}

const press = (at, key, velocity) => ({ at, key, velocity })

test('each round of a loop plays what the rounds before added, and nothing is left after Stop', () => {
  const r = rig(2)
  const loop = { start: 1280, end: 1280 + 100 * BLOCK }
  // The last note goes on to the end of the loop, which lets go of it.
  const added = [[press(2000, 60, 0.5), press(4000, 60, 0)], [press(6000, 62, 0.25), press(8000, 62, 0)], [press(12000, 64, 0.125), press(99000, 64, 0)]]
  const presses = []
  const early = 300
  const heard = rounds(r, { loop, places: [1500, 3500, 7500, 13500], count: 5, change: (round) => {
    if (added[round]) r.stream.sing({ presses: presses.concat(added[round]).sort((a, b) => a.at - b.at), loop, early })
    presses.push(...(added[round] ?? []))
  } })
  assert.deepEqual(heard, [[0, 0.5, 0, 0], [0, 0.5, 0.25, 0], ...Array(3).fill([0, 0.5, 0.25, 0.125])])
  for (let at = loop.start; at < 3000; at += BLOCK) r.pull(at), r.answer()
  assert.equal(r.keys.get(60), 0.5)
  r.pull()
  r.answer()
  assert.deepEqual([...r.keys.values()], [0, 0, 0])
  // The song is still there for the next Play, and with the end of the take the stream ends too.
  assert.ok(r.pull())
  r.answer()
  r.stream.sing(null)
  let blocks = 0
  while (r.pull()) r.answer(), assert.ok(blocks++ < 2 * RATE / BLOCK)
})

test('a note that is erased while it sounds stops, and a key that hand and song share is held by either', () => {
  const r = rig(2)
  const loop = { start: 0, end: 100 * BLOCK }
  const song = (...presses) => ({ presses, loop, early: 0 })
  const run = (from, to) => { for (let at = from; at < to; at += BLOCK) r.pull(at), r.answer() }
  const [down, up] = [press(1000, 60, 0.5), press(6000, 60, 0)]
  r.stream.sing(song(down, up))
  run(0, 20 * BLOCK)
  assert.equal(r.keys.get(60), 0.5)
  r.stream.sing(song())
  run(20 * BLOCK, 21 * BLOCK)
  assert.equal(r.keys.get(60), 0)
  r.stream.sing(song(down, up))
  r.stream.note(60, 0.75, true)
  run(21 * BLOCK, 60 * BLOCK)
  // The song has let go of it, but the hand has not.
  assert.equal(r.keys.get(60), 0.75)
  run(60 * BLOCK, 100 * BLOCK)
  run(0, 20 * BLOCK)
  r.stream.note(60, 0, false)
  run(20 * BLOCK, 21 * BLOCK)
  assert.equal(r.keys.get(60), 0.5)
  run(21 * BLOCK, 60 * BLOCK)
  assert.equal(r.keys.get(60), 0)
})

test('after a jump the last playing style comes before the notes, and a controller of one does not slide', () => {
  const r = rig(0)
  const notes = []
  const read = () => {
    for (const { data } of r.asked) {
      const view = new DataView(data)
      const frames = view.getUint32(12, true)
      for (let i = 0; i < view.getUint32(44, true); i++) notes.push([0, 4, 8].map((x) => (x === 8 ? view.getFloat32(48 + frames * 8 + i * 16 + x, true) : view.getUint32(48 + frames * 8 + i * 16 + x, true))))
    }
    r.answer()
  }
  const presses = [
    { at: 0, key: 24, velocity: 1, style: true }, { at: 480, key: 24, velocity: 0 }, { at: 1000, key: 26, velocity: 1, style: true }, { at: 1480, key: 26, velocity: 0 },
    { at: 1240, key: 60, velocity: 0.5 }, { at: 200000, key: 60, velocity: 0 },
  ].sort((a, b) => a.at - b.at)
  r.stream.sing({ presses, loop: null, early: 0 })
  r.pull(96000)
  read()
  assert.deepEqual(notes, [[0, 26, 1], [0, 60, 0.5], [127, 26, 0]])
})
