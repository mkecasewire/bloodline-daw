// The audio-thread processor under a minimal AudioWorkletGlobalScope, with the real engine.wasm.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { beforeEach, test } from 'node:test'
import { planSender } from './audio.js'
import { Engine } from './engine.js'
import { withoutTracks } from './wasm.js'
import { renderMix } from './wav.js'

const RATE = 48000
const BLOCK = 128
const wasm = await readFile(new URL('../dist/engine.wasm', import.meta.url))

let posted
let Player
globalThis.sampleRate = RATE
globalThis.currentFrame = 0
globalThis.AudioWorkletProcessor = class {
  port = { postMessage: (message) => posted.push(message) }
}
globalThis.registerProcessor = (name, type) => {
  assert.equal(name, 'bloodline-engine')
  Player = type
}
await import('./worklet.js')

beforeEach(() => {
  posted = []
})

const PLAN = Float64Array.from([
  2, 120, 4, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0,
  1, 1, 0, 1, 0, 1,
  0, 5, 0, 0, 1, 1, 0, 0, 1,
  0,
])

function player(bytes = wasm) {
  const made = new Player({ processorOptions: { wasm: bytes } })
  return {
    made,
    send: (message) => made.port.onmessage({ data: message }),
    // `input` gives the channels of each block, none while nothing is connected.
    render(blocks, input = () => []) {
      let last
      for (let i = 0; i < blocks; i++) {
        last = [new Float32Array(BLOCK).fill(9), new Float32Array(BLOCK).fill(9)]
        made.process([input(i)], [last])
      }
      return last
    },
  }
}

/** A player holding one second of 0.5 as sample 5, sent after the plan that uses it. */
function loaded() {
  const p = player()
  p.send({ type: 'plan', words: PLAN })
  p.send({ type: 'begin', id: 5, channels: 1, frames: RATE })
  for (let at = 0; at < RATE; at += 16000) {
    p.send({ type: 'write', id: 5, at, parts: [new Float32Array(16000).fill(0.5)] })
  }
  assert.deepEqual(posted, [{ type: 'answer', ok: true }, ...Array(3).fill({ type: 'answer', ok: true, position: 0 })])
  posted = []
  return p
}

test('plays samples and reports about 30 times a second', () => {
  const p = loaded()
  p.send({ type: 'play', at: 0, seq: 1 })
  assert.deepEqual(
    posted.map(({ seq, position, playing }) => ({ seq, position, playing })),
    [{ seq: 1, position: 0, playing: true }],
  )
  const [left, right] = p.render(RATE / BLOCK / 2)
  assert.deepEqual([left[0], right[127]], [0.5, 0.5])
  assert.ok(posted.length >= 14 && posted.length <= 17, `${posted.length} reports in half a second`)
  const { position, peaks } = posted.at(-1)
  assert.ok(position > 0.45 && position <= 0.5)
  assert.deepEqual([...peaks], [0.5, 0.5, 0.5, 0.5])
})

test('stop reports at once, then falls silent and stops reporting', () => {
  const p = loaded()
  p.send({ type: 'play', at: 0, seq: 1 })
  p.render(10)
  posted = []
  p.send({ type: 'stop', seq: 2 })
  assert.deepEqual([posted[0].seq, posted[0].playing], [2, false])
  assert.equal(p.render(100)[0][0], 0)
  assert.deepEqual([...posted.at(-1).peaks], [0, 0, 0, 0])
  posted = []
  p.render(400)
  assert.deepEqual(posted, [])
})

test('reports go on between echoes after a stop, and end with them', () => {
  const p = loaded()
  // One echo after a second, on the only track.
  const words = [...PLAN.slice(0, 26), 9, 0, 0, 3, 6, 0, 1, 0, 20, 20000, 0, 50, ...PLAN.slice(26)]
  words[9] = 1
  words[10] = 6
  p.send({ type: 'plan', words: Float64Array.from(words) })
  p.send({ type: 'play', at: 0, seq: 1 })
  p.render(40)
  p.send({ type: 'stop', seq: 2 })
  p.render(100)
  posted = []
  p.render(300)
  assert.ok(posted.some(({ peaks }) => peaks[0] > 0.2))
  p.render(2000)
  posted = []
  p.render(400)
  assert.deepEqual(posted, [])
})

test('seek reports the new position while stopped', () => {
  const p = loaded()
  p.send({ type: 'seek', at: 0.25, seq: 3 })
  assert.deepEqual([posted[0].seq, posted[0].position, posted[0].playing], [3, 0.25, false])
})

test('bad messages are answered, not fatal', () => {
  const p = loaded()
  p.send({ type: 'plan', words: Float64Array.of(1, 2) })
  p.send({ type: 'begin', id: 6, channels: 3, frames: 10 })
  p.send({ type: 'write', id: 99, at: 0, parts: [new Float32Array(4)] })
  p.send({ type: 'drop', id: 99 })
  assert.deepEqual(posted, [
    { type: 'refused', code: 2 },
    { type: 'answer', ok: false },
    { type: 'answer', ok: false, position: 0 },
  ])
  posted = []
  p.send({ type: 'play', at: 0, seq: 1 })
  assert.equal(p.render(4)[0][0], 0.5)
})

test('audio that arrives during playback is taken in one chunk per block, in order', () => {
  const p = loaded()
  p.send({ type: 'play', at: 0, seq: 1 })
  posted = []
  const answers = () => posted.filter(({ type }) => type === 'answer').map(({ ok }) => ok)
  p.send({ type: 'begin', id: 6, channels: 1, frames: 32000 })
  for (const at of [0, 16000]) p.send({ type: 'write', id: 6, at, parts: [new Float32Array(16000)] })
  p.send({ type: 'write', id: 99, at: 0, parts: [new Float32Array(4)] })
  assert.deepEqual(answers(), [])
  p.render(1)
  assert.deepEqual(answers(), [true])
  p.render(3)
  assert.deepEqual(answers(), [true, true, true, false])
})

test('a sample dropped before it was taken in is gone', () => {
  const p = loaded()
  p.send({ type: 'play', at: 0, seq: 1 })
  p.send({ type: 'begin', id: 6, channels: 1, frames: 4 })
  p.send({ type: 'drop', id: 6 })
  p.render(2)
  posted = []
  p.send({ type: 'write', id: 6, at: 0, parts: [new Float32Array(4)] })
  p.render(1)
  assert.deepEqual(posted.map(({ type, ok }) => [type, ok]), [['answer', false]])
})

test('a dropped sample that still sounds goes when it has ended, or at once for one that needs the room', () => {
  const held = (p) => !!p.made.engine.x.bl_sample_drop(p.made.engine.handle, 5)
  const p = loaded()
  p.send({ type: 'play', at: 0, seq: 1 })
  p.render(4)
  // The plan still plays it. Another one comes 0.4 seconds later, and what is deleted then fades out.
  p.send({ type: 'drop', id: 5 })
  assert.equal(p.render(150)[0][0], 0.5)
  p.send({ type: 'plan', words: PLAN.map((word, i) => i === 13 ? 2 : i === 27 ? 99 : word) })
  p.render(100)
  assert(!held(p))
  for (const [message, there] of [[{ type: 'begin', id: 6, channels: 1, frames: 4 }, true], [{ type: 'begin', id: 6, channels: 1, frames: 4, force: true }, false], [{ type: 'drop', id: 5, now: true }, false]]) {
    posted = []
    const q = loaded()
    q.send({ type: 'play', at: 0, seq: 1 })
    q.render(4)
    q.send({ type: 'drop', id: 5 })
    q.send(message)
    q.render(4)
    assert.equal(held(q), there)
  }
})

