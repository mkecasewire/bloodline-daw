import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LONG_SECONDS, createUploads, neededAt, neededPieces } from './uploads.js'
import { CHUNK } from './wasm.js'

const RATE = CHUNK // one chunk is one second
const clip = (start, offset = 0, dur = 1) => ({ start, offset, dur, speed: 1 })
const settled = () => new Promise((resolve) => setTimeout(resolve, 5))

/** An audio thread that answers when told, and samples of `seconds`, whose content says which chunk it is. */
function setup({ channels = 1, seconds = {}, now = 0, refuse = () => false, readers = 4 } = {}) {
  const log = [], dropped = [], waiting = [], reads = []
  const uploads = createUploads({
    readers,
    load: async (id) => {
      reads.push(id)
      if (seconds[id] === undefined) return
      if (!seconds[id]) throw Error('it is damaged')
      return { rate: RATE, channels: Array(channels).fill(Float32Array.from({ length: seconds[id] * CHUNK }, (_, i) => Math.floor(i / CHUNK))) }
    },
    request: (message) => new Promise((resolve) => {
      if (message.type === 'begin') return resolve({ ok: !refuse(message.id) })
      log.push(`${message.id}:${message.parts[0][0]}`)
      waiting.push(resolve)
    }),
    playhead: () => now,
    makeRoom: (id) => dropped.push(id),
  })
  return {
    uploads, log, dropped, reads,
    move(to) { now = to },
    async answer(count = Infinity) {
      for (let i = 0; i < count; i++) {
        await settled()
        if (!waiting.length) return
        waiting.shift()({ ok: true })
      }
    },
  }
}

test('a place in a sample is needed when the next clip gets there', () => {
  assert.equal(neededAt(null, 7, 3), 3)
  assert.equal(neededAt([clip(10, 2, 4)], 0, 0), 10)
  assert.equal(neededAt([clip(10, 2, 4)], 5, 0), 13)
  assert.equal(neededAt([{ ...clip(10, 2, 4), speed: 2 }], 5, 0), 11.5)
  assert.equal(neededAt([clip(10, 2, 4)], 5, 13.5), 13.5)
  const [behind, nowhere] = [neededAt([clip(1)], 0, 5), neededAt([clip(1)], 1, 0)]
  assert(behind > 1e6 && nowhere > behind)
})

test('what is heard first comes first, a chunk at a time, and what nothing plays comes last', async () => {
  const s = setup({ seconds: { 1: 2, 2: 2, 3: 2 } })
  s.uploads.want(new Map([[3, []], [2, [clip(0, 0, 1), clip(8, 1)]], [1, [clip(0.5, 0, 2)]]]), assert.fail)
  await s.answer()
  assert.deepEqual(s.log, ['2:0', '1:0', '1:1', '2:1', '3:0', '3:1'])
})

test('a jump changes the order of what is left', async () => {
  const seconds = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [i + 1, 1]))
  const s = setup({ seconds, readers: 1 })
  s.uploads.want(new Map(Object.keys(seconds).map((id) => [Number(id), [clip(10 * id)]])), assert.fail)
  await settled()
  s.move(150)
  const before = s.log.length
  assert(before < 14)
  await s.answer()
  assert.equal(s.log.length, 20)
  assert(s.log.slice(before, before + 3).includes('15:0'))
})

test('after a jump, samples that wait in memory for later make room for those needed now', async () => {
  // Twelve samples of 32 MB: four fit at once.
  const ids = Array.from({ length: 12 }, (_, i) => i + 1)
  const s = setup({ seconds: Object.fromEntries(ids.map((id) => [id, 32])), channels: 16 })
  s.uploads.want(new Map(ids.map((id) => [id, [clip(100 * id, 0, 32)]])), assert.fail)
  await settled()
  assert.deepEqual(s.reads, [1, 2, 3, 4])
  s.move(1000)
  const before = s.log.length
  await s.answer(20)
  assert(s.log.slice(before + 1).every((x) => x.startsWith('10:')))
  await s.answer()
  assert.equal(new Set(s.log).size, 12 * 32)
  assert.equal(s.log.length, 12 * 32)
})

