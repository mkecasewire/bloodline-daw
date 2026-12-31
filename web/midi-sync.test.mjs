import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMidiFollower, createMidiSender } from './midi-sync.js'

function fixture() {
  let now = 0, start = 0, beat = 0, bpm = 120, running = false, loop
  const context = {
    get currentTime() { return now / 1000 + 0.04 },
    getOutputTimestamp() { return { contextTime: now / 1000, performanceTime: 1000 + now } },
  }
  const player = {
    position() {
      const p = beat + (running ? (now - start) * bpm / 60000 : 0)
      return loop && p >= loop.end ? loop.start + (p - loop.end) % (loop.end - loop.start) : p
    },
    tempo(value) {
      if (value !== undefined) {
        player.seek(player.position())
        bpm = value
      }
      return bpm
    },
    loop() { return loop },
    playing() { return running },
    seek(p) { beat = p; start = now },
    play() { running = true; start = now },
    stop() { player.seek(player.position()); running = false },
  }
  function port() {
    return {
      messages: [],
      send(data, at = 1000 + now) { this.messages.push({ data, at }) },
      clear() { this.messages = this.messages.filter((m) => m.at <= 1000 + now) },
    }
  }
  const a = port(), b = port()
  const outputs = [{ port: a, offset: -10 }, { port: b, offset: 15 }]
  const sender = createMidiSender({ context, player, outputs })
  return { a, b, sender, player, setLoop(value) { loop = value }, time(t) { now = t } }
}

const clocks = (port) => port.messages.filter((m) => m.data[0] === 0xf8).map((m) => m.at)
const commands = (port) => port.messages.filter((m) => m.data[0] !== 0xf8).map((m) => m.data)

test('a busy page schedules ten minutes of ticks to 0.1 ms on two devices, then cancels the forecast', () => {
  const { a, b, sender, player, time } = fixture()
  player.tempo(127)
  player.play()
  for (let at = 0; at < 600000; at += 13 + at % 63) {
    time(at)
    sender.update()
  }
  time(600000)
  player.stop()
  sender.update()
  for (const [port, offset] of [[a, -10], [b, 15]]) {
    assert.deepEqual(commands(port), [[0xfa], [0xfc]])
    const times = clocks(port)
    assert.equal(times.length, 127 * 24 * 10)
    const worst = Math.max(...times.map((t, i) => Math.abs(t - (1040 + offset + i * 2500 / 127))))
    assert.ok(worst <= 0.1, 'Worst error in ms ' + worst)
  }
})

test('tempo changes replace only future clocks and jumps stop before sending position and continue', () => {
  const { a, sender, player, time } = fixture()
  player.play()
  sender.update()
  time(50)
  player.tempo(100)
  sender.update()
  const expected = [0, 2500 / 120, 5000 / 120, 65, 90, 115, 140]
  const times = clocks(a)
  assert.equal(times.length, expected.length)
  for (const [i, t] of times.entries()) assert.ok(Math.abs(t - 1030 - expected[i]) < 0.1)
  time(120)
  player.seek(40.25)
  sender.update()
  assert.deepEqual(commands(a), [[0xfa], [0xfc], [0xf2, 33, 1], [0xfb]])
  const first = clocks(a).find((t) => t >= 1150)
  assert.equal(first, 1150)
  sender.close()
  assert.deepEqual(a.messages.at(-1).data, [0xfc])
})

test('a loop repositions on its boundary without repeating the forecast on the next update', () => {
  const { a, sender, player, time, setLoop } = fixture()
  setLoop({ start: 1, end: 2 })
  player.seek(1)
  player.play()
  for (let t = 0; t < 1200; t += 25) {
    time(t)
    sender.update()
  }
  const resets = [[0xf2, 4, 0], [0xfb]]
  assert.deepEqual(commands(a), [...resets, [0xfc], ...resets, [0xfc], ...resets])
  clocks(a).forEach((t, i) => assert.ok(Math.abs(t - (1030 + i * 2500 / 120)) < 0.1))
})

// What a synth makes of the messages up to a time: whether it plays, and its place in quarter notes.
function heard(port, until) {
  let playing = false, position = 0
  for (const { data } of port.messages.filter((m) => m.at <= until).sort((x, y) => x.at - y.at)) {
    if (data[0] === 0xfa) [playing, position] = [true, 0]
    if (data[0] === 0xfb) playing = true
    if (data[0] === 0xfc) playing = false
    if (data[0] === 0xf2 && !playing) position = (data[1] + data[2] * 128) / 4
    if (data[0] === 0xf8 && playing) position += 1 / 24
  }
  return { playing, position }
}