test('a trap gives silence and one error', () => {
  const p = loaded()
  p.send({ type: 'play', at: 0, seq: 1 })
  p.render(2)
  posted = []
  p.made.engine.x = { bl_render: () => { throw new WebAssembly.RuntimeError('unreachable') } }
  assert.deepEqual([...p.render(1)[0]], Array(BLOCK).fill(0))
  p.render(3)
  p.send({ type: 'stop', seq: 2 })
  assert.deepEqual(posted, [{ type: 'failed', message: 'unreachable' }])
})

test('an unusable module is reported', () => {
  const p = player(new Uint8Array([1, 2, 3]))
  p.send({ type: 'play', at: 0, seq: 1 })
  assert.deepEqual(posted.map(({ type }) => type), ['failed'])
})

test('a fresh worklet rejects stale material and the host recovers with one whole plan', () => {
  let p = player()
  let now = 0
  const reads = []
  const sender = planSender(
    (material) => {
      reads.push(material)
      if (!material) return PLAN
      const small = PLAN.slice(0, 26)
      small[14] = small[15] = 0
      return small
    },
    (words, serial) => p.send({ type: 'plan', words, serial }),
    () => now,
  )
  sender.update()
  p = player()
  now = 5
  sender.update()
  sender.update()
  assert.deepEqual(posted, [{ type: 'refused', code: 11, serial: 2 }, { type: 'refused', code: 11, serial: 3 }])
  for (const message of posted.splice(0)) assert.ok(sender.recover(message.serial))
  assert.deepEqual(reads, [0, 1, 1, 0])
  assert.deepEqual(posted, [])
  assert.equal(sender.recover(4), false, 'a refused whole plan is reported, never retried')
  now = 10
  sender.update()
  assert.deepEqual(reads, [0, 1, 1, 0, 1])
  assert.deepEqual(posted, [])
})

test('a count gives the context frame where the song starts, even inside a block', () => {
  const p = loaded()
  globalThis.currentFrame = 0
  p.send({ type: 'count', at: 0, beats: 1, seq: 7 })
  assert.deepEqual(posted, [])
  // Message time and the start of the next render quantum can differ.
  globalThis.currentFrame = 10 * BLOCK
  const [click] = p.render(1)
  const wait = RATE / 2
  assert.deepEqual(posted[0], { type: 'count', seq: 7, frame: 10 * BLOCK + wait, latency: 0 })
  assert.ok(click[1] > 0)
  const [left, right] = p.render(Math.floor(wait / BLOCK))
  assert.equal(posted.filter((m) => m.type === 'count').length, 1)
  assert.equal(posted.at(-1).seq, 7)
  assert.equal(posted.at(-1).position, 0)
  for (const channel of [left, right]) {
    const start = wait % BLOCK
    assert.equal(channel[start - 1], 0)
    assert.equal(channel[start], 0.5)
  }
})

test('invalid counts return -1 without wrapping the beat count or starting playback', () => {
  const p = loaded()
  globalThis.currentFrame = BLOCK
  for (const [at, beats] of [[NaN, 1], [-1, 1], [0, -1], [0, 1.3], [0, 2 ** 32 + 1]]) {
    p.send({ type: 'count', at, beats, seq: 8 })
    assert.ok(p.render(1)[0].every((x) => x === 0))
    assert.deepEqual(posted[0], { type: 'count', seq: 8, frame: -1, latency: 0 })
    posted = []
  }
})

test('without a count-in the song begins at the next frame', () => {
  const p = loaded()
  globalThis.currentFrame = 3 * BLOCK
  p.send({ type: 'count', at: 0, beats: 0, seq: 8 })
  const [left] = p.render(1)
  assert.deepEqual(posted[0], { type: 'count', seq: 8, frame: 3 * BLOCK + 1, latency: 0 })
  assert.deepEqual([...left.subarray(0, 3)], [0, 0.5, 0.5])
})

test('a counted song says how long the count goes on, and stops where it was asked to', () => {
  const p = loaded()
  globalThis.currentFrame = 0
  p.send({ type: 'count', at: 0, beats: 1, until: 0.25, seq: 7 })
  p.render(1)
  assert.equal(posted.at(-1).wait, 0.5)
  for (let i = 1; i < (0.9 * RATE) / BLOCK; i++) {
    globalThis.currentFrame = i * BLOCK
    p.render(1)
  }
  const states = posted.filter((m) => m.type === 'state')
  assert.ok(states.some((m) => m.playing && !m.wait && m.position > 0.1))
  const end = states.find((m) => !m.playing)
  assert.ok(end && end.position > 0.23 && end.position <= 0.25 && !states.at(-1).playing)
})

test('a stop before the next process cancels the pending count', () => {
  const p = loaded()
  p.send({ type: 'count', at: 0, beats: 4, seq: 1 })
  p.send({ type: 'stop', seq: 2 })
  assert.ok(p.render(1)[0].every((x) => x === 0))
  assert.deepEqual(posted[0], { type: 'count', seq: 1, frame: -1, latency: 0 })
  assert.equal(posted.length, 2)
  assert.equal(posted[1].seq, 2)
  assert.equal(posted[1].playing, false)
})

/** The stage of `loaded` with a cell of sample 5 at half volume, half a second long, on track 1 and in row 10. */
function withCell(material = 2) {
  const words = Float64Array.from([...PLAN, 0, 10, 20, 5, 0, 0.5, 0.5, 0, 0, 0, 1, 0, 0])
  words[13] = material
  words[19] = 1
  return words
}

test('a launch is answered with the frame and the beat of the bar, and heard from there', () => {
  const p = loaded()
  p.send({ type: 'plan', words: withCell() })
  p.send({ type: 'play', at: 0, seq: 1 })
  p.render(10)
  posted = []
  globalThis.currentFrame = 5000
  p.send({ type: 'launch', seq: 1, action: 0, id: 20, expected: 0, grid: 1, at: 0 })
  p.send({ type: 'launch', seq: 2, action: 0, id: 99, expected: 0, grid: 1, at: 0 })
  assert.deepEqual(posted, [])
  p.render(1)
  const beat = RATE / 2
  assert.deepEqual(posted.slice(0, 2), [
    { type: 'launch', seq: 1, code: 0, frame: 5000 + beat - 10 * BLOCK, beat: 1, asked: 5000, latency: 0 },
    { type: 'launch', seq: 2, code: 4, frame: -1, beat: 0, asked: 5000, latency: 0 },
  ])
  assert.deepEqual([...posted[2].launches], [1, 0, 0, 1, 20, 1])
  // The switch falls inside the last of these blocks.
  const [left] = p.render(Math.floor(beat / BLOCK) - 10)
  const at = beat % BLOCK
  assert.equal(left[at - 1], 0.5)
  assert.ok(left[at] > 0.5)
  assert.equal(p.render(3)[0][0], 0.25)
  p.render(20)
  assert.deepEqual([...posted.at(-1).launches].slice(0, 2), [1, 20])
})