test('instruments are ready before everything else, and missing or damaged samples are named and hold nothing up', async () => {
  const s = setup({ seconds: { 1: 1, 2: 1, 8: 0 } })
  const errors = []
  let ready = false
  s.uploads.want(new Map([[1, [clip(0)]], [2, null], [9, null], [8, []]]), (error) => errors.push(error.message)).then(() => { ready = true })
  await s.answer()
  assert.equal(s.log.length, 2)
  assert(ready)
  assert.deepEqual(errors, ['it is missing from storage, so its clips are silent', 'it is damaged'])
  assert.deepEqual(s.uploads.lost(), [9, 8])
})

test('without room it drops what nothing plays and sends the sample again from its start', async () => {
  let full = true
  const s = setup({ seconds: { 1: 3 }, refuse: () => { const was = full; full = false; return was } })
  s.uploads.provide(1)
  await s.answer()
  assert.deepEqual(s.dropped, [1])
  assert.deepEqual(s.log.slice(-3), ['1:0', '1:1', '1:2'])

  // What only still sounds gives way the second time.
  const forced = []
  const uploads = createUploads({
    readers: 4, load: async () => ({ rate: RATE, channels: [new Float32Array(CHUNK)] }), playhead: () => 0, makeRoom() {},
    request: async ({ type, force }) => ({ ok: type !== 'begin' || !!(forced.push(force), force) }),
  })
  await uploads.provide(1)
  assert.deepEqual(forced, [false, true])

  const none = setup({ seconds: { 1: 1 }, refuse: () => true })
  const failed = assert.rejects(none.uploads.provide(1), /too much audio/)
  await none.answer()
  await failed
})

test('a dropped sample stops, and can be had again', async () => {
  const s = setup({ seconds: { 1: 30 } })
  const done = s.uploads.provide(1)
  await s.answer(2)
  assert(s.uploads.drop(1) && !s.uploads.has(1) && !s.uploads.drop(1))
  await done
  await s.answer()
  assert(s.log.length < 15)
  const from = s.log.length
  s.uploads.provide(1)
  await s.answer()
  assert.equal(s.log.length - from, 30)
})

test('a sound that undo took away before it was read is no fault, and comes once it is back', async () => {
  const seconds = {}
  const { uploads, log, reads, answer } = setup({ seconds })
  await uploads.provide(7)
  seconds[7] = 1
  const soon = uploads.want(new Map([[7, undefined]]), (error) => assert.fail(error))
  await answer()
  await soon
  assert.deepEqual(reads, [7, 7])
  assert.deepEqual(log, ['7:0'])
})

test('a provided sound that a plan plays meanwhile is still reported when it is missing', async () => {
  const { uploads } = setup()
  const done = uploads.provide(7)
  uploads.want(new Map([[7, undefined]]), assert.fail)
  await assert.rejects(done, /missing from storage/)
})

test('a sample that plans no longer use can go after a while, but not one that is back or still waits for its plan', async () => {
  let time = 0
  const uploads = createUploads({
    readers: 4, load: async () => ({ rate: RATE, channels: [new Float32Array(CHUNK)] }), request: async () => ({ ok: true }),
    playhead: () => 0, makeRoom: assert.fail, clock: () => time,
  })
  const plan = (...ids) => uploads.want(new Map(ids.map((id) => [id, []])), assert.fail)
  uploads.provide(9)
  plan(1, 2, 3)
  await settled()
  plan(1)
  time = 29_000
  assert.deepEqual(uploads.unused(), [])
  plan(1, 3)
  time = 31_000
  assert.deepEqual(uploads.unused(), [2])
  plan(1)
  assert.deepEqual(uploads.unused(), [2])
})

test('neededPieces prioritizes playhead + lookahead, then loop range, then clip starts', () => {
  const rate = 1000
  const pieceFrames = 1000 // 1 second per piece
  const totalFrames = 20_000
  const clips = [
    { start: 0, offset: 0, dur: 20, speed: 1 },
    { start: 30, offset: 15, dur: 5, speed: 1 },
  ]
  const order = neededPieces(clips, pieceFrames, rate, totalFrames, 10, { start: 4, end: 6 })
  assert.deepEqual(order, [10, 11, 4, 5, 0, 15])
})

