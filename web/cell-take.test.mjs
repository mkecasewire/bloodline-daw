// Recording into cells with a clock of its own. The rounds of a loop are made by the real engine.wasm.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { createCellTake } from './cell-take.js'
import { chunks } from './wasm.js'

const RATE = 48000
const BLOCK = 128
const BAR = 2 * RATE
// How late the input is, in frames.
const LATE = 1234
const wasm = await readFile(new URL('../dist/engine.wasm', import.meta.url))

let Player
let post
globalThis.sampleRate = RATE
globalThis.currentFrame = 0
globalThis.AudioWorkletProcessor = class {
  port = { postMessage: (message) => post(message) }
}
globalThis.registerProcessor = (name, type) => (Player = type)
await import('./worklet.js')

const ACTIONS = { go: 0, stop: 2, cancel: 6 }
const GRIDS = { now: 0, beat: 1, bar: 2 }

/** What an app asks for: one armed track with sound, stopping by hand on the bar, the song playing. */
const REQUEST = { rest: 0, at: 0, countIn: 4, step: 2, fixed: 0, grid: 2, sounds: 1, keys: 0, adds: 0, joined: 0, beat: 0.5 }

/**
 * A page around the real engine: a song of silence at 120 with track 1. `played(frame)` is what the musician plays at a
 * frame of the context. `answers` replaces what the engine says to launches.
 */
function stage({ request = {}, played = () => 0, answers, lost, gaps } = {}) {
  globalThis.currentFrame = 0
  const log = []
  const out = []
  const waits = []
  const asked = new Map()
  const states = []
  let answered = []
  let seq = 0
  let cell = 0
  let words
  post = (message) => {
    if (message.type === 'launch') asked.get(message.seq)?.(message)
    else if (message.type === 'state') states.push(message)
    else if (message.type === 'refused') throw Error(`The plan was refused: ${message.code}`)
    else if (message.type === 'answer') answered.push(message.ok)
  }
  const player = new Player({ processorOptions: { wasm } })
  const send = (data) => player.port.onmessage({ data })
  const write = (id, into, channels) => {
    for (const { at, parts } of chunks(channels)) send({ type: 'write', id, at: into + at, parts: parts.map((x) => x.slice()) })
  }
  const plan = () => {
    // A track with one clip far away, and once there is one, its cell in row 10.
    const now = [2, 120, 4, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1, 1, 0, 1, 0, 1, 0, 4, 1000, 0, 1, 1, 0, 0, 1, 0]
    if (cell) {
      now.push(0, 10, 20 + cell, cell, 0, words.seconds, 1, 0, 0, 0, 1, 0, 0)
      now[13] = 2
      now[19] = 1
    }
    send({ type: 'plan', words: Float64Array.from(now) })
  }
  const held = []
  const batches = []
  const audio = {
    sampleRate: () => RATE,
    launch({ action, id, grid = 'now', at = 0, expected = 0 }) {
      log.push([action, id])
      if (answers) return Promise.resolve(answers({ action, id }) ?? { code: 0, frame: Math.ceil((currentFrame + 1) / BAR) * BAR, beat: 0, seq: ++seq, latency: 0 })
      seq++
      const mine = seq
      return new Promise((resolve) => {
        asked.set(mine, ({ code, frame, beat, latency }) => resolve({ code, frame, beat, latency, seq: mine }))
        send({ type: 'launch', seq: mine, action: ACTIONS[action], id, expected, grid: GRIDS[grid], at })
      })
    },
    launchAll(list) {
      batches.push(list.map(({ action, id }) => [action, id]))
      return Promise.all(list.map((asked) => audio.launch(asked)))
    },
    count: async (at, beats) => (log.push(['count', at, beats]), { frame: currentFrame + beats * (RATE / 2), latency: 0 }),
    patch(id, at, channels) {
      log.push(['patch', id, at, channels[0].length])
      if (!answers) write(id, at, channels)
    },
  }
  let from = 0
  let stopAt = Infinity
  const recorded = () => {
    const to = Math.min(currentFrame, stopAt)
    return { startTime: from / RATE, gaps, channels: [Float32Array.from({ length: to - from }, (_, i) => played(from + i - LATE))] }
  }
  const recorder = {
    start: () => ((from = currentFrame), log.push(['record'])),
    soFar: recorded,
    async stop(at) {
      if (lost) return recorded()
      if (at !== undefined) await wait((at - currentFrame / RATE) * 1000)
      stopAt = at === undefined ? currentFrame : Math.round(at * RATE)
      return recorded()
    },
  }
  const wait = (ms) => new Promise((resolve) => waits.push([currentFrame + (ms / 1000) * RATE, resolve]))
  let ids = 0
  const reports = []
  const take = createCellTake({
    audio,
    recorder: () => recorder,
    delay: () => LATE / RATE,
    liveTake: { begin: async () => log.push(['notes']), end: () => log.push(['notes end']) },
    app: {
      request: () => Float64Array.from(Object.values({ ...REQUEST, ...request }).flat()),
      routes: () => Array.from({ length: request.sounds ?? REQUEST.sounds }, (_, i) => ({ track: i + 1, channels: [0] })),
      began: (joined) => (log.push(['began', joined]), true),
      loop(samples, seconds) {
        log.push(['loop', seconds])
        words = { seconds }
        cell = samples[0] ?? 0
        return samples.length ? samples.map((id) => 20 + id) : [20]
      },
      done: () => log.push(['done']),
      accepted() {},
    },
    async importSample(name, sample) {
      const id = 5 + ids++
      if (!answers) {
        send({ type: 'begin', id, channels: 1, frames: sample.channels[0].length })
        write(id, 0, sample.channels)
      }
      return id
    },
    keepGaps: (ids, recording) => log.push(["marks", ids, recording.gaps]),
    again: () => {},
    plan,
    stop: () => log.push(['stop song']),
    keep: { begin: () => log.push(['keep']), piece() {}, end: () => log.push(['keep end']) },
    store: async (made) => held.push(...made),
    report: (text) => reports.push(text),
    now: () => currentFrame / RATE,
    wait,
  })
  plan()
  if (!answers) send({ type: 'play', at: 0, seq: 1 })
  return {
    take,
    log,
    batches,
    out,
    reports,
    states,
    stored: held,
    names: () => log.map(([name]) => name),
    /** Goes on to a frame, and gives the page its turn after each block. */
    async to(frame) {
      while (currentFrame < frame) {
        const pair = [new Float32Array(BLOCK), new Float32Array(BLOCK)]
        if (!answers) player.process([[]], [pair])
        out.push(pair[0])
        globalThis.currentFrame += BLOCK
        for (const due of waits.filter(([at]) => at <= currentFrame)) {
          waits.splice(waits.indexOf(due), 1)
          due[1]()
        }
        await new Promise(setImmediate)
      }
    },
    sound: (at, length) => Float32Array.from({ length }, (_, i) => out[Math.floor((at + i) / BLOCK)][(at + i) % BLOCK]),
  }
}