test('a launch waits for a stop to finish, starts the song, and a newer transport command takes it back', () => {
  const p = loaded()
  p.send({ type: 'plan', words: withCell() })
  p.send({ type: 'play', at: 0, seq: 1 })
  p.render(10)
  p.send({ type: 'stop', seq: 2 })
  posted = []
  p.send({ type: 'launch', seq: 1, action: 1, id: 10, expected: 0, grid: 2, at: 0.25 })
  p.render(1)
  assert.deepEqual(posted, [])
  p.render(3)
  assert.deepEqual([posted[0].type, posted[0].code, posted[0].beat], ['launch', 0, 0.5])
  assert.deepEqual([posted[1].playing, posted[1].position], [true, 0.25])
  posted = []
  p.send({ type: 'launch', seq: 2, action: 5, id: 0, expected: 0, grid: 0, at: 0 })
  p.send({ type: 'stop', seq: 3 })
  assert.deepEqual(posted[0], { type: 'launch', seq: 2, code: 2, frame: -1, beat: 0, asked: 5000, latency: 0 })
  p.render(20)
  assert.equal(posted.at(-1).launches, undefined)
})

test('launches in one message all wait for a stop to finish and then start the song on one frame', () => {
  const p = loaded()
  // A second track with the same cell in the same row, and one in the next row.
  const words = withCell()
  p.send({ type: 'plan', words: Float64Array.from([...words, 0, 11, 21, 5, 0, 0.5, 0.25, 0, 0, 0, 1, 0, 0]).map((x, i) => (i === 19 ? 2 : x)) })
  p.send({ type: 'play', at: 0, seq: 1 })
  p.render(10)
  p.send({ type: 'stop', seq: 2 })
  posted = []
  const ask = (seq, action, id) => ({ seq, action, id, expected: 0, grid: 0, at: 0.25 })
  p.send({ type: 'launches', all: [ask(1, 0, 99), ask(2, 0, 20), ask(3, 0, 21)] })
  p.render(1)
  assert.deepEqual(posted, [])
  p.render(3)
  const answers = posted.filter(({ type }) => type === 'launch')
  assert.deepEqual(answers.map(({ seq, code }) => [seq, code]), [[1, 4], [2, 0], [3, 0]])
  assert.deepEqual([answers[1].frame, answers[1].beat], [answers[2].frame, 0.5])
  // The last one for a track is the one that is heard.
  assert.equal(p.render(3)[0][0], 0.125)
})

test('switches that come by themselves are reported once, with their frame on the clock of the context', () => {
  const p = loaded()
  // Two cells of half a second, each followed by the next one, and the second row at 60 bpm.
  const cells = [0, 10, 20, 5, 0, 0.5, 0.5, 0, 0, 0, 1, 0, 0, 0, 11, 21, 5, 0, 0.5, 0.25, 0, 0, 0, 1, 0, 0]
  const words = Float64Array.from([...PLAN, ...cells, 2, 2, 0, 10, 0, 0, 0, 0, 0, 0, 11, 60, 0, 0, 0, 0, 0, 0, 1, 1, 2, 0, 0, 1, 1, 1, 2, 0, 0])
  words[14] = 1 + 3 + 14 + 12
  words[19] = 2
  p.send({ type: 'plan', words })
  globalThis.currentFrame = 0
  p.send({ type: 'launch', seq: 1, action: 0, id: 20, expected: 0, grid: 0, at: 0 })
  const heard = []
  for (let i = 0; i < 400; i++) {
    p.render(1)
    globalThis.currentFrame += BLOCK
  }
  const { frame } = posted.find((x) => x.type === 'launch')
  for (const x of posted) if (x.switches) for (let i = 1; i < x.switches.length; i += 4) heard.push([...x.switches.slice(i, i + 4)])
  assert.ok(heard.length >= 2)
  assert.deepEqual(heard[0], [1, 21, frame + RATE / 2, 1])
  assert.deepEqual(heard[1], [1, 20, frame + RATE, 2])
  // A row at another tempo is reported when it starts.
  posted = []
  p.send({ type: 'launch', seq: 2, action: 1, id: 11, expected: 0, grid: 0, at: 0 })
  for (let i = 0; i < 20; i++) {
    p.render(1)
    globalThis.currentFrame += BLOCK
  }
  assert.equal(posted.find((x) => x.switches)?.switches[0], 60)
})

// Unison, one voice, the sub, the pitch envelope the LFOs and the pressure of the Synth, at rest.
const REST = [1, 15, 0.5, 0, 0, 0, 0, 0, 0, 0.2, 0, 0.3, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]
function withSynth() {
  const p = player()
  // One track with the synth at its defaults, and no clips.
  const params = [0.0, 0.0, 8.0, 0.5, 0.5, 0.0, 4000.0, 0.1, 0.0, 0.005, 0.5, 0.5, 0.3, 0.005, 0.5, 0.8, 0.3, 5.0, 0.0, 0.0, 0.0, 0.7, 0.2, ...REST]
  const words = [...PLAN.slice(0, 26), 9, 0, 1, 101, params.length, 0, ...params, 0]
  words[9] = 1
  words[10] = params.length
  words[15] = 0
  p.send({ type: 'plan', words: Float64Array.from(words) })
  p.render(20)
  return p
}

test('a key played by hand sounds in the next block of a stopped song and moves its meter', () => {
  const p = withSynth()
  assert.deepEqual(posted, [])
  p.send({ type: 'live', track: 1, pitch: 60, velocity: 0.8, on: true })
  assert.ok(p.render(1)[0].some((x) => x !== 0))
  p.render(40)
  const { peaks, playing } = posted.at(-1)
  assert.ok(peaks[2] > 0.01 && !playing)
  p.send({ type: 'live', track: 1, pitch: 60, velocity: 0, on: false })
  p.render(4000)
  posted = []
  p.render(400)
  assert.deepEqual(posted, [])
  // Nonsense is ignored.
  p.send({ type: 'live', track: 7, pitch: NaN, velocity: 'x', on: true })
  assert.equal(p.render(1)[0][0], 0)
})

test('at rest the audio thread lets the instrument of a song run on the side until nothing is left to do', () => {
  const { engine } = withSynth().made
  assert.equal(engine.x.bl_warm_step(engine.handle), 0)
})

/** Runs `action` while each block of the engine takes `cost()` milliseconds of a made-up clock. */
function withClock(cost, action) {
  const { now } = Date
  let time = 0
  Date.now = () => Math.floor(time)
  try {
    action((p) => {
      const { engine } = p.made
      const render = engine.render.bind(engine)
      engine.render = (frames) => {
        render(frames)
        time += cost()
      }
    })
  } finally {
    Date.now = now
  }
}