test('long recordings stream in pieces within budget and never evict the currently playing piece', async () => {
  const rate = 1000
  const pieceFrames = 2000 // 2 seconds per piece, 8000 bytes mono
  const totalFrames = (LONG_SECONDS + 10) * rate
  const maxResidentBytes = 2 * pieceFrames * 4 // room for exactly 2 pieces
  const resident = new Set()
  const events = []
  let now = 10 // inside piece 5
  let fullLoads = 0

  const uploads = createUploads({
    readers: 2,
    pieceFrames,
    maxResidentBytes,
    playhead: () => now,
    loop: () => ({ start: 4, end: 6 }), // piece 2
    makeRoom() {},
    info: async () => ({ rate, channels: 1, frames: totalFrames }),
    readRange: async (_id, from, count) => {
      events.push(['readRange', from, count])
      return { rate, channels: [Float32Array.from({ length: count }, (_, i) => from + i)] }
    },
    load: async () => {
      fullLoads++
      return { rate, channels: [new Float32Array(100)] }
    },
    request: async (message) => {
      if (message.type === 'beginPaged') events.push(['beginPaged', message.id, message.channels, message.frames, message.pieceFrames])
      else if (message.type === 'writePiece') events.push(['writePiece', message.piece, message.at, message.parts[0].length])
      else if (message.type === 'readyPiece') {
        resident.add(message.piece)
        events.push(['readyPiece', message.piece])
      } else if (message.type === 'dropPiece') {
        resident.delete(message.piece)
        events.push(['dropPiece', message.piece])
      }
      assert(resident.size <= 2, `resident pieces exceeded budget: ${[...resident]}`)
      return { ok: true }
    },
  })

  uploads.want(new Map([[1, [{ start: 0, offset: 0, dur: totalFrames / rate, speed: 1 }]]]), assert.fail)
  await settled()
  await settled()
  assert.equal(fullLoads, 0, 'long recording must not call full load()')
  assert.deepEqual([...resident].sort((a, b) => a - b), [5, 6])
  assert.equal(events[0][0], 'beginPaged')

  // Move through three more pieces without sending another plan.
  for (now of [12, 14, 16]) {
    uploads.advance()
    await settled()
    assert.deepEqual([...resident].sort((a, b) => a - b), [now / 2, now / 2 + 1])
  }
  // A report inside this same piece must not evict lookahead to re-read the loop or clip start.
  const reads = events.length
  now = 17
  uploads.advance()
  await settled()
  assert.equal(events.length, reads)
  now = 24
  uploads.advance(true)
  await settled()
  await settled()
  assert.ok(resident.has(12), 'playing piece must be resident')
  assert.ok(resident.size <= 2)
  assert.ok(events.some((e) => e[0] === 'dropPiece'), 'eviction should drop stale pieces')

  // The same recording is now used by a launcher or device.
  await uploads.want(new Map([[1, null]]), assert.fail)
  assert.equal(fullLoads, 1)

  // Short recording still uses the contiguous load() path.
  const shortLoads = []
  const shortUploads = createUploads({
    readers: 2,
    playhead: () => 0,
    makeRoom() {},
    info: async () => ({ rate, channels: 1, frames: LONG_SECONDS * rate }),
    readRange: async () => { assert.fail('short recording must not use readRange') },
    load: async (id) => {
      shortLoads.push(id)
      return { rate, channels: [new Float32Array(128)] }
    },
    request: async (message) => {
      assert.notEqual(message.type, 'beginPaged')
      return { ok: true }
    },
  })
  shortUploads.want(new Map([[2, [{ start: 0, offset: 0, dur: 1, speed: 1 }]]]), assert.fail)
  await settled()
  assert.deepEqual(shortLoads, [2])
})

