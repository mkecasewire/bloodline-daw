// MIDI timecode. Eight quarter frames spell one time, a piece every quarter of a frame, so a whole time takes two frames.
// Times are counted in frames since midnight; the rates have the numbers that MIDI gives them.

const QUARTER = 0xf1
const RATES = [
  { count: 24, fps: 24 },
  { count: 25, fps: 25 },
  // Every minute but each tenth leaves out the numbers 0 and 1, so that the time keeps up with the clock on the wall.
  { count: 30, fps: 30000 / 1001, drop: true },
  { count: 30, fps: 30 },
]
/** How many pictures a second, as people call it. */
export const RATE_NAMES = ['24', '25', '29.97', '30']
export const DEFAULT_START = '01:00:00:00'

/** Frames since midnight of [hours, minutes, seconds, frames]. A number that this rate leaves out counts as the next one. */
export function toFrames([h, m, s, f], rate) {
  const { count, drop } = RATES[rate]
  const minutes = h * 60 + m
  if (drop && s === 0 && f < 2 && m % 10) f = 2
  return (minutes * 60 + s) * count + f - (drop ? 2 * (minutes - Math.floor(minutes / 10)) : 0)
}

const day = (rate) => toFrames([24, 0, 0, 0], rate)

/** [hours, minutes, seconds, frames] of a frame counted from midnight. After the last one of a day comes 0. */
export function fromFrames(frame, rate) {
  const { count, drop } = RATES[rate]
  let n = ((frame % day(rate)) + day(rate)) % day(rate)
  if (drop) {
    const rest = n % 17982
    n += Math.floor(n / 17982) * 18 + (rest >= 2 ? Math.floor((rest - 2) / 1798) * 2 : 0)
  }
  const seconds = Math.floor(n / count)
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60, n % count]
}

/** Reads `01:00:00:00`, or null. */
export function parseTime(text) {
  const found = /^(\d\d):(\d\d):(\d\d)[:;](\d\d)$/.exec(text)
  const time = found?.slice(1).map(Number)
  return time && time[0] < 24 && time[1] < 60 && time[2] < 60 && time[3] < 30 ? time : null
}

// Where the song starts. A start for 30 frames may not exist at 24.
function startFrames(start, rate) {
  const [h, m, s, f] = parseTime(start) ?? parseTime(DEFAULT_START)
  return toFrames([h, m, s, Math.min(f, RATES[rate].count - 1)], rate)
}

function quarterFrame(frame, piece, rate) {
  const [h, m, s, f] = fromFrames(frame, rate)
  const value = [f & 15, f >> 4, s & 15, s >> 4, m & 15, m >> 4, h & 15, (h >> 4) | (rate << 1)][piece]
  return [QUARTER, (piece << 4) | value]
}

/** The whole time in one message, for a machine that is to go there. */
export function fullFrame(frame, rate) {
  const [h, m, s, f] = fromFrames(frame, rate)
  return [0xf0, 0x7f, 0x7f, 0x01, 0x01, h | (rate << 5), m, s, f, 0xf7]
}

const EPS = 1e-6
// Reports of where the song is come unevenly. Only a larger difference than this many ms is a jump.
const JUMP = 60

/**
 * Call update about every 20 ms. The player has position(), the second of the song that is heard now, delay(), the seconds
 * from the engine to the ears, playing(), rest(), the second where a song at rest stands, and loopEnd(), a second or Infinity.
 * Each {port, offset} is as in createMidiSender. Without `full` only quarter frames are sent.
 */
export function createTimecodeSender({ player, outputs, rate, start, full = true, now, ahead = 100 }) {
  const { fps } = RATES[rate]
  const first = startFrames(start, rate)
  const devices = outputs.map(({ port, offset = 0 }) => ({ port, offset, next: 0, last: 0 }))
  let origin = 0, playing, told

  function update() {
    const time = now()
    const was = playing
    playing = player.playing()
    if (!playing) {
      const at = first + Math.floor(player.rest() * fps + EPS)
      if (was === false && at === told) return
      return locate(at, time)
    }
    const heard = player.position()
    const measured = time - heard * 1000
    const jump = !was || Math.abs(measured - origin) > JUMP
    origin = jump ? measured : origin + (measured - origin) * 0.1
    // The song has not been heard before the place where it began.
    const from = heard + Math.max(0, player.delay())
    if (jump) locate(first + Math.floor(from * fps + EPS), time)
    const end = player.loopEnd()
    for (const device of devices) {
      const { port, offset } = device
      // `next` counts quarters of a frame.
      const at = (quarter) => origin + offset + ((quarter / 4 - first) / fps) * 1000
      if (jump || at(device.next) < time - 5) {
        const free = Math.max(time, device.last)
        const earliest = Math.max(first + ((free - origin - offset) / 1000) * fps, jump ? first + from * fps : 0)
        // A time is spelled from an even frame on.
        device.next = Math.ceil(earliest / 2 - EPS) * 8
      }
      while (at(device.next) < time + ahead + Math.max(0, offset) && (from >= end || (device.next / 4 - first) / fps < end - EPS)) {
        device.last = at(device.next)
        port.send(quarterFrame(Math.floor(device.next / 8) * 2, device.next % 8, rate), device.last)
        device.next++
        told = undefined
      }
    }
  }

  // Not every browser can take back what is on its way. There the machines hear of the new place after it.
  function locate(frame, time) {
    if (frame === told && !devices.some(({ last }) => last > time)) return
    told = frame
    for (const device of devices) {
      clear(device, time)
      if (full) device.port.send(fullFrame(frame, rate), Math.max(time, device.last))
    }
  }

  function clear(device, time) {
    if (!device.port.clear) return
    device.port.clear()
    device.last = Math.min(device.last, time)
  }

  return {
    update,
    close() {
      for (const device of devices) clear(device, now())
    },
  }
}