test('on a slow computer something gives way each second, until the song is at rest', () => {
  let cost = 2.5
  withClock(() => cost, (slow) => {
    const p = loaded()
    // Two saturators on the only track.
    const settings = [0, 12, 20000, 0, 100]
    const words = [...PLAN.slice(0, 26), 9, 0, 0, 6, 5, 0, 10, 0, 0, 6, 5, 0, ...settings, ...settings, ...PLAN.slice(26)]
    words[9] = 2
    words[10] = 10
    p.send({ type: 'plan', words: Float64Array.from(words) })
    slow(p)
    const shed = () => posted.filter(({ type }) => type === 'shed').map(({ what }) => what)
    const second = RATE / BLOCK
    p.render(2 * second)
    assert.deepEqual(shed(), [], 'nothing plays')
    p.send({ type: 'play', at: 0, seq: 1 })
    p.render(second)
    assert.deepEqual(shed(), ['effects'], 'no voices to save, so the first step is an effect')
    p.render(3 * second)
    assert.deepEqual(shed(), ['effects', 'effects'], 'and then there is nothing left')
    cost = 0.1
    p.render(3 * second)
    assert.deepEqual(shed(), ['effects', 'effects'], 'it stays that way while the song plays')
    p.send({ type: 'stop', seq: 2 })
    p.render(10 * second)
    assert.deepEqual(shed(), ['effects', 'effects', ''])
  })
})

test('an export does not hear what gave way during playback', async () => {
  const { Engine } = await import('./engine.js')
  const { renderMix } = await import('./wav.js')
  const settings = [0, 12, 20000, 0, 100]
  const words = Float64Array.from([...PLAN.slice(0, 26), 9, 0, 0, 6, 5, 0, ...settings, ...PLAN.slice(26)])
  words[9] = 1
  words[10] = 5
  const module = new WebAssembly.Module(wasm)
  const mix = async () => {
    const engine = new Engine(module, RATE)
    engine.begin(5, 1, RATE)
    for (let at = 0; at < RATE; at += 16000) engine.write(5, at, [Float32Array.from({ length: 16000 }, (_, i) => 0.4 * Math.sin(i / 9))])
    return renderMix(engine, words, RATE)
  }
  const before = await mix()
  const live = new Engine(module, RATE)
  live.plan(words)
  live.x.bl_play(live.handle, 0)
  assert.equal(live.x.bl_shed(live.handle, 8), 2)
  live.render(4096)
  assert.deepEqual(await mix(), before)
})

test('both wheels reach a live instrument, leave transport alone and refuse invalid values', () => {
  const bent = withSynth()
  const modulated = withSynth()
  const reference = withSynth()
  bent.send({ type: 'wheels', track: 1, bend: 1, modulation: 0, pressure: 0 })
  for (const player of [bent, modulated, reference]) {
    player.send({ type: 'live', track: 1, pitch: 69, velocity: 1, on: true })
  }
  modulated.send({ type: 'wheels', track: 0x100000001, bend: -1, modulation: 1, pressure: 0 })
  modulated.send({ type: 'wheels', track: 1, bend: NaN, modulation: 1, pressure: 0 })
  modulated.send({ type: 'wheels', track: 1, bend: 1, modulation: Infinity, pressure: 0 })
  const plain = reference.render(20)
  assert.deepEqual(modulated.render(20), plain)
  assert.notDeepEqual(bent.render(20), plain)
  modulated.send({ type: 'wheels', track: 1, bend: 0, modulation: 1, pressure: 0 })
  assert.notDeepEqual(modulated.render(40), reference.render(40))
  const pressed = withSynth()
  const loose = withSynth()
  for (const player of [pressed, loose]) player.send({ type: 'live', track: 1, pitch: 69, velocity: 1, on: true })
  pressed.send({ type: 'wheels', track: 1, bend: 0, modulation: 0, pressure: NaN })
  assert.deepEqual(pressed.render(20), loose.render(20))
  pressed.send({ type: 'wheels', track: 1, bend: 0, modulation: 0, pressure: 1 })
  assert.notDeepEqual(pressed.render(40), loose.render(40))
  assert.ok(posted.every(message => message.type === 'state' && !message.playing))
})

test('reports carry what the watched effect does, and nothing once none is watched', () => {
  const p = loaded()
  // The plan with a limiter, device 9, on its track.
  const words = Float64Array.from([...PLAN.slice(0, 26), 9, 0, 0, 6, 5, 0, 0, 12, 20000, 0, 100, ...PLAN.slice(26)])
  words[9] = 1
  words[10] = 5
  p.send({ type: 'plan', words })
  p.send({ type: 'play', at: 0, seq: 1 })
  p.render(40)
  assert.ok(posted.every((message) => message.effect === undefined))
  p.send({ type: 'watch', device: 9 })
  p.render(40)
  const { effect } = posted.at(-1)
  assert.equal(effect.device, 9)
  assert.equal(effect.values.length, 70)
  assert.ok(Math.abs(effect.values[1] + 6.02) < 0.1, `${effect.values[1]} dB for a sound of 0.5`)
  p.send({ type: 'watch', device: 0 })
  assert.equal(posted.at(-1).effect, undefined)
  p.send({ type: 'watch', device: 'x' })
  assert.equal(posted.at(-1).effect, undefined)
})

test('reports carry what the Meters panel looks at, and nothing once it is closed', () => {
  const p = loaded()
  p.send({ type: 'plan', words: PLAN })
  p.send({ type: 'play', at: 0, seq: 1 })
  p.send({ type: 'view', sources: [0, 1] })
  p.render(100)
  const { views } = posted.at(-1)
  assert.deepEqual(views.map((values) => [values[0], values.length]), [[0, 645], [1, 645]])
  assert.ok(Math.abs(views[0][8] + 6.02) < 0.1, `${views[0][8]} dB for a sound of 0.5`)
  p.send({ type: 'view', sources: [0], anew: true })
  assert.equal(posted.at(-1).views[0][1], 0)
  p.send({ type: 'view', sources: [] })
  assert.equal(posted.at(-1).views, undefined)
})

test('listening to one side changes the speakers and not what is recorded or exported', () => {
  const p = loaded()
  // The track panned to the left.
  const words = PLAN.slice()
  words[22] = -1
  p.send({ type: 'plan', words })
  p.send({ type: 'outlets', sources: [{ track: 0, after: true }], later: 0 })
  p.send({ type: 'play', at: 0, seq: 1 })
  const block = () => {
    const [out, song] = [0, 1].map(() => [new Float32Array(BLOCK), new Float32Array(BLOCK)])
    p.made.process([[]], [out, song])
    return [...out, ...song].map((side) => side[BLOCK - 1])
  }
  for (let i = 0; i < 20; i++) block()
  const [left, right] = block()
  assert.ok(left > 0.4 && Math.abs(right) < 1e-6, `${left} and ${right}`)
  p.send({ type: 'ears', way: 1 })
  assert.deepEqual(block(), [left / 2 + right / 2, left / 2 + right / 2, left, right].map(Math.fround))
  p.send({ type: 'ears', way: 0 })
  block()
  assert.deepEqual(block(), [left, right, left, right])
})