test('a seek across three recordings keeps the playing piece and lookahead ahead of distant starts', async () => {
  const resident = new Set()
  const dropped = []
  let now = 0
  const uploads = createUploads({
    readers: 2,
    pieceFrames: 2000,
    maxResidentBytes: 16000, // Two seconds per piece and room for two pieces.
    playhead: () => now,
    makeRoom: assert.fail,
    info: async () => ({ rate: 1000, channels: 1, frames: 310000 }),
    readRange: async (_, from, count) => ({ channels: [new Float32Array(count)] }),
    load: assert.fail,
    request: async ({ type, id, piece }) => {
      const key = id + '/' + piece
      if (type === 'readyPiece') resident.add(key)
      if (type === 'dropPiece') {
        dropped.push(key)
        resident.delete(key)
      }
      assert.ok(resident.size <= 2)
      return { ok: true }
    },
  })
  await uploads.want(new Map([0, 500, 1000].map((start, i) => [i + 1, [clip(start, 0, 310)]])), assert.fail)
  await settled()
  assert.deepEqual(resident, new Set(['1/0', '1/1']))
  now = 1010
  uploads.advance(true)
  await settled()
  assert.deepEqual(resident, new Set(['3/5', '3/6']))
  assert.ok(!uploads.arriving().includes(3))
  dropped.length = 0
  for (now of [1010.5, 1011, 1012]) {
    uploads.advance()
    await settled()
  }
  assert.deepEqual(resident, new Set(['3/6', '3/7']))
  assert.deepEqual(dropped, ['3/5'])
})

test('removed pending clips are excluded from missing until re-added', async () => {
  let resolveLoad
  const uploads = createUploads({
    read: () => new Promise((resolve) => { resolveLoad = resolve }),
    playhead: () => 0,
    send: async () => ({ ok: true }),
    clock: () => 100,
  })
  uploads.want(new Map([[7, [clip(0, 0, 1)]]]), assert.fail)
  assert.deepEqual(uploads.missing(0), [{ id: 7, there: 0 }])
  uploads.want(new Map(), assert.fail)
  assert.deepEqual(uploads.missing(0), [])
  uploads.want(new Map([[7, [clip(0, 0, 1)]]]), assert.fail)
  assert.deepEqual(uploads.missing(0), [{ id: 7, there: 0 }])
  resolveLoad?.(null)
  await settled()
})

/** Two recordings of three minutes that the store gives in parts. `heard` has the chunks as they arrive, and `read` what was read, in chunks. */
function inParts(format) {
  const LENGTH = 180
  const it = { now: 0, read: [], heard: new Map([[1, []], [2, []]]) }
  const sound = (at, count) => Float32Array.from({ length: count }, (_, i) => Math.floor((at + i) / CHUNK))
  const part = (id, at, count) => {
    it.read.push([id, at / CHUNK, count / CHUNK])
    return { rate: RATE, channels: [sound(at, count)] }
  }
  it.uploads = createUploads({
    readers: 2,
    info: async () => ({ rate: RATE, frames: LENGTH * RATE, channels: 1, format }),
    load: async (id, soon) => {
      const [from, to] = soon ? [Math.floor(soon[0]), Math.ceil(soon[1])] : [0, LENGTH]
      return { ...part(id, from * CHUNK, (to - from) * CHUNK), frames: LENGTH * RATE, at: from * CHUNK }
    },
    readRange: async (id, at, count) => part(id, at, count),
    request: async ({ type, id, at, parts }) => {
      if (type === 'write') {
        assert.ok(parts[0].every((x) => x === at / CHUNK))
        it.heard.get(id).push(at / CHUNK)
        if (it.jump && it.heard.get(id).length === 5) it.now = it.jump
      }
      return { ok: true }
    },
    playhead: () => it.now,
    makeRoom() {},
  })
  it.arrive = async () => {
    it.uploads.want(new Map([1, 2].map((id) => [id, [clip(0, 0, LENGTH)]])), assert.fail)
    while (it.uploads.arriving().length) await settled()
  }
  return it
}

test('of a recording that is stored in parts nothing is read twice, and its start comes first', async () => {
  for (const format of [undefined, 'flac']) {
    const it = inParts(format)
    await it.arrive()
    assert.deepEqual(it.read, [[1, 0, 30], [2, 0, 30], [1, 30, 150], [2, 30, 150]])
    for (const chunks of it.heard.values()) assert.deepEqual(chunks, Array.from({ length: 180 }, (_, i) => i))
  }
})

