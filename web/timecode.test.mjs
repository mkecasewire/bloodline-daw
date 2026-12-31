import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RATE_NAMES, createTimecodeFollower, createTimecodeSender, fromFrames, fullFrame, parseTime, toFrames } from './timecode.js'

const FPS = [24, 25, 30000 / 1001, 30]

// A song on a clock that the test moves. What is heard is `delay` seconds behind the engine.
function song({ delay = 0.03, speed = 1, loop } = {}) {
  let ms = 0, at = 0, since = 0, running = false
  const head = () => {
    const x = at + (running ? ((ms - since) / 1000) * speed : 0)
    return loop && running && x >= loop[1] ? loop[0] + ((x - loop[1]) % (loop[1] - loop[0])) : x
  }
  const player = {
    calls: [],
    delay: () => delay,
    playing: () => running,
    position: () => head() - delay,
    rest: head,
    loopEnd: () => loop?.[1] ?? Infinity,
    play(x) { this.calls.push('play'); at = x; since = ms; running = true },
    seek(x) { this.calls.push('seek'); at = x; since = ms },
    stop() { this.calls.push('stop'); at = head(); since = ms; running = false },
  }
  return { player, now: () => ms, time(t) { ms = t } }
}

function output(now) {
  return {
    messages: [],
    send(data, at) { this.messages.push({ data, at }) },
    clear() { this.messages = this.messages.filter((m) => m.at <= now()) },
  }
}

// Reads quarter frames as the standard has it: [frames since midnight at the first piece, when it came].
function read(messages, rate) {
  const out = []
  let group = []
  for (const { data, at } of messages) {
    if (data[0] !== 0xf1) { group = []; continue }
    if (data[1] >> 4 === 0) group = []
    group.push(data[1] & 15)
    if (data[1] >> 4 !== group.length - 1) { group = []; continue }
    if (group.length === 1) group.at = at
    if (group.length === 8) {
      const v = group
      assert.equal(v[7] >> 1, rate)
      out.push([toFrames([v[6] + (v[7] & 1) * 16, v[4] + v[5] * 16, v[2] + v[3] * 16, v[0] + v[1] * 16], rate), group.at])
    }
  }
  return out
}

test('29.97 leaves out two numbers in each minute but the tenth, and midnight follows the last frame', () => {
  const next = (time, rate) => fromFrames(toFrames(time, rate) + 1, rate)
  assert.deepEqual(next([0, 0, 59, 29], 2), [0, 1, 0, 2])
  assert.deepEqual(next([0, 9, 59, 29], 2), [0, 10, 0, 0])
  assert.deepEqual(next([0, 0, 59, 29], 3), [0, 1, 0, 0])
  // An hour of numbers is an hour on the clock, to 4 ms.
  assert.ok(Math.abs(toFrames([1, 0, 0, 0], 2) / FPS[2] - 3600) < 0.004)
  for (const rate of [0, 1, 2, 3]) {
    const last = [23, 59, 59, [23, 24, 29, 29][rate]]
    assert.deepEqual(next(last, rate), [0, 0, 0, 0])
    for (let n = 0; n < toFrames([24, 0, 0, 0], rate); n += 1009) assert.equal(toFrames(fromFrames(n, rate), rate), n)
  }
  assert.equal(parseTime('24:00:00:00'), null)
})

for (const rate of [0, 1, 2, 3]) {
  test(RATE_NAMES[rate] + ' frames are sent on time and followed to the right place, across a minute', () => {
    const leader = song()
    const port = output(leader.now)
    const start = '09:59:56:00'
    const sender = createTimecodeSender({ player: leader.player, outputs: [{ port, offset: 5 }], rate, start, now: leader.now })
    sender.update()
    assert.deepEqual(port.messages.map((m) => m.data), [fullFrame(toFrames([9, 59, 56, 0], rate), rate)])
    leader.player.play(50)
    for (let t = 0; t < 20000; t += 20) { leader.time(t); sender.update() }
    const got = read(port.messages, rate)
    assert.ok(got.length > (19.8 * FPS[rate]) / 2 - 2)
    for (const [frame, at] of got) {
      const heard = 50 + (at - 5) / 1000 - 0.03
      assert.ok(Math.abs((frame - toFrames([9, 59, 56, 0], rate)) / FPS[rate] - heard) < 0.0001)
    }

    // A song a little too slow reads it.
    const me = song({ speed: 0.998 }), problems = []
    const follower = createTimecodeFollower({ player: me.player, start, now: me.now, onProblem: (x) => problems.push(x) })
    const all = port.messages.filter((m) => m.data[0] === 0xf1)
    let began, worst = 0
    for (let t = 0, i = 0; t < 19900; t += 1) {
      me.time(t)
      while (all[i]?.at <= t) follower.receive({ data: all[i].data, timeStamp: all[i++].at })
      if (t % 20 === 0) follower.update()
      if (me.player.playing()) began ??= t
      if (began !== undefined) worst = Math.max(worst, Math.abs(me.player.position() - (50 + (t - 5) / 1000 - 0.03)))
    }
    assert.ok(began - all[0].at < 500, 'It began after ' + began + ' ms')
    assert.ok(worst < 0.8 / FPS[rate], 'Off by ' + worst + ' s')
    assert.deepEqual(problems, [])
  })
}