/** One bar from frame `from` on, with a click on its first and its last frame, and something else before and after it. */
const phrase = (from) => (frame) => {
  const i = frame - from
  if (i < 0 || i >= BAR) return -0.75
  return i === 0 ? 1 : i === BAR - 1 ? 0.9 : 0.25 * Math.sin(i / 40)
}

test('a recording goes on as a loop: ten rounds are the same as what was played, from the first frame to the last', async () => {
  const s = stage({ played: phrase(BAR) })
  await s.to(RATE)
  const begun = s.take.begin()
  await s.to(BAR + BAR - 6000)
  await begun
  s.take.finish()
  await s.to(12 * BAR + BLOCK)
  assert.deepEqual(s.reports, [])
  const want = Float32Array.from({ length: BAR }, (_, i) => phrase(BAR)(BAR + i))
  // While it is recorded, the track is silent.
  assert.ok(s.sound(BAR, BAR).every((x) => x === 0))
  for (let round = 2; round < 12; round++) {
    const heard = s.sound(round * BAR, BAR)
    assert.equal(heard[0], 1, `the first frame of round ${round - 1}`)
    assert.ok(Math.abs(heard[BAR - 1] - 0.9) < 1e-6, `the last frame of round ${round - 1}`)
    const off = heard.findIndex((x, i) => Math.abs(x - want[i]) > 1e-6)
    assert.equal(off, -1, `round ${round - 1} differs at frame ${off}`)
  }
  assert.deepEqual(s.stored.map(([id, { channels }]) => [id, channels[0].length]), [[5, BAR]])
  assert.ok(s.stored[0][1].channels[0].every((x, i) => x === want[i]), 'what is stored is what was played')
  assert.equal(s.take.active(), false)
})