test('after a jump far into the song what is heard there comes first, and nothing of the sound is missing', async () => {
  for (const format of [undefined, 'flac']) {
    const it = inParts(format)
    it.jump = 150
    await it.arrive()
    for (const chunks of it.heard.values()) {
      // At most what was on its way comes before it.
      const place = chunks.indexOf(150)
      assert.ok(place < 10, `${place} chunks came before it`)
      assert.deepEqual(chunks.slice(place, place + 30), Array.from({ length: 30 }, (_, i) => 150 + i))
      assert.deepEqual([...chunks].sort((a, b) => a - b), Array.from({ length: 180 }, (_, i) => i))
    }
  }
})

test('while the song plays there is a chunk for each of the four blocks that a sound card asks for at once', async () => {
  for (const [playing, most] of [[false, 2], [true, 4]]) {
    let flying = 0
    const uploads = createUploads({
      readers: 1,
      load: async () => ({ rate: RATE, channels: [new Float32Array(20 * CHUNK)] }),
      request: ({ type }) => type === 'begin' ? Promise.resolve({ ok: true }) : new Promise(() => flying++),
      // The clip comes long after the playhead, so nothing is in a hurry.
      playhead: () => 0,
      playing: () => playing,
      makeRoom() {},
    })
    uploads.want(new Map([[1, [clip(1000, 0, 20)]]]), assert.fail)
    await settled()
    assert.equal(flying, most)
  }
})

test('the start of the loop is needed soon when playback is about to jump back to it, and is waited for', async () => {
  const written = [], answers = []
  const uploads = createUploads({
    readers: 1,
    // Whoever reads only what follows the playhead never gets the rest.
    load: async (id, soon) => {
      if (!soon) return new Promise(() => {})
      const at = Math.floor(soon[0]) * CHUNK
      return { rate: RATE, frames: 90 * CHUNK, at, channels: [new Float32Array(Math.ceil(soon[1]) * CHUNK - at)] }
    },
    request: (message) => message.type === 'begin' ? Promise.resolve({ ok: true }) : new Promise((resolve) => {
      written.push(message.at / CHUNK)
      answers.push(() => resolve({ ok: true }))
    }),
    playhead: () => 70,
    loop: () => ({ start: 0, end: 70.1 }),
    makeRoom: assert.fail,
  })
  uploads.want(new Map([[7, [clip(0, 0, 90)]]]), assert.fail)
  await settled()
  assert.deepEqual(written, [70, 0])
  answers.shift()()
  for (let i = 0; i < 30 && uploads.missing(70).length; i++) {
    await settled()
    answers.shift()?.()
    await settled()
  }
  assert.deepEqual(uploads.missing(70), [])
  for (const second of [0, 5, 9, 70, 75, 80]) assert(written.includes(second), `second ${second} came first`)
})

test('a later piece that cannot be read tells the clips after the first piece ended the wait', async () => {
  const rate = 1000
  const marks = []
  let fail
  const uploads = createUploads({
    readers: 2, pieceFrames: 2000, maxResidentBytes: 16000,
    playhead: () => 0, makeRoom() {},
    info: async () => ({ rate, channels: 1, frames: (LONG_SECONDS + 10) * rate }),
    readRange: async (_id, from, count) => {
      if (from) return new Promise((_resolve, reject) => { fail = reject })
      return { rate, channels: [new Float32Array(count)] }
    },
    load: assert.fail, request: async () => ({ ok: true }),
    changed: () => marks.push(uploads.lost()),
  })
  const errors = []
  uploads.want(new Map([[7, [clip(0, 0, LONG_SECONDS + 10)]]]), (error) => errors.push(error.message))
  await settled()
  assert.deepEqual(uploads.arriving(), [])
  assert.deepEqual(marks.at(-1), [])
  fail(Error('the next piece is missing'))
  await settled()
  assert.deepEqual(errors, ['the next piece is missing'])
  assert.deepEqual(uploads.lost(), [7])
  assert.deepEqual(marks.at(-1), [7])
})