test('a sound of +40 dB is faded out for the speakers, with a report first, and not in what is recorded or exported', async () => {
  const p = loaded()
  p.send({ type: 'outlets', sources: [{ track: 0, after: true }], later: 0 })
  for (let at = 0; at < RATE; at += 16000) p.send({ type: 'write', id: 5, at, parts: [new Float32Array(16000).fill(100)] })
  p.send({ type: 'play', at: 0, seq: 1 })
  posted = []
  const [heard, recorded] = [[], []]
  const run = (blocks) => {
    for (let i = 0; i < blocks; i++) {
      const [out, song] = [0, 1].map(() => [new Float32Array(BLOCK), new Float32Array(BLOCK)])
      p.made.process([[]], [out, song])
      heard.push(...out[0])
      recorded.push(...song[0])
    }
  }
  run(40)
  assert.ok(heard[100] === 100 && heard.slice(0.015 * RATE).every((x) => x === 0))
  assert.ok(recorded.slice(BLOCK).every((x) => x === 100))
  const at = posted.findIndex(({ type }) => type === 'tooLoud')
  assert.equal(posted[at - 1].peaks[2], 100)
  assert.equal(posted.filter(({ type }) => type === 'tooLoud').length, 1)
  p.send({ type: 'goOn' })
  run(40)
  assert.equal(posted.filter(({ type }) => type === 'tooLoud').length, 2)
  p.send({ type: 'guard', on: false })
  run(4)
  assert.equal(heard.at(-1), 100)
  // An export has the engine without the worklet.
  const engine = new Engine(new WebAssembly.Module(wasm), RATE)
  engine.begin(5, 1, RATE)
  engine.write(5, 0, [new Float32Array(RATE).fill(100)])
  const { peak } = await renderMix(engine, PLAN, RATE)
  assert.equal(peak, 100)
})

test('evening out the room changes the speakers and not what is recorded or measured', () => {
  const run = (sides) => {
    posted = []
    const p = loaded()
    p.send({ type: 'evenOut', sides })
    p.send({ type: 'outlets', sources: [{ track: 0, after: true }], later: 0 })
    p.send({ type: 'measure', action: 1 })
    p.send({ type: 'play', at: 0, seq: 1 })
    const [heard, recorded] = [[], []]
    for (let i = 0; i < 60; i++) {
      const [out, song] = [0, 1].map(() => [new Float32Array(BLOCK), new Float32Array(BLOCK)])
      p.made.process([[]], [out, song])
      heard.push(...out[0])
      recorded.push(...song[0], ...song[1])
    }
    return { heard, recorded, meters: posted.map(({ peaks, measured }) => [[...(peaks ?? [])], [...(measured ?? [])]]) }
  }
  const off = run(null)
  const on = run([[[60, -9, 0.5]], [[60, -9, 0.5]]])
  assert.ok(on.heard.some((x, i) => Math.abs(x - off.heard[i]) > 0.05))
  assert.ok(off.recorded.some((x) => x > 0.4) && off.meters.length > 3)
  assert.deepEqual(on.recorded, off.recorded)
  assert.deepEqual(on.meters, off.meters)
})

test('evening out the room leaves the second output alone', () => {
  const run = (sides) => {
    posted = []
    const p = loaded()
    p.send({ type: 'evenOut', sides })
    p.send({ type: 'second', what: 2, marks: [] })
    p.send({ type: 'play', at: 0, seq: 1 })
    const heard = [[], [], []]
    for (let i = 0; i < 60; i++) {
      const outs = heard.map(() => [new Float32Array(BLOCK), new Float32Array(BLOCK)])
      p.made.process([[]], outs)
      outs.forEach((sides, n) => heard[n].push(...sides[0]))
    }
    return heard
  }
  const off = run(null)
  const on = run([[[60, -9, 0.5]], [[60, -9, 0.5]]])
  assert.ok(on[0].some((x, i) => Math.abs(x - off[0][i]) > 0.05))
  assert.ok(off[2].some((x) => x > 0.4))
  assert.deepEqual(on[2], off[2])
})

test('the input is heard through its track only when asked, and silence follows when it goes', () => {
  const p = loaded()
  const voice = () => [new Float32Array(BLOCK).fill(0.25)]
  assert.equal(p.render(10, voice)[0][BLOCK - 1], 0)
  assert.deepEqual(posted, [])
  p.send({ type: 'hear', inputs: [{ track: 1, left: 0, right: 1 }] })
  // Mono is heard on both sides, stereo as it is.
  assert.deepEqual(p.render(10, voice).map((side) => side[BLOCK - 1]), [0.25, 0.25])
  const stereo = () => [new Float32Array(BLOCK).fill(0.25), new Float32Array(BLOCK).fill(-0.5)]
  assert.deepEqual(p.render(1, stereo).map((side) => side[5]), [0.25, -0.5])
  p.render(20, voice)
  assert.equal(posted.at(-1).latency, 0)
  assert.equal(posted.at(-1).playing, false)
  // The input goes and comes back.
  assert.deepEqual([...p.render(1)[0]], Array(BLOCK).fill(0))
  assert.equal(p.render(1, voice)[0][0], 0.25)
  p.send({ type: 'hear', inputs: [] })
  p.render(10, voice)
  assert.deepEqual([...p.render(1, voice)[0]], Array(BLOCK).fill(0))
  p.render(100, voice)
  posted = []
  p.render(400, voice)
  assert.deepEqual(posted, [])
})

test('an instrument in the companion is heard through its track until it falls silent', () => {
  const p = loaded()
  const port = {
    postMessage({ serial, data }) {
      new Float32Array(data, 48, BLOCK * 2).fill(port.level)
      this.onmessage({ data: { serial, data } })
    },
    close() {},
    level: 0.25,
  }
  p.render(1)
  p.send({ type: 'played', id: 3, track: 1, port, lead: 2, bpm: 120, beatsPerBar: 4, held: [] })
  p.send({ type: 'live', track: 1, pitch: 60, velocity: 1, on: true })
  const [left] = p.render(12)
  assert.ok(Math.abs(left[100] - 0.25) < 1e-6)
  p.send({ type: 'live', track: 1, pitch: 60, velocity: 0, on: false })
  port.level = 0
  p.render(RATE / BLOCK + 10)
  // The answers come at once here, so the silence at the end takes back the block that was never needed.
  assert.deepEqual(posted.filter(({ type }) => type === 'played'), [{ type: 'played', id: 3, lead: 1 }])
  assert.equal(p.render(1)[0][0], 0)
})

test('a note that sounds outside the engine still tunes the resonators of another track', () => {
  // The second track has the sample and the resonators, which take the notes of the first.
  const notes = [48, 55, 60, 64, 67, 72].flatMap((note) => [note, 0, 100, 0])
  const settings = [0, 1, 48, 0, 1.5, 50, 20, 100, ...notes]
  const plan = Float64Array.from([
    2, 120, 4, 0, 0, 0, 0, 1, 2, 1, settings.length, 0, 0, 1, 1, 1, 0, 0, 0, 0,
    1, 1, 0, 1, 0, 2, 2, 1, 0, 1, 0, 2,
    9, 1, 2, 27, settings.length, 0, ...settings,
    1, 5, 0, 0, 1, 1, 0, 0, 1,
    0, 0,
  ])
  const heard = (...messages) => {
    posted = []
    const p = loaded()
    p.send({ type: 'plan', words: plan })
    for (const message of messages) p.send(message)
    p.send({ type: 'play', at: 0, seq: 1 })
    return [...p.render(40)[0]]
  }
  const plain = heard()
  assert.ok(plain.some((x) => Math.abs(x) > 1e-4))
  const key = { track: 1, pitch: 57, velocity: 1, on: true }
  const tuned = heard({ type: 'live', ...key })
  assert.notDeepEqual(tuned, plain)
  assert.deepEqual(heard({ type: 'lead', ...key }), tuned)
  const played = { type: 'played', id: 3, track: 1, port: { postMessage() {}, close() {} }, lead: 2, bpm: 120, beatsPerBar: 4, held: [] }
  assert.deepEqual(heard(played, { type: 'live', ...key }), tuned)
})