// ms since the last good time before the song stops: a second without frames, and what it takes to spell a new time after it.
// Less after a full frame, which says that the leader stands or jumps.
const LOST = 1250
const PARKED = 500
// ms in which the engine answers and its reports settle.
const SETTLE = 400

/**
 * Feed MIDIMessageEvents to receive and poll update() also when none arrive. The player is that of createTimecodeSender,
 * with play(second), seek(second) and stop() on the engine.
 */
export function createTimecodeFollower({ player, start, onProblem, now }) {
  let group, good, candidate, parked
  // `started`: the song plays because of the timecode. `held`: somebody stopped it here, so it waits for a jump or a new start.
  let started = false, held = false, seen = false, settled = 0, errors = []

  // Seconds of the song at `frame`. Just before the start is negative, also when midnight lies between.
  function second(frame, rate) {
    const all = day(rate)
    let n = (((frame - startFrames(start, rate)) % all) + all) % all
    if (n > all / 2) n -= all
    return n / RATES[rate].fps
  }
  const target = (time) => second(good.frame, good.rate) + (time - good.at) / 1000

  function goesOn(before, next) {
    if (!before || before.rate !== next.rate) return false
    const { fps } = RATES[next.rate]
    const all = day(next.rate)
    let off = (next.frame - before.frame - ((next.at - before.at) / 1000) * fps) % all
    if (off > all / 2) off -= all
    if (off < -all / 2) off += all
    return next.at > before.at && Math.abs(off) < 1.5
  }

  function go(at) {
    if (player.playing()) player.seek(at)
    else player.play(at)
    started = true
    seen = false
    errors = []
    settled = now() + SETTLE
  }

  function halt(at) {
    player.stop()
    if (at !== undefined) player.seek(at)
    started = false
  }

  function lose() {
    good = candidate = group = parked = undefined
    held = false
  }

  function spelled({ values: v, sum }) {
    const time = [v[6] | ((v[7] & 1) << 4), v[4] | ((v[5] & 3) << 4), v[2] | ((v[3] & 3) << 4), v[0] | ((v[1] & 1) << 4)]
    const rate = (v[7] >> 1) & 3
    if (!valid(time, rate)) return
    // The first piece came at this frame and the last 7/4 later. The mean of all eight is the steadiest.
    const next = { frame: toFrames(time, rate) + 7 / 8, rate, at: sum / 8 }
    if (goesOn(good, next)) candidate = undefined
    else if (goesOn(candidate, next)) {
      candidate = parked = undefined
      held = false
      good = next
      if (started) {
        const at = target(now()) + player.delay()
        if (at >= 0) go(at)
      }
    } else return void (candidate = next)
    good = next
    update()
  }

  function receive({ data, timeStamp }) {
    if (data[0] === QUARTER) {
      const piece = data[1] >> 4
      if (piece === 0) group = { values: [], sum: 0 }
      if (group?.values.length !== piece) return void (group = undefined)
      group.values.push(data[1] & 15)
      group.sum += timeStamp
      if (piece === 7) spelled(group)
    } else if (data[0] === 0xf0 && data.length === 10 && data[1] === 0x7f && data[3] === 1 && data[4] === 1) {
      const rate = (data[5] >> 5) & 3
      const time = [data[5] & 31, data[6], data[7], data[8]]
      if (!valid(time, rate)) return
      const at = Math.max(0, second(toFrames(time, rate), rate))
      good = candidate = group = undefined
      held = false
      parked = { at, since: now() }
      player.seek(at)
    }
  }

  function update() {
    const time = now()
    if (parked && time - parked.since > PARKED) {
      if (started) halt(parked.at)
      parked = undefined
    }
    if (good && time - good.at > LOST) {
      lose()
      if (started) {
        halt()
        onProblem('MIDI timecode stopped. Waiting for it to go on.')
      }
    }
    if (good) follow(time)
    return { locked: !!good, rate: good?.rate, leads: !!good || started }
  }

  function follow(time) {
    const wanted = target(time)
    const at = wanted + player.delay()
    const playing = player.playing()
    if (held) {
      if (!playing || time < settled) return
      held = false
      started = true
    }
    if (at < -0.012) {
      // Before the start of the song.
      if (started) halt(0)
      return
    }
    if (!started) return go(Math.max(0, at))
    if (time < settled) return
    if (!playing) {
      if (seen) {
        started = false
        held = true
        settled = time + SETTLE
      }
      return
    }
    seen = true
    // One report says little about a small drift; half a second of them does.
    errors.push(wanted - player.position())
    if (errors.length < 25) return
    const mean = errors.reduce((sum, x) => sum + x, 0) / errors.length
    errors = []
    if (Math.abs(mean) > 0.5 / RATES[good.rate].fps) go(Math.max(0, wanted + player.delay()))
  }

  return { receive, update }
}

function valid([h, m, s, f], rate) {
  return h < 24 && m < 60 && s < 60 && f < RATES[rate].count
}