// Sends the frames of a machine to a song: `at` ms, and the seconds after midnight there.
function machine(start, options) {
  const me = song(options), problems = []
  const follower = createTimecodeFollower({ player: me.player, start, now: me.now, onProblem: (x) => problems.push(x) })
  let t = 0
  return {
    ...me, problems, follower,
    run(ms, seconds) {
      const from = t, first = Math.round((seconds * 25) / 2) * 2
      let q = 0
      for (; t < from + ms; t++) {
        me.time(t)
        while (seconds !== undefined && from + q * 10 <= t) {
          const [h, m, s, f] = fromFrames(first + Math.floor(q / 8) * 2, 1)
          const v = [f & 15, f >> 4, s & 15, s >> 4, m & 15, m >> 4, h & 15, (h >> 4) | 2][q % 8]
          follower.receive({ data: [0xf1, ((q % 8) << 4) | v], timeStamp: from + q++ * 10 })
        }
        if (t % 20 === 0) follower.update()
      }
    },
    off: (seconds) => Math.abs(me.player.position() - seconds),
  }
}

test('a gap of a second goes by, a longer one stops the song and says why', () => {
  const m = machine('01:00:00:00')
  m.run(2000, 3610)
  assert.ok(m.off(12) < 0.02)
  m.run(1040)
  assert.equal(m.player.playing(), true)
  m.run(960, 3613.04)
  assert.ok(m.off(14) < 0.03)
  assert.deepEqual(m.player.calls, ['play'])
  m.run(1500)
  assert.equal(m.player.playing(), false)
  assert.equal(m.problems.length, 1)
  m.run(500, 3620)
  assert.equal(m.player.playing(), true)
})

test('a jump is followed, a full frame moves a song at rest, and Stop by hand is respected', () => {
  const m = machine('01:00:00:00')
  m.follower.receive({ data: fullFrame(toFrames([1, 0, 30, 0], 1), 1), timeStamp: 0 })
  assert.equal(m.player.rest(), 30)
  assert.equal(m.player.playing(), false)
  m.run(1000, 3630)
  m.run(400, 3700)
  assert.ok(m.off(100.4) < 0.02)
  m.run(600, 3700.4)
  m.player.stop()
  m.run(1000, 3701)
  assert.equal(m.player.playing(), false)
  // The leader says where it stands: the song goes there without a complaint.
  m.run(1000, 3800)
  assert.equal(m.player.playing(), true)
  m.follower.receive({ data: fullFrame(toFrames([1, 0, 5, 0], 1), 1), timeStamp: 0 })
  m.run(600)
  assert.equal(m.player.playing(), false)
  assert.equal(m.player.rest(), 5)
  assert.deepEqual(m.problems, [])
})

test('the song waits for its start time, also when midnight comes first', () => {
  const m = machine('00:00:01:00')
  m.run(1900, 86399)
  assert.equal(m.player.playing(), false)
  m.run(1100, 0.88)
  assert.equal(m.player.playing(), true)
  assert.ok(m.off(0.98) < 0.03)
  // One that began before midnight goes on after it.
  const late = machine('23:59:58:00')
  late.run(4000, 86398.08)
  assert.ok(late.off(4.08) < 0.03)
})

test('a jump, a loop and a stop of the song tell the machines where it is', () => {
  const { player, now, time } = song({ loop: [2, 3] })
  const port = output(now)
  const sender = createTimecodeSender({ player, outputs: [{ port }], rate: 1, start: '01:00:00:00', now })
  player.play(2.5)
  for (let t = 0; t < 1000; t += 20) { time(t); sender.update() }
  player.stop()
  sender.update()
  player.seek(10)
  sender.update()
  sender.update()
  const full = port.messages.filter((m) => m.data[0] === 0xf0).map((m) => m.data.slice(5, 9))
  assert.deepEqual(full, [[33, 0, 2, 12], [33, 0, 2, 0], [33, 0, 2, 12], [33, 0, 10, 0]])
  for (const [frame] of read(port.messages, 1)) assert.ok(frame >= 90050 && frame < 90075)
  // Without leave for such messages there are only quarter frames.
  const plain = output(now)
  createTimecodeSender({ player, outputs: [{ port: plain }], rate: 1, start: '', full: false, now }).update()
  assert.deepEqual(plain.messages, [])
})

test('where the browser cannot take back what is on its way, a new place is told after it', () => {
  const { player, now, time } = song()
  const port = { ...output(now), clear: undefined }
  const sender = createTimecodeSender({ player, outputs: [{ port }], rate: 3, start: '01:00:00:00', now })
  player.play(0)
  for (let t = 0; t < 500; t += 20) { time(t); sender.update() }
  player.seek(20)
  for (let t = 500; t < 1000; t += 20) { time(t); sender.update() }
  player.stop()
  sender.update()
  const times = port.messages.map((m) => m.at)
  assert.deepEqual(times, times.toSorted((a, b) => a - b))
  assert.deepEqual(port.messages.at(-1).data.slice(0, 2), [0xf0, 0x7f])
  assert.ok(read(port.messages, 3).some(([frame]) => frame >= 108600))
})