test('Stop releases the pedal and a key lifted between blocks even while the song plays', () => {
  const p = loaded()
  const blocks = []
  const port = {
    postMessage({ data }) {
      const view = new DataView(data)
      const at = 48 + view.getUint32(12, true) * 8
      const moves = at + 16 * view.getUint32(44, true)
      blocks.push([view.getUint32(at + 4, true), view.getFloat32(at + 8, true), view.getUint32(moves, true), view.getUint32(moves + 4, true), view.getFloat64(moves + 8, true)])
    },
    close() {},
  }
  p.send({ type: 'play', at: 0, seq: 1 })
  p.send({ type: 'played', id: 3, track: 1, port, lead: 2, bpm: 120, beatsPerBar: 4, held: [], wheels: [] })
  p.send({ type: 'pedal', track: 1, value: 0.75 })
  p.send({ type: 'live', track: 1, pitch: 60, velocity: 1, on: true })
  p.render(1)
  p.send({ type: 'live', track: 1, pitch: 60, velocity: 0, on: false })
  p.send({ type: 'stop', seq: 2 })
  const pedal = 2 ** 31 + 64
  assert.deepEqual(blocks, [[60, 1, 0, pedal, 0.75], [60, 0, 0, pedal, 0]])
})

test('while a cell plays the main track goes through its plugins outside, and the song stays in time', () => {
  const LEAD = 4
  const LATE = LEAD * BLOCK
  // Track 1 plays sample 5, track 2 has a silent cell of sample 6, and sample 7 stands in for the main track and plugin 50.
  const words = Float64Array.from([
    2, 120, 4, 0, 0, 0, 0, 1, 2, 1, 0, 0, 0, 1, 1, 2, 0, 0, 0, 1,
    1, 1, 0, 1, 0, 2, 2, 1, 0, 1, 0, 2,
    50, 2, 0, 1000, 0, 0,
    0, 5, 0, 0, 1, 1, 0, 0, 1, 2, 7, 0, 0, 1, 1, 0, 0, 1,
    0, 0,
    1, 10, 20, 6, 0, 0.5, 1, 0, 0, 0, 1, 0, 0,
  ])
  const p = player()
  p.send({ type: 'reach', list: [{ device: 50, frames: LATE }] })
  p.send({ type: 'plan', words })
  const wave = Float32Array.from({ length: RATE }, (_, i) => Math.sin(i * 0.01) * 0.25)
  for (const [id, gain] of [[5, 1], [6, 0], [7, 2]]) {
    p.send({ type: 'begin', id, channels: 1, frames: RATE })
    for (let at = 0; at < RATE; at += 16000) p.send({ type: 'write', id, at, parts: [wave.slice(at, at + 16000).map((x) => x * gain)] })
  }
  const asked = []
  let answers = true
  let compared = 0
  const port = { postMessage: (message) => asked.push(message), close: () => (port.closed = true) }
  const heard = []
  const run = (blocks) => {
    for (let i = 0; i < blocks; i++) {
      heard.push(...p.render(1)[0])
      for (const { serial, data, sides } of asked.splice(0)) {
        const sound = new Float32Array(data, 48)
        // Track 2 is silent. Before the gain plugin the bus and track 1 are identical.
        if (compared++ > 2) assert.deepEqual(new Float32Array(sides[0]), sound)
        for (const [k, x] of sound.entries()) sound[k] = x * 2
        if (answers) port.onmessage({ data: { serial, data } })
      }
    }
  }
  p.send({ type: 'play', at: 0, seq: 1 })
  run(20)
  p.send({ type: 'openBus', device: 50, lead: LEAD, port, bpm: 120, beatsPerBar: 4, moves: [[]], sources: [{ track: 1 }] })
  run(20)
  assert.equal(posted.findLast(({ type }) => type === 'state').mixing, false)
  p.send({ type: 'launch', seq: 1, action: 0, id: 20, expected: 0, grid: 0, at: 0 })
  run(40)
  assert.equal(posted.find(({ type }) => type === 'launch').code, 0)
  assert.equal(posted.findLast(({ type }) => type === 'state').mixing, true)
  for (let i = LATE; i < heard.length; i++) assert.ok(Math.abs(heard[i] - 2 * wave[i - LATE]) < 1e-3, `${i}`)
  assert.ok(compared > 10)
  // The plugin goes away in the middle: its share of the sound fades, and the song goes on in time.
  answers = false
  run(20)
  assert.deepEqual(posted.filter(({ type }) => type === 'late'), [{ type: 'late', device: 50, times: 1 }])
  for (let i = heard.length - 1000; i < heard.length; i++) assert.ok(Math.abs(heard[i] - wave[i - LATE]) < 1e-3)
  for (let i = LATE + 1; i < heard.length; i++) assert.ok(Math.abs(heard[i] - heard[i - 1]) < 0.01)
  p.send({ type: 'closeBus', device: 50 })
  assert.ok(port.closed)
})

test('keys played by hand go through the effects on notes, and end when those go', () => {
  // Scale: C major, all keys. 18 settings, and no lanes.
  const scale = Float64Array.from([203, 18, 0, 0, 0, 0, 0, 127, ...Array.from({ length: 12 }, (_, i) => i + 1), 0])
  const press = (p, pitch, on = true) => p.send({ type: 'live', track: 1, pitch, velocity: on ? 0.8 : 0, on })
  const turned = withSynth()
  const plain = withSynth()
  turned.send({ type: 'noteEffects', track: 1, words: scale })
  // C sharp plays C.
  press(turned, 61)
  press(plain, 60)
  assert.deepEqual(turned.render(20), plain.render(20))
  // Without the effect the key would never hear of its end.
  turned.send({ type: 'noteEffects', track: 1, words: new Float64Array(0) })
  press(plain, 60, false)
  assert.deepEqual(turned.render(20), plain.render(20))
})

test('a finished note goes past the effects on notes', () => {
  const scale = Float64Array.from([203, 18, 0, 0, 0, 0, 0, 127, ...Array.from({ length: 12 }, (_, i) => i + 1), 0])
  const press = (p, on, past) => p.send({ type: 'live', track: 1, pitch: 61, velocity: on ? 0.8 : 0, on, past })
  const turned = withSynth()
  const plain = withSynth()
  turned.send({ type: 'noteEffects', track: 1, words: scale })
  // C sharp stays C sharp, and its end is heard too.
  for (const on of [true, false]) {
    press(turned, on, true)
    press(plain, on)
    assert.deepEqual(turned.render(20), plain.render(20))
  }
})