test('pressing too late for this bar records one more, and a chosen length ends by itself', async () => {
  const late = stage({ played: phrase(BAR) })
  await late.to(RATE)
  late.take.begin()
  await late.to(2 * BAR - 1000)
  late.take.finish()
  await late.to(3 * BAR + RATE)
  assert.deepEqual(late.log.filter(([name]) => name === 'loop'), [['loop', 4]])

  const fixed = stage({ request: { fixed: 4 }, played: phrase(BAR) })
  await fixed.to(RATE)
  fixed.take.begin()
  await fixed.to(4 * BAR)
  assert.deepEqual(fixed.log.filter(([name]) => name === 'loop'), [['loop', 4]])
  assert.equal(fixed.sound(3 * BAR, 1)[0], 1)
  assert.deepEqual(fixed.reports, [])
})

const ready = () => undefined

test('two tracks end together and are stored together', async () => {
  const s = stage({ request: { sounds: 2, fixed: 2 }, answers: ready })
  s.take.begin()
  await s.to(3 * BAR)
  assert.deepEqual(s.log.filter(([name]) => name === 'stop' || name === 'go'), [['stop', 1], ['stop', 2], ['go', 25], ['go', 26]])
  assert.equal(s.stored.length, 2)
  assert.equal(s.names().filter((name) => name === 'loop').length, 1)
})

test('a press before the beginning takes the recording back', async () => {
  const s = stage({ answers: ready })
  s.take.begin()
  await s.to(1000)
  s.take.cancel()
  await s.to(2 * BAR)
  assert.deepEqual(s.names(), ['record', 'stop', 'keep', 'cancel', 'keep end', 'done'])
  assert.equal(s.stored.length, 0)

  const counting = stage({ request: { rest: 1 }, answers: ready })
  counting.take.begin()
  await counting.to(1000)
  counting.take.cancel()
  await counting.to(2 * BAR)
  assert.deepEqual(counting.names(), ['record', 'count', 'keep', 'stop song', 'keep end', 'done'])
})

test('from rest it begins after the count-in, and nothing of the song sounds on its track', async () => {
  const s = stage({ request: { rest: 1 }, answers: ready })
  s.take.begin()
  await s.to(BAR - BLOCK)
  assert.deepEqual(s.names(), ['record', 'count', 'keep'])
  await s.to(BAR + 10 * BLOCK)
  assert.deepEqual(s.names().slice(3).sort(), ['began', 'stop'])
})

test('the song stops: what was recorded stays, and nothing is launched', async () => {
  const s = stage({ played: () => 0.5, answers: ready })
  s.take.begin()
  await s.to(BAR + RATE)
  s.take.halt()
  await s.to(BAR + 2 * RATE)
  assert.deepEqual(s.names().filter((name) => name === 'go'), [])
  const [[, { channels }]] = s.stored
  // The bar is filled with silence after the last sound.
  assert.deepEqual([channels[0].length, channels[0][1000], channels[0][BAR - 1]], [BAR, 0.5, 0])
})

test('an input that was lost leaves what came before it', async () => {
  const s = stage({ played: () => 0.5, answers: ready, lost: true })
  s.take.begin()
  await s.to(BAR + RATE)
  s.take.finish()
  await s.to(3 * BAR)
  assert.deepEqual(s.log.filter(([name]) => name === 'go'), [['go', 25]])
  const [[, { channels }]] = s.stored
  assert.deepEqual([channels[0][0], channels[0][RATE / 2], channels[0][BAR - 1]], [0.5, 0.5, 0])
})

test('notes for a cell that plays begin at once, and are stored without a launch', async () => {
  const s = stage({ request: { sounds: 0, keys: 1, adds: 20, joined: 1 }, answers: ready })
  s.take.begin()
  s.take.heard({ time: 0, made: 0.01, position: 0 })
  await s.to(1000)
  assert.deepEqual(s.log.filter(([name]) => name === 'began'), [['began', true]])
  s.take.finish()
  await s.to(2 * RATE)
  assert.deepEqual(s.names().slice(-2), ['notes end', 'done'])
  assert.ok(!s.names().includes('go') && !s.names().includes('stop'))
})