test('an output without clear(), as in Chrome, follows tempo changes, jumps, loops and stops', () => {
  const { a, b, sender, player, setLoop, time } = fixture()
  a.clear = b.clear = undefined
  let now = 0
  const run = (ms) => {
    for (const end = now + ms; now < end; time(now += 20)) sender.update()
  }
  const together = () => {
    // The clock that lies on a place comes first, so a synth is up to one clock ahead.
    for (const [port, offset] of [[a, -10], [b, 15]]) {
      const synth = heard(port, 1040 + offset + now)
      assert.ok(synth.playing)
      const ahead = (synth.position - player.position()) * 24
      assert.ok(ahead > -0.01 && ahead < 1.01, 'Clocks ahead: ' + ahead)
    }
  }
  player.play()
  run(500)
  together()
  player.tempo(90)
  run(500)
  together()
  player.tempo(174)
  run(500)
  together()
  player.seek(40.3)
  run(500)
  together()
  player.seek(8)
  setLoop({ start: 8, end: 9 })
  run(1500)
  together()
  // The jump back is already on its way when the song stops.
  while (player.position() < 8.85) run(20)
  player.stop()
  run(500)
  for (const port of [a, b]) assert.equal(heard(port, Infinity).playing, false)
  player.play()
  run(500)
  together()
  while (player.position() < 8.85) run(20)
  sender.close()
  for (const port of [a, b]) assert.equal(heard(port, Infinity).playing, false)
})

function receiver() {
  const { player, time } = fixture()
  const problems = []
  const follower = createMidiFollower({ player, onProblem: (message) => problems.push(message) })
  return {
    player, problems, time, update: follower.update,
    send(t, ...data) {
      time(t)
      follower.receive({ data, timeStamp: t })
    },
  }
}

test('start and continue wait for the first clock, stopped clocks do not advance the song', () => {
  const { send, player, problems, update } = receiver()
  send(0, 0xfa)
  assert.equal(player.playing(), false)
  send(1, 0xf8)
  assert.equal(player.playing(), true)
  send(2, 0xfc)
  send(3, 0xf2, 33, 1)
  send(20, 0xf8)
  assert.equal(player.position(), 40.25)
  send(30, 0xfb)
  assert.equal(player.playing(), false)
  send(40, 0xf8)
  assert.equal(player.position(), 40.25)
  assert.equal(player.playing(), true)
  assert.equal(update(1100).locked, false)
  assert.equal(player.playing(), false)
  update(1200)
  assert.equal(problems.length, 1)
})

for (const jitter of [1, 3, 10]) {
  test('locks through ±' + jitter + ' ms jitter, a tempo ramp and missing clocks', (t) => {
    const { send, update, problems, player, time } = receiver()
    let seed = 347, now = 100, lock, maxTempo = 0, maxPhase = 0, maxPlayer = 0
    send(90, 0xfa)
    for (let i = 0; i < 2400; i++) {
      const bpm = 100 + Math.min(20, Math.max(0, (i - 480) / 72))
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const at = now + jitter * (seed / 2 ** 31 - 1)
      time(at)
      if (i !== 300 && (i < 900 || i > 902)) send(at, 0xf8)
      const report = update(at)
      if (report.locked) lock ??= i
      if (i > 192) {
        assert.ok(report.locked)
        maxTempo = Math.max(maxTempo, Math.abs(report.tempo - bpm))
        const expected = i / 24 + (at - now) * bpm / 60000
        maxPhase = Math.max(maxPhase, Math.abs(report.position - expected) * 60000 / bpm)
        maxPlayer = Math.max(maxPlayer, Math.abs(player.position() - expected) * 60000 / bpm)
      }
      now += 2500 / bpm
    }
    t.diagnostic(JSON.stringify({ jitter, lock, maxTempo, maxPhase, maxPlayer }))
    assert.ok(lock < 192)
    assert.ok(maxTempo < 2)
    assert.ok(maxPhase < 15)
    assert.ok(maxPlayer < 30)
    assert.deepEqual(problems, [])
  })
}

test('a gap beyond the forecast restarts on a sixteenth instead of bursting stale clocks', () => {
  const { a, sender, player, time } = fixture()
  player.play()
  sender.update()
  time(301)
  sender.update()
  assert.deepEqual(commands(a), [[0xfa], [0xfc], [0xf2, 3, 0], [0xfb]])
  assert.ok(clocks(a).every((at) => at < 1200 || at >= 1405))
})

test('a MIDI stop holds position until Continue even when the source keeps sending clocks', () => {
  const { player, send, update } = receiver()
  send(0, 0xfa)
  for (let i = 0; i < 48; i++) send(1 + i * 20, 0xf8)
  send(951, 0xfc)
  for (let i = 48; i < 72; i++) send(1 + i * 20, 0xf8)
  assert.equal(update(1430).position, 2)
  send(1435, 0xfb)
  send(1441, 0xf8)
  assert.equal(player.position(), 2)
  assert.equal(player.playing(), true)
})