test('Room keeps the old recording while a replacement loads and passes missing audio through', () => {
  const p = loaded()
  const setRoom = (serial, id) => {
    const words = Float64Array.from([
      ...PLAN.slice(0, 26), 2, 0, 0, 19, 9, 1,
      0, 100, 0, 0, 0, 0, 0, 100, 3, id, ...PLAN.slice(26),
    ])
    words.set([1, 9, 1], 9)
    p.send({ type: 'plan', words, serial, waitForRooms: true })
  }
  const upload = (serial, id, level) => {
    p.send({ type: 'begin', id, channels: 1, frames: 1 })
    p.send({ type: 'write', id, at: 0, parts: [Float32Array.of(level)] })
    p.send({ type: 'roomsReady', serial })
  }
  setRoom(1, 6)
  upload(1, 6, 0.5)
  p.send({ type: 'play', at: 0, seq: 1 })
  const output = () => p.render(16)[0][127]
  assert.equal(output(), 0.25)
  setRoom(2, 7)
  p.send({ type: 'roomsReady', serial: 1 })
  assert.equal(output(), 0.25)
  upload(2, 7, -0.25)
  assert.equal(output(), -0.125)
  setRoom(3, 8)
  p.send({ type: 'roomsReady', serial: 3 })
  assert.equal(output(), 0.5)
})

test('an export has the room from its first frame', async () => {
  const { Engine } = await import('./engine.js')
  const { renderMix } = await import('./wav.js')
  const words = Float64Array.from([...PLAN.slice(0, 26), 2, 0, 0, 19, 9, 1, 0, 100, 0, 0, 0, 0, 0, 100, 3, 6, ...PLAN.slice(26)])
  words.set([1, 9, 1], 9)
  const module = new WebAssembly.Module(wasm)
  const mix = async (level) => {
    const engine = new Engine(module, RATE)
    engine.begin(5, 1, RATE)
    for (let at = 0; at < RATE; at += 16000) engine.write(5, at, [Float32Array.from({ length: 16000 }, (_, i) => 0.4 * Math.sin(i / 9))])
    engine.begin(6, 1, 1)
    engine.write(6, 0, [Float32Array.of(level)])
    const { blocks } = await renderMix(engine, words, RATE)
    return blocks[0].left ?? blocks[0][0]
  }
  const [half, full] = [await mix(0.5), await mix(1)]
  assert.ok(full.some((x) => Math.abs(x) > 0.1))
  assert.deepEqual(half.slice(0, 4096), full.slice(0, 4096).map((x) => x / 2))
})

test('a held key repeats in time with the song, tells when its hits are heard, and stops with the song', () => {
  const p = withSynth()
  const heard = () => posted.filter(({ type }) => type === 'hits').flatMap(({ track, hits }) => hits.map((hit) => [track, hit.pitch, hit.velocity, Math.round(hit.time * RATE)]))
  globalThis.currentFrame = 0
  const run = (blocks) => {
    let last
    for (let i = 0; i < blocks; i++) (last = p.render(1)), (globalThis.currentFrame += BLOCK)
    return last
  }
  try {
    p.send({ type: 'repeat', step: 0.25 })
    p.send({ type: 'play', at: 0, seq: 1 })
    run(1)
    p.send({ type: 'repeatKey', track: 1, pitch: 60, velocity: 0.8, on: true })
    // A sixteenth is 6000 frames: the first line after the press is in block 46, at frame 112.
    assert.ok(run(46)[0].every((x) => x === 0) === false)
    p.send({ type: 'repeatPress', pitch: 60, pressure: 0.5 })
    run(70)
    assert.deepEqual(heard(), [[1, 60, 0.8, 6000], [1, 60, 0, 9000], [1, 60, 0.5, 12000]])
    posted = []
    p.send({ type: 'repeatKey', track: 1, pitch: 60, velocity: 0, on: false })
    assert.deepEqual(heard(), [[1, 60, 0, 117 * BLOCK]])
    p.send({ type: 'repeatKey', track: 1, pitch: 60, velocity: 0.8, on: true })
    run(60)
    p.send({ type: 'stop', seq: 2 })
    posted = []
    run(200)
    assert.deepEqual(heard().filter(([, , velocity]) => velocity), [])
  } finally {
    globalThis.currentFrame = 0
  }
})

test('engine load travels with ordinary reports only while the load panel is open', () => {
  withClock(() => 2, timed => {
    const p = loaded()
    timed(p)
    p.send({ type: 'play', at: 0, seq: 1 })
    assert.ok(!('load' in posted.at(-1)))
    p.send({ type: 'showLoad', on: true })
    p.render(RATE / BLOCK + 15)
    assert.equal(posted.at(-1).load, 0.75)
    p.send({ type: 'showLoad', on: false })
    p.render(15)
    assert.ok(!('load' in posted.at(-1)))
  })
})

test('a live side input follows launcher starts, stops and a deleted source in the same block', () => {
  const p = loaded()
  p.send({ type: 'plan', words: withCell() })
  p.send({ type: 'play', at: 0, seq: 1 })
  p.render(10)
  let last
  const port = {
    postMessage({ serial, data, sides }) {
      last = new Float32Array(sides[1])
      this.onmessage({ data: { serial, data } })
    },
    close() {},
  }
  p.send({ type: 'played', id: 2, track: 2, port, lead: 2, bpm: 120, beatsPerBar: 4, held: [], lanes: [[], []], sources: [null, { track: 1, before: true }] })
  p.send({ type: 'live', track: 2, pitch: 60, velocity: 1, on: true })
  for (const [action, id] of [[0, 20], [5, 0], [0, 20]]) {
    p.send({ type: 'launch', seq: 1, action, id, expected: 0, grid: 0, at: 0 })
    const [left] = p.render(10)
    assert.deepEqual(last.slice(0, BLOCK), left)
    assert.ok(last[100] > 0.2)
  }
  const changed = PLAN.slice()
  changed[20] = 2
  p.send({ type: 'plan', words: changed })
  p.render(10)
  assert.ok(last.every((sample) => sample === 0))
})

test('the reference replaces only the speakers, leaving Main and its recording bit for bit unchanged', () => {
  const p = loaded()
  p.send({ type: 'outlets', sources: [{ track: 0, after: true }], later: 0 })
  p.send({ type: 'play', at: 0, seq: 1 })
  const settings = { channels: [new Float32Array(RATE).fill(-0.25)], lufs: -18, band: 0, delay: 0, hearing: true }
  p.send({ type: 'reference', settings })
  const stereo = () => [new Float32Array(BLOCK), new Float32Array(BLOCK)]
  const speakers = stereo()
  const recorded = stereo()
  for (let i = 0; i < 20; i++) p.made.process([[]], [speakers, recorded])
  assert.ok(speakers.every(side => side.every(value => value === -0.25)))
  const dry = new Float32Array(BLOCK).fill(0.5)
  assert.deepEqual(recorded, [dry, dry])
  assert.deepEqual([p.made.engine.left, p.made.engine.right], [dry, dry])
  p.send({ type: 'reference', settings: null })
  p.made.process([[]], [speakers, recorded])
  assert.deepEqual(speakers, recorded)
})

test('a hardware key returns to MIDI after the note effects, with its matching release', () => {
  const p = loaded()
  const scale = Float64Array.from([203, 18, 0, 0, 0, 0, 0, 127, ...Array.from({ length: 12 }, (_, i) => i + 1), 0])
  p.send({ type: 'noteEffects', track: 1, words: scale })
  p.send({ type: 'live', track: 1, pitch: 61, velocity: 0.8, on: true, midi: 3 })
  p.render(2)
  p.send({ type: 'noteEffects', track: 1, words: new Float64Array(0) })
  const keys = posted.filter(({ type }) => type === 'midiKey')
  assert.deepEqual(keys.map(({ midi, track, pitch, on }) => [midi, track, pitch, on]), [[3, 1, 60, true], [3, 1, 60, false]])
})