test('two keyboards begin and end together, and one of them can add to a cell while the other fills a new one', async () => {
  const two = stage({ request: { sounds: 0, keys: 1, fixed: 2, more: [2, 0, 0] }, answers: ready })
  two.take.begin()
  await two.to(3 * BAR)
  assert.deepEqual(two.log.filter(([name]) => name === 'stop' || name === 'loop'), [['stop', 1], ['stop', 2], ['loop', 2]])

  const mixed = stage({ request: { sounds: 0, keys: 1, adds: 20, joined: 1, more: [2, 0, 0] }, answers: ready })
  mixed.take.begin()
  await mixed.to(BAR + RATE)
  assert.deepEqual(mixed.batches, [[['go', 20], ['stop', 2]]])
  assert.deepEqual(mixed.log.filter(([name]) => name === 'stop' || name === 'go' || name === 'began'), [['go', 20], ['stop', 2], ['began', false]])
  mixed.take.finish()
  await mixed.to(3 * BAR)
  assert.equal(mixed.names().filter((name) => name === 'loop').length, 1)

  const adding = stage({ request: { sounds: 0, keys: 1, adds: 20, more: [2, 21, 0] }, answers: ready })
  adding.take.begin()
  await adding.to(BAR + RATE)
  assert.deepEqual(adding.batches, [[['go', 20], ['go', 21]]])
  assert.deepEqual(adding.log.filter(([name]) => name === 'go'), [['go', 20], ['go', 21]])
  adding.take.finish()
  await adding.to(3 * BAR)
  assert.ok(!adding.names().includes('loop') && adding.names().includes('done'))

  const refused = stage({ request: { sounds: 0, keys: 1, adds: 20, more: [2, 21, 0] }, answers: ({ id }) => (id === 21 ? { code: 3 } : undefined) })
  refused.take.begin()
  await refused.to(1000)
  assert.deepEqual(refused.log.filter(([name]) => name === 'cancel'), [['cancel', 1]])

  const mismatched = stage({
    request: { sounds: 0, keys: 1, adds: 20, more: [2, 21, 0] },
    answers: ({ id }) => ({ code: 0, frame: id === 20 ? BAR : 2 * BAR, beat: 0, seq: id, latency: 0 }),
  })
  mismatched.take.begin()
  await mismatched.to(1000)
  assert.deepEqual(mismatched.log.filter(([name]) => name === 'cancel'), [['cancel', 1], ['cancel', 2]])
  assert.equal(mismatched.reports.length, 1)
  assert.equal(refused.reports.length, 1)
})

test('ten minutes of stereo reach the engine during recording and launch on the requested bar', async () => {
  const rate = 8000
  const frames = rate * 600
  const half = rate / 2
  const channels = [new Float32Array(frames).fill(0.25), new Float32Array(frames).fill(-0.5)]
  let piece, stored, loop, launched, provided
  let at = 0
  let fed = 0
  const reports = []
  const recorder = {
    start(_, receive) { piece = receive },
    soFar: () => ({ startTime: 0, channels: channels.map((c) => c.subarray(0, at)) }),
    stop: async () => ({ startTime: 0, channels }),
  }
  const take = createCellTake({
    audio: {
      sampleRate: () => rate,
      launch({ action, grid }) {
        if (action === 'go') launched = [grid, at]
        return { code: 0, frame: 0, latency: 0, beat: 0 }
      },
      dropSample() {},
      provide(id) { provided = take.sample(id).channels[0].length },
      patch(id, offset, parts) {
        assert.ok(offset + parts[0].length <= provided)
        assert.equal(parts[0][0], 0.25)
        assert.equal(parts[1][0], -0.5)
      },
    },
    recorder: () => recorder,
    app: {
      request: () => Object.values(REQUEST),
      routes: () => [{ track: 1, channels: [0, 1] }],
      began: () => true,
      loop(ids, seconds) { loop = [ids, seconds]; return [21] },
      done() {}, accepted() {},
    },
    stream: {
      begin: () => 5,
      resize: (id, n) => n > fed,
      feed(id, parts) { fed += parts[0].length },
      cancel() {},
    },
    keep: { begin() {}, piece() {} },
    importSample: () => assert.fail('should not import a whole take at the bar'),
    store: (made) => { stored = made },
    plan() {}, again() {}, report: (error) => reports.push(error),
    delay: () => 0, now: () => at / rate, wait: async () => {},
  })
  await take.begin()
  while (at < frames - half) {
    at += half
    piece(at - half, channels.map((c) => c.subarray(at - half, at)))
  }
  assert.equal(fed, frames - half)
  at = frames - rate / 10
  await take.finish()
  assert.deepEqual(reports, [])
  assert.deepEqual(loop, [[5], 600])
  assert.deepEqual(launched, ['bar', at])
  assert.equal(fed, frames)
  assert.deepEqual(stored[0][1].channels, channels)
})

test('marks in a recorded cell follow the first beat and omit the count-in', async () => {
  const s = stage({ gaps: [{ at: 100, frames: 60 }, { at: BAR - RATE + LATE + 40, frames: 120 }] })
  await s.to(RATE)
  const begun = s.take.begin()
  await s.to(2 * BAR - 6000)
  await begun
  s.take.finish()
  await s.to(3 * BAR)
  assert.deepEqual(s.log.find(([name]) => name === 'marks'), ['marks', [5], [{ at: 40, frames: 120 }]])
})