test('the second output has the click and what is marked, and an export has neither', async () => {
  const p = loaded()
  const words = PLAN.slice()
  words[3] = 1
  p.send({ type: 'plan', words })
  const out = () => [[0, 1], Array(32).fill(0), [0, 1]].map((list) => list.map(() => new Float32Array(BLOCK)))
  p.send({ type: 'second', what: 1, marks: [1] })
  p.send({ type: 'play', at: 0, seq: 1 })
  const [main, , second] = out()
  p.made.process([[]], [main, Array(32).fill(new Float32Array(BLOCK)), second])
  assert.ok(main[0].every((x) => x === 0) && second[0].some((x) => Math.abs(x - 0.5) > 0.01) && second[0].some((x) => x !== 0))
  const engine = new Engine(new WebAssembly.Module(wasm), RATE)
  engine.begin(5, 1, RATE)
  for (let at = 0; at < RATE; at += 16000) engine.write(5, at, [new Float32Array(16000).fill(0.5)])
  const { blocks } = await renderMix(engine, withoutTracks(words, [1]), RATE)
  assert.ok(blocks.every((sides) => sides.every((side) => side.every((x) => x === 0))))
  // An effect of another track may follow the marked one, but not let it through. Others keep their keys.
  const keyed = Float64Array.from([2, 120, 4, 0, 0, 0, 0, 1, 2, 3, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 1, 1, 0, 1, 0, 2, 2, 1, 0, 1, 0, 2,
    7, 0, 5, 1, 0, 0, 8, 1, 2, 1, 0, 0, 9, 1, 3, 1, 0, 0])
  assert.deepEqual([34, 40, 46].map((at) => withoutTracks(keyed, [1])[at]), [5, -2, -3])
  // The same in the second branch of a Split.
  for (const at of [40, 46]) keyed[at] += 2 * 65536
  assert.deepEqual([40, 46].map((at) => withoutTracks(keyed, [1])[at]), [-131074, -131075])
  // Without marks it has the track, still without the click.
  const { blocks: all } = await renderMix(engine, withoutTracks(words, []), RATE)
  assert.ok(all[0][0].subarray(1000, 4000).every((x) => Math.abs(x - 0.5) < 1e-6))
  // Without a second output the third pair stays as it is.
  p.send({ type: 'second', what: 0, marks: [] })
  const [, , rest] = out()
  p.made.process([[]], [main, [], rest])
  assert.ok(rest[0].every((x) => x === 0))
})

test('the stream of a plugin gets the notes of the song on the beat in each round of the loop, and lets go on Stop', () => {
  const p = loaded()
  const words = PLAN.slice()
  // A loop of 0.4 seconds.
  words.set([1, 0, 0.4], 4)
  p.send({ type: 'plan', words })
  const heard = []
  const asked = []
  let block = 0
  const port = { close() {}, postMessage({ serial, data }) {
    const view = new DataView(data)
    const notes = 48 + view.getUint32(12, true) * 8
    for (let i = 0; i < view.getUint32(44, true); i++) {
      const [at, key, velocity] = [view.getUint32(notes + i * 16, true), view.getUint32(notes + i * 16 + 4, true), view.getFloat32(notes + i * 16 + 8, true)]
      // It is heard two blocks after it was asked for.
      heard.push([(block + 2) * BLOCK + at, key, velocity])
    }
    asked.push({ serial, data })
  } }
  p.send({ type: 'played', id: 1, track: 1, lead: 2, port, bpm: 120, beatsPerBar: 4, held: [] })
  const [first, second] = [[{ at: 4800, key: 60, velocity: 0.5 }, { at: 9600, key: 60, velocity: 0 }], [{ at: 14400, key: 62, velocity: 0.25 }, { at: 48000, key: 62, velocity: 0 }]]
  const sing = (presses) => p.send({ type: 'streamNotes', track: 1, song: { presses, loop: { start: 0, end: 19200 }, early: 0 } })
  sing(first)
  p.send({ type: 'play', at: 0, seq: 1 })
  const run = (blocks) => {
    for (let i = 0; i < blocks; i++, block++) {
      p.render(1)
      for (const data of asked.splice(0)) port.onmessage({ data })
    }
  }
  run(150)
  sing([...first, ...second])
  run(270)
  p.send({ type: 'stop', seq: 2 })
  run(2)
  const [loop, last] = [19200, heard.at(-1)]
  // What the loop cuts off ends with the last frame of its round.
  assert.deepEqual(heard, [
    [4800, 60, 0.5], [9600, 60, 0],
    [loop + 4800, 60, 0.5], [loop + 9600, 60, 0], [loop + 14400, 62, 0.25], [2 * loop - 1, 62, 0],
    [2 * loop + 4800, 60, 0.5], [2 * loop + 9600, 60, 0], [2 * loop + 14400, 62, 0.25], [last[0], 62, 0],
  ])
  assert.ok(last[0] >= 420 * BLOCK && last[0] <= 424 * BLOCK)
})

test('worklet routes paged sample messages through the incoming queue with exact ABI args', () => {
  const p = player()
  const calls = []
  const origX = p.made.engine.x
  const handle = p.made.engine.handle
  p.made.engine.x = {
    ...origX,
    bl_playing: () => 0,
    bl_position: () => 0,
    bl_latency: () => 0,
    bl_sample_begin_paged: (h, id, channels, frames, pieceFrames) => {
      calls.push(['beginPaged', h === handle, id, channels, frames, pieceFrames])
      return 1
    },
    bl_sample_write_piece: (h, id, channel, piece, at, ptr, len) => {
      const data = new Float32Array(origX.memory.buffer, ptr, len).slice()
      calls.push(['writePiece', h === handle, id, channel, piece, at, data[0], len])
      return 1
    },
    bl_sample_piece_ready: (h, id, piece) => {
      calls.push(['readyPiece', h === handle, id, piece])
      return 1
    },
    bl_sample_drop_piece: (h, id, piece) => {
      calls.push(['dropPiece', h === handle, id, piece])
      return 1
    },
  }
  p.made.failed = false
  posted = []

  p.send({ type: 'beginPaged', id: 7, channels: 2, frames: 1_000_000, pieceFrames: 262_144 })
  p.send({ type: 'writePiece', id: 7, piece: 3, at: 128, parts: [new Float32Array([0.25, 0.5]), new Float32Array([-0.25, -0.5])] })
  p.send({ type: 'readyPiece', id: 7, piece: 3 })
  p.send({ type: 'dropPiece', id: 7, piece: 3 })

  assert.deepEqual(calls, [
    ['beginPaged', true, 7, 2, 1_000_000, 262_144],
    ['writePiece', true, 7, 0, 3, 128, 0.25, 2],
    ['writePiece', true, 7, 1, 3, 128, -0.25, 2],
    ['readyPiece', true, 7, 3],
    ['dropPiece', true, 7, 3],
  ])
  assert.deepEqual(posted.map((m) => [m.type, m.ok]), [
    ['answer', true],
    ['answer', true],
    ['answer', true],
    ['answer', true],
  ])
  assert.equal(typeof posted[1].position, 'number')
})
