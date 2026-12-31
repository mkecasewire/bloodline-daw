// Plays tracks on synths and drum machines outside the computer. See "Hardware synths" in docs/architecture.md.
import { outputDelay, outputTimestamp } from './output-time.js'
import { roundAt } from './played-stream.js'

/** What the app hears about MIDI outputs; the numbers of `app_midi_outputs`. */
export const ACCESS = { unknown: 0, refused: 1, allowed: 2 }

const NOTE_ON = 0x90, NOTE_OFF = 0x80, CONTROL = 0xb0, PROGRAM = 0xc0, PRESSURE = 0xd0, BEND = 0xe0
const ALL_NOTES_OFF = 123
// In ms: how far ahead messages are sent, how often, how close together a moving controller sends, and how far the
// engine may be from where it is expected before that counts as a jump.
const AHEAD = 90, TICK = 25, STEP = 10, SLACK = 30
// A note shorter than this many ms is lost on some devices.
const SHORTEST = 5
// Notes of at least this many ms start in the middle after a jump, as in the engine.
const LONG = 1000
// Without a report for this long the audio stands still, and so do the notes.
const LOST = 700
// A changed song is read at most this often while it plays.
const REREAD = 100
// The places in `settings`; see `catalog.HARDWARE_CHANNEL` and those after it.
const CHANNEL = 0, BANK = 1, FINE_BANK = 2, PROGRAM_NUMBER = 3, DELAY = 4, VALUES = 5, NUMBERS = 13, CONTROLLERS = 8
// The program is sent this many ms before the notes that need it, as a device takes a moment to change its sound.
const PROGRAM_FIRST = 20
// The pressure of the keys among the moves of a track: behind bend, modulation and the controllers.
const PRESSED = 2 + CONTROLLERS
// Behind it bank, fine bank and program, each at this number and its place in `settings`.
const PICKED = 2 + CONTROLLERS

// `session.SWITCH`: the velocity of the key switch of a playing style. One that is sent again after a jump is down this many ms.
const SWITCH = 2, SWITCH_MS = 10
// What the styles of notes move: from 128 on a controller by its number and 256 the program, and 512 more for each channel from 1 on.
const STYLED = 128, STYLE_PROGRAM = 256, STYLE_CHANNEL = 512

// A key on a channel of its own has 1024 more for each channel from 1 on. It is told from others by all of that number.
const KEY_CHANNEL = 1024
const key = (pitch) => Number.isInteger(pitch) && pitch >= 0 && pitch < KEY_CHANNEL * 17 && pitch % KEY_CHANNEL < 128
const channelOf = (pitch, channel) => (pitch >= KEY_CHANNEL ? Math.floor(pitch / KEY_CHANNEL) - 1 : channel)
const byte = (value) => Math.max(0, Math.min(127, Math.round(value) || 0))

/**
 * The value of a curve of times and values by turns, straight between its points and flat outside. With `round`, as `roundAt`
 * takes it, parts of it repeat.
 */
export function valueAt(points, x, round) {
  const part = round && roundAt(round, x)
  if (part) x = part.from + ((x - part.from) % part.length)
  let low = 0
  let high = points.length / 2
  // The last point at or before x: of two at one time, the second counts from there on.
  while (low < high) {
    const mid = (low + high) >> 1
    if (points[mid * 2] <= x) low = mid + 1
    else high = mid
  }
  if (!low) return points[1]
  const [from, a, to, b] = points.slice(low * 2 - 2, low * 2 + 2)
  return to === undefined ? a : a + ((b - a) * (x - from)) / (to - from)
}

/** What a track plays from one source: `rate` is units of its time for each ms, `loop` the part that repeats. */
function piece({ notes, moves }, rate, loop) {
  const rows = []
  for (let i = 0; i + 3 < notes.length; i += 4) if (key(notes[i + 2])) rows.push(notes.slice(i, i + 4))
  rows.sort((a, b) => a[0] - b[0])
  // A loop of no length would never end.
  return { rows, moves: new Map(moves.map((move) => [move.what, move])), styled: moves.filter(({ what }) => what >= STYLED), rate, loop: loop && (loop.end - loop.start) / rate >= 10 ? loop : null }
}

function walk({ rate, loop }, position, ms) {
  const to = position + ms * rate
  return loop && position < loop.end && to >= loop.end ? loop.start + ((to - loop.start) % (loop.end - loop.start)) : to
}

/** How many ms the position `a` is after `b`, the shorter way round a loop that both are in. */
function apart({ rate, loop }, a, b) {
  let d = a - b
  if (loop && [a, b].every((x) => x >= loop.start - SLACK * rate && x <= loop.end + SLACK * rate)) {
    const length = loop.end - loop.start
    if (d > length / 2) d -= length
    else if (d < -length / 2) d += length
  }
  return d / rate
}

/**
 * `read()` gives the text of `app_hardware`, `context()` the AudioContext or null, and `tempo()` the tempo at the playhead and
 * the beat at second 0 as if it had always been so: `{ bpm, from }`. `onOutputs(access, names)` hears about the outputs and
 * `missing(text)` which tracks cannot be heard, empty once all can.
 */
export function createMidiOut({
  read,
  context,
  tempo,
  onOutputs = () => {},
  missing = () => {},
  requestMidi = () => navigator.requestMIDIAccess?.(),
  permissions = globalThis.navigator?.permissions,
  now = () => performance.now(),
  setTimer = (f, ms) => setInterval(f, ms),
  clearTimer = (id) => clearInterval(id),
}) {
  let midi = null
  let asking = null
  // Tracks by the id of their device.
  const tracks = new Map()
  let loop = null
  // The last report of the engine; `at` is when its position is heard.
  let recording = false
  let last = { at: 0, position: 0, playing: false, launches: [] }
  let reported = 0
  let dirty = false
  let loaded = -Infinity
  let timer
  let said = ''

  /** The time of `performance.now()` at which the sound of `time` on the audio clock is heard. */
  function heardAt(time) {
    const audio = context()
    if (!audio || !Number.isFinite(time)) return now()
    const stamp = audio.getOutputTimestamp && outputTimestamp(audio)
    if (stamp?.performanceTime > 0) return stamp.performanceTime + (time - stamp.contextTime) * 1000
    return now() + (time - audio.currentTime + (outputDelay(audio) || audio.baseLatency || 0)) * 1000
  }

  const outputs = () => (midi ? [...midi.outputs.values()].filter((port) => port.state !== 'disconnected') : [])

  // Sending

  /** Remembers what a device was playing as its cable came out: with power of its own, it goes on. */
  function lose(track) {
    const pitches = [...track.sounding].filter(([, { until }]) => until >= now()).map(([pitch]) => pitch)
    if (pitches.length || track.handPedal || track.songPedal) track.hanging ??= { channel: track.channel, pitches }
  }

  function send(track, data, at) {
    try {
      if (at > now()) track.port?.send(data, at)
      else track.port?.send(data)
      track.last = Math.max(track.last, at)
    } catch {
      // It was unplugged a moment ago; `connect` hears about that.
      lose(track)
      track.port = null
    }
  }

  function press(track, pitch, velocity, at) {
    // Behind the message that ends the same key of before a jump.
    const from = Math.max(at, now(), track.floors.get(pitch) ?? 0)
    send(track, [NOTE_ON | channelOf(pitch, track.channel), pitch & 127, Math.max(1, byte(velocity * 127))], from)
    track.sounding.set(pitch, { from, until: Infinity })
  }

  // A note-off or a pedal lift reaches every track on this channel. The copy that `record` plays is the same track as its own.
  function shares(track, holds) {
    for (const other of tracks.values()) {
      if (other.sounding !== track.sounding && track.port === other.port && track.channel === other.channel && holds(other)) return true
    }
    return false
  }

  function heldElsewhere(track, pitch, at) {
    return shares(track, (other) => {
      const key = other.sounding.get(pitch)
      return key && key.from <= at && key.until > at
    })
  }

  function pedal(track, down, at = now(), source = 'handPedal') {
    const was = track.handPedal || track.songPedal
    track[source] = down
    const pressed = track.handPedal || track.songPedal
    if (!!was === !!pressed || shares(track, (other) => other.handPedal || other.songPedal)) return
    send(track, [CONTROL | track.channel, 64, pressed ? 127 : 0], at)
  }

  function lift(track) {
    track.hands.clear()
    pedal(track, false)
  }

  function release(track, pitch, at) {
    // A key that is held by hand goes on.
    if (track.hands.has(pitch)) return
    // Never before its start, which may have been sent already.
    const from = track.sounding.get(pitch)?.from ?? 0
    const until = Math.max(at, now(), from)
    // Only an open-ended holder can take responsibility for a later release.
    // A written note may already have deferred its end to this hand. Honour
    // its remaining length without asking it to release the hand in turn.
    let end = until
    const deferred = shares(track, (other) => {
      const note = other.sounding.get(pitch)
      if (!note || note.from > until) return false
      if (note.until === Infinity) return true
      end = Math.max(end, note.until)
      return false
    })
    if (!deferred) send(track, [NOTE_OFF | channelOf(pitch, track.channel), pitch & 127, 0], end)
    track.sounding.set(pitch, { from, until })
  }

  /**
   * Ends everything that was sent, also what still waits in the queue of the port, which browsers cannot all clear. The
   * clock for the same device may clear that queue, so the ends are sent once more a little later.
   */
  function silence(track) {
    const time = now()
    const after = Math.max(track.last, time) + 1
    if (track.songPedal) {
      pedal(track, false, time, 'songPedal')
      if (after > time + 1 && !track.handPedal && !shares(track, (other) => other.handPedal || other.songPedal)) {
        send(track, [CONTROL | track.channel, 64, 0], after)
      }
    }
    const pitches = [...track.sounding].filter(([pitch, { until }]) => until >= time && !track.hands.has(pitch)).map(([pitch]) => pitch)
    for (const pitch of pitches) {
      if (!heldElsewhere(track, pitch, time)) send(track, [NOTE_OFF | channelOf(pitch, track.channel), pitch & 127, 0], time)
      if (after > time + 1 && !heldElsewhere(track, pitch, after)) send(track, [NOTE_OFF | channelOf(pitch, track.channel), pitch & 127, 0], after)
      track.sounding.delete(pitch)
      track.floors.set(pitch, after + 1)
    }
    if (pitches.length) track.again = { at: after + 150, pitches, port: track.port, channel: track.channel }
    track.playing = track.controls = track.next = null
  }

  /** Has the program and all values sent once more. */
  function again(track) {
    track.program = ''
    track.sent.clear()
  }

  function repeat(track) {
    const { at, pitches, port, channel } = track.again
    if (now() < at) return
    track.again = null
    try {
      for (const pitch of pitches) if (!(track.sounding.get(pitch)?.until >= now()) && !heldElsewhere(track, pitch, now())) port?.send([NOTE_OFF | channelOf(pitch, channel), pitch & 127, 0])
    } catch {
      // Unplugged devices hold no notes that could be ended.
    }
  }

  function move(track, what, value, at) {
    if (what >= STYLED) {
      const channel = what >= STYLE_CHANNEL ? Math.floor(what / STYLE_CHANNEL) - 1 : track.channel
      const number = what % STYLE_CHANNEL
      const isProgram = number === STYLE_PROGRAM
      const amount = byte(isProgram ? value - 1 : value)
      if (track.sent.get(what) === amount) return
      track.sent.set(what, amount)
      return send(track, isProgram ? [PROGRAM | channel, amount] : [CONTROL | channel, number - STYLED, amount], at)
    }
    if (what === 0) {
      const bend = Math.max(0, Math.min(16383, Math.round(8192 + value * (value < 0 ? 8192 : 8191))))
      if (track.sent.get(0) === bend) return
      track.sent.set(0, bend)
      return send(track, [BEND | track.channel, bend & 127, bend >> 7], at)
    }
    if (what === PRESSED) {
      const amount = byte(value * 127)
      if (track.sent.get(what) === amount) return
      track.sent.set(what, amount)
      return send(track, [PRESSURE | track.channel, amount], at)
    }
    const number = what === 1 ? 1 : track.settings[NUMBERS + what - 2]
    const amount = byte(what === 1 ? value * 127 : value)
    if (number === 64) {
      if (track.playing && track.heard) pedal(track, amount >= 64, at, 'songPedal')
      return
    }
    if (track.sent.get(what) === amount) return
    track.sent.set(what, amount)
    send(track, [CONTROL | track.channel, number, amount], at)
  }

  /** Bank and program as the song has them just after a position, once for each change and each time the device comes back. */
  function choose(track, position, at) {
    const soon = walk(track.song, position, PROGRAM_FIRST)
    const wanted = [BANK, FINE_BANK, PROGRAM_NUMBER].map((i) => {
      const steps = track.song.moves.get(PICKED + i)
      return steps ? Math.round(valueAt(steps.points, soon, steps.round)) : track.settings[i]
    })
    if (track.program === `${wanted}`) return
    track.program = `${wanted}`
    // The style of the next notes has its own once more.
    for (const what of track.sent.keys()) if (what >= STYLED) track.sent.delete(what)
    const [bank, fine, program] = wanted
    const tell = (time) => {
      if (bank >= 0) send(track, [CONTROL | track.channel, 0, byte(bank)], time)
      if (fine >= 0) send(track, [CONTROL | track.channel, 32, byte(fine)], time)
      if (program > 0) send(track, [PROGRAM | track.channel, byte(program - 1)], time)
    }
    tell(at)
    // After a jump another program may still wait in the queue of the port, and would win.
    if (track.picked > Math.max(at, now())) tell((at = track.picked + 1))
    track.picked = at
  }

  /** The program and the controllers with a number, where the song has them at a position. */
  function control(track, position, at) {
    choose(track, position, at)
    for (let i = 0; i < CONTROLLERS; i++) {
      if (!(track.settings[NUMBERS + i] > 0)) continue
      const curve = track.song.moves.get(i + 2)
      move(track, i + 2, curve ? valueAt(curve.points, position, curve.round) : track.settings[VALUES + i], at)
    }
  }

  // Playing

  /** Starts to play a source, 0 for the song, −1 for nothing and otherwise a cell. */
  function begin(track, source, at, position, middle = true) {
    const run = { source, at, position, held: new Map(), wheels: [], fresh: true }
    const what = track.source(source)
    if (middle && what) {
      for (const row of styleAt(what.rows, position)) {
        run.held.set(row[2], { end: Math.max(row[1], position + SWITCH_MS * what.rate), velocity: SWITCH, waits: true })
      }
      for (const [start, end, pitch, velocity] of what.rows) {
        if (start >= position) break
        if (end > position && end - start >= LONG * what.rate && velocity !== SWITCH) run.held.set(pitch, { end, velocity, waits: true })
      }
    }
    return run
  }

  function turn(track, run, what, position, at) {
    for (const wheel of [0, 1, PRESSED]) {
      const curve = what?.moves.get(wheel)
      // Without a curve a wheel goes back once, unless a hand moved it.
      if (!curve && (!run.fresh || track.wheels || !track.sent.has(wheel))) continue
      const value = curve ? valueAt(curve.points, position, curve.round) : 0
      if (run.wheels[wheel] === value) continue
      run.wheels[wheel] = value
      move(track, wheel, value, at)
    }
    // Ahead by a step, so that a style is there before its note, but never before its first point.
    const ahead = walk(what, position, STEP)
    for (const { what: styled, points } of what?.styled ?? []) {
      if (!points.length || ahead < points[0]) continue
      move(track, styled, valueAt(points, ahead), at)
    }
    run.fresh = false
  }

  /** The key switches of the last playing style before a position, for each channel. */
  function styleAt(rows, position) {
    const found = new Map()
    for (const row of rows) {
      if (row[0] >= position) break
      if (row[3] !== SWITCH) continue
      const channel = channelOf(row[2], -1)
      if (found.get(channel)?.[0][0] === row[0]) found.get(channel).push(row)
      else found.set(channel, [row])
    }
    return [...found.values()].flat()
  }

  /** Sends what a source plays until the time `until`, which it is `early` ms before. */
  function advance(track, run, until, early) {
    const what = track.source(run.source)
    if (!what) {
      run.at = Math.max(run.at, until)
      return
    }
    for (const [pitch, note] of run.held) {
      if (!note.waits) continue
      turn(track, run, what, run.position, run.at - early)
      press(track, pitch, note.velocity, run.at - early)
      note.waits = false
    }
    while (run.at < until) {
      const from = run.position
      let to = from + (until - run.at) * what.rate
      const wraps = what.loop && from < what.loop.end && to >= what.loop.end
      if (wraps) to = what.loop.end
      const time = (position) => run.at + (position - from) / what.rate - early
      const steps = (to - from) / what.rate
      for (let ms = 0; ms < steps; ms += STEP) turn(track, run, what, from + ms * what.rate, time(from + ms * what.rate))
      const end = (limit) => {
        for (const [pitch, note] of [...run.held].filter(([, note]) => note.end <= limit).sort(([, a], [, b]) => a.end - b.end)) {
          release(track, pitch, time(Math.max(from, note.end)))
          run.held.delete(pitch)
        }
      }
      for (let i = first(what.rows, from); i < what.rows.length && what.rows[i][0] < to; i++) {
        const [start, stop, pitch, velocity] = what.rows[i]
        end(start)
        // The same key again: the device needs its end first.
        if (run.held.has(pitch)) release(track, pitch, time(start))
        press(track, pitch, velocity, time(start))
        run.held.set(pitch, { end: Math.max(stop, start + SHORTEST * what.rate), velocity })
      }
      end(to)
      run.at = wraps ? time(to) + early : until
      run.position = to
      if (wraps) {
        letGo(track, run, run.at - early)
        const again = begin(track, run.source, run.at, what.loop.start)
        for (const [pitch, note] of again.held) {
          press(track, pitch, note.velocity, run.at - early)
          run.held.set(pitch, { ...note, waits: false })
        }
        run.position = what.loop.start
      }
    }
  }

  function first(rows, from) {
    let low = 0
    let high = rows.length
    while (low < high) {
      const mid = (low + high) >> 1
      if (rows[mid][0] < from) low = mid + 1
      else high = mid
    }
    return low
  }

  function letGo(track, run, at) {
    for (const pitch of run.held.keys()) release(track, pitch, at)
    run.held.clear()
  }

  /** Where the song is now, from the last report. */
  function here(track) {
    const late = now() - last.at
    return late > 50 ? { at: now(), position: walk(track.song, last.position, late) } : { at: last.at, position: last.position }
  }

  function launchOf(track) {
    const { launches } = last
    for (let i = 0; i + 5 < launches.length; i += 6) {
      if (launches[i] === track.id) return { source: launches[i + 1], progress: launches[i + 2], wait: launches[i + 3], next: launches[i + 4], beat: launches[i + 5] }
    }
    return { source: 0, progress: 0, wait: 0, next: 0, beat: 0 }
  }

  function start(track) {
    silence(track)
    const { at, position } = here(track)
    const { source, progress } = launchOf(track)
    track.controls = { at, position }
    const cell = source > 0 && track.source(source)
    track.playing = begin(track, source, at, cell ? walk(cell, progress * cell.length, at - last.at) : position)
  }

  /** Brings a track in line with what the engine reports: jumps, launches and the drift between two clocks. */
  function follow(track) {
    if (!track.port || !track.heard) return
    if (!track.playing) return start(track)
    const { source, progress, wait, next, beat } = launchOf(track)
    const { bpm, from } = tempo()
    if (track.next && wait !== track.next.wait) {
      if (source === track.next.source) {
        track.playing = track.next.run ?? begin(track, source, track.next.at, 0)
        track.next = null
      } else if (track.next.run) return start(track)
      else track.next = null
    }
    if (source !== track.playing.source) return start(track)
    if (wait) {
      let beats = beat - (from + (last.position * bpm) / 60)
      if (beats < 0 && loop) beats += ((loop.end - loop.start) * bpm) / 60
      const at = last.at + (Math.max(0, beats) * 60000) / bpm
      if (!track.next) track.next = { wait, source: next, at, run: null }
      else if (!track.next.run) Object.assign(track.next, { at, source: next })
    }
    // The controllers follow the song also while a cell plays.
    const off = apart(track.song, walk(track.song, last.position, track.controls.at - last.at), track.controls.position)
    if (Math.abs(off) > SLACK) return start(track)
    track.controls.at -= off * 0.2
    const what = track.source(source)
    if (source > 0 && what) what.rate = bpm / 60000
    // After the switch that was sent ahead, the report is still about the source before it.
    if (!what || track.next?.run) return
    if (source > 0 && !what.loop && progress >= 1) return
    const position = source > 0 ? progress * what.length : last.position
    const drift = apart(what, walk(what, position, track.playing.at - last.at), track.playing.position)
    if (Math.abs(drift) > SLACK) return start(track)
    track.playing.at -= drift * 0.2
  }

  function tick() {
    if (recording) return
    const time = now()
    if (dirty && (!last.playing || time - loaded >= REREAD)) load()
    const runs = last.playing && time - reported < LOST
    for (const track of tracks.values()) {
      if (track.again) repeat(track)
      for (const [pitch, { until }] of track.sounding) if (until < time - 1000) track.sounding.delete(pitch)
      if (!track.port) continue
      if (!runs || !track.heard) {
        if (track.playing) silence(track)
        control(track, last.position, time)
        continue
      }
      // Behind by this much, the notes that were missed are left out.
      if (!track.playing || track.playing.at < time - 400) start(track)
      const early = track.settings[DELAY]
      const horizon = time + AHEAD + early
      while (track.controls.at < horizon) {
        control(track, track.controls.position, track.controls.at - early)
        track.controls.position = walk(track.song, track.controls.position, STEP)
        track.controls.at += STEP
      }
      const { next } = track
      // Not the round that would begin just as another source takes over.
      advance(track, track.playing, Math.min(horizon, next ? next.at - SHORTEST : Infinity), early)
      if (!next || next.at > horizon) continue
      if (!next.run) {
        letGo(track, track.playing, next.at - early)
        next.run = begin(track, next.source, next.at, next.source ? 0 : walk(track.song, last.position, next.at - last.at))
      }
      advance(track, next.run, horizon, early)
    }
  }

  // The song

  function load() {
    dirty = false
    loaded = now()
    const text = read()
    const song = text ? JSON.parse(text) : { loop_start: 0, loop_end: 0, tracks: [] }
    loop = song.loop_end > song.loop_start ? { start: song.loop_start, end: song.loop_end } : null
    const { bpm } = tempo()
    const seen = new Set()
    for (const row of song.tracks) {
      seen.add(row.device)
      let track = tracks.get(row.device)
      const place = `${row.port}\n${row.settings[CHANNEL]}`
      if (track && track.place !== place) {
        lift(track)
        silence(track)
        track = null
      }
      if (!track) {
        track = { place, port: null, sounding: new Map(), floors: new Map(), hands: new Set(), sent: new Map(), last: 0, program: '', picked: 0, wheels: false, playing: null, controls: null, next: null, again: tracks.get(row.device)?.again ?? null }
        tracks.set(row.device, track)
      }
      if (track.left) {
        track.left = false
        again(track)
      }
      if (track.heard && !row.heard) {
        lift(track)
        silence(track)
      }
      if (track.songPedal && !row.settings.slice(NUMBERS, NUMBERS + CONTROLLERS).includes(64)) pedal(track, false, now(), 'songPedal')
      const cells = new Map(row.cells.map((cell) => [cell.cell, { ...piece(cell, bpm / 60000, cell.once ? null : { start: 0, end: cell.beats }), length: cell.beats }]))
      if (track.settings) for (let i = 0; i < CONTROLLERS; i++) if (track.settings[NUMBERS + i] !== row.settings[NUMBERS + i]) track.sent.delete(i + 2)
      Object.assign(track, { id: row.track, name: row.name, wanted: row.port, channel: byte(row.settings[CHANNEL] - 1) & 15, settings: row.settings, heard: row.heard, song: piece(row, 0.001, loop) })
      track.source = (id) => (id === 0 ? track.song : cells.get(id))
      // A note that was taken away while it sounds.
      const run = track.playing
      for (const [pitch, note] of run?.held ?? []) {
        const same = track.source(run.source)?.rows.find(([start, end, other]) => other === pitch && start <= run.position && end > run.position)
        if (same) note.end = same[1]
        else {
          release(track, pitch, run.at - row.settings[DELAY])
          run.held.delete(pitch)
        }
      }
    }
    for (const [device, track] of tracks) {
      if (seen.has(device)) continue
      lift(track)
      silence(track)
      tracks.delete(device)
    }
    connect()
    if (tracks.size) timer ??= setTimer(tick, TICK)
    else if (timer !== undefined) {
      clearTimer(timer)
      timer = undefined
    }
  }

  /** Finds the port of each track by its name. */
  function connect() {
    const ports = outputs()
    const lost = []
    for (const track of tracks.values()) {
      const port = ports.find(({ name }) => name === track.wanted) ?? null
      if (port !== track.port) {
        // Nothing can be sent to a device that is gone, and one that comes back knows nothing.
        if (track.port) {
          lose(track)
          lift(track)
          silence(track)
        }
        Object.assign(track, { port, playing: null, controls: null, next: null, again: null, last: 0, program: '', picked: 0 })
        track.sounding.clear()
        track.floors.clear()
        track.sent.clear()
        if (port && track.hanging) {
          const { channel, pitches } = track.hanging
          track.hanging = null
          for (const pitch of pitches) send(track, [NOTE_OFF | channelOf(pitch, channel), pitch & 127, 0], now())
          send(track, [CONTROL | channel, 64, 0], now())
        }
      }
      if (!port && track.wanted && midi) lost.push(track)
    }
    const text = lost.length ? `${[...new Set(lost.map(({ wanted }) => wanted))].join(' and ')} is not connected, so ${lost.map(({ name }) => name).join(' and ')} cannot be heard. The rest of the song plays.` : ''
    if (text !== said) missing((said = text))
  }

  function tell(access) {
    onOutputs(access, [...new Set(outputs().map(({ name }) => name).filter(Boolean))])
  }

  /** Asks for the MIDI outputs. The browser may put the question to the user. */
  function find() {
    if (midi) return tell(ACCESS.allowed)
    asking ??= Promise.resolve()
      .then(requestMidi)
      .catch(() => null)
      .then((access) => {
        asking = null
        if (!access) return tell(ACCESS.refused)
        midi = access
        midi.addEventListener('statechange', () => {
          connect()
          tell(ACCESS.allowed)
        })
        connect()
        tell(ACCESS.allowed)
      })
    return asking
  }

  const trackOf = (id) => [...tracks.values()].find((track) => track.id === id)

  return {
    find,

    /** The song changed. */
    changed() {
      dirty = true
      if (timer === undefined) load()
      if (!tracks.size || midi || asking) return
      // A page that was allowed before needs no question.
      asking = Promise.resolve(permissions?.query({ name: 'midi' }))
        .catch(() => null)
        .then((answer) => {
          asking = null
          if (answer?.state === 'granted') return find()
        })
      return asking
    },

    /** The engine reports `position` in seconds, which leaves it at `time` on the audio clock, and `launches` as `bl_launches` does. */
    update({ position, time, playing, launches = [] }) {
      const before = last.playing
      // Asked only for a hardware synth, as Firefox can hang on it.
      last = { at: tracks.size ? heardAt(time) : now(), position, playing, launches }
      reported = now()
      if (!tracks.size) return
      if (dirty && playing && !before) load()
      // Somebody may have turned the device to another sound since.
      if (playing && !before) for (const track of tracks.values()) track.program = ''
      if (playing) for (const track of tracks.values()) follow(track)
      if (playing || before) tick()
    },

    has: (id) => !!trackOf(id),

    /** Sustain from a keyboard, including the release when it disappears. */
    pedal(id, down) {
      const track = trackOf(id)
      if (track && (!down || (track.heard && track.port))) pedal(track, down)
    },

    /** End live notes without interrupting a written note on the same channel. */
    releaseHands() {
      for (const track of tracks.values()) {
        pedal(track, false)
        for (const pitch of track.hands) {
          track.hands.delete(pitch)
          if (!track.playing?.held.has(pitch) && !track.next?.run?.held.has(pitch)) release(track, pitch, now())
        }
      }
    },

    /** Whether a track has a hardware synth that is connected and heard. */
    ready(id) {
      const track = trackOf(id)
      return !!track?.port && track.heard
    },

    /** Play just this track from the song, once, using the same clock, notes and automation as playback.
     * The recorder calls step at least as often as the usual timer. No launcher cells or timeline loop. */
    record(id, position, time) {
      if (dirty) load()
      const track = trackOf(id)
      if (last.playing || recording) throw Error('Stop playback and recording first')
      if (!track?.port) throw Error('Choose a connected MIDI output for the synth')
      if (!track.song.rows.length) throw Error('This track has no notes to send')
      silence(track)
      const song = { ...track.song, loop: null }
      const solo = { ...track, song, source: () => song, program: '' }
      const early = solo.settings[DELAY]
      const at = heardAt(time)
      const run = begin(solo, 0, at, position)
      let next = at
      recording = true
      choose(solo, position, now())
      return {
        step() {
          if (last.playing || track.port !== solo.port || !solo.port || solo.port.state === 'disconnected') {
            throw Error('Playback started or the MIDI output was disconnected')
          }
          const horizon = now() + AHEAD + early
          if (run.at < now() - 400) throw Error('MIDI playback fell behind')
          while (next < horizon) {
            control(solo, position + (next - at) / 1000, next - early)
            next += STEP
          }
          advance(solo, run, horizon, early)
        },
        stop() {
          recording = false
          silence(solo)
          track.again = solo.again
          track.last = solo.last
          again(track)
        },
      }
    },

    /** A note played by hand, now or when `time` on the audio clock is heard. False if the track has no hardware synth. */
    play(id, pitch, velocity, on, time) {
      const track = trackOf(id)
      if (!track) return false
      if (!key(pitch)) return true
      const at = time === undefined ? now() : heardAt(time)
      if (on) {
        if (!track.heard || !track.port) return true
        track.hands.add(pitch)
        if (heldElsewhere(track, pitch, now())) track.sounding.set(pitch, { from: now(), until: Infinity })
        else press(track, pitch, velocity, at)
      } else if (track.hands.delete(pitch) && !track.playing?.held.has(pitch) && !track.next?.run?.held.has(pitch)) release(track, pitch, at)
      return true
    },

    /** What a playing style moves before a key that is pressed by hand: numbers as in the song and values by turns. False as for `play`. */
    style(id, moves) {
      const track = trackOf(id)
      if (!track) return false
      for (let i = 0; i + 1 < moves.length; i += 2) move(track, moves[i], moves[i + 1], now())
      return true
    },

    /** The wheels moved by hand: bend from −1 to 1, modulation and pressure from 0 to 1. False as for `play`. */
    wheels(id, bend, modulation, pressure) {
      const track = trackOf(id)
      if (!track) return false
      track.wheels = bend !== 0 || modulation !== 0 || pressure !== 0
      move(track, 0, bend, now())
      move(track, 1, modulation, now())
      move(track, PRESSED, pressure, now())
      return true
    },

    /** Sends the program and all values of a track again, for a device that was switched on late or changed by hand. */
    sendAgain(id) {
      const track = trackOf(id)
      if (track) again(track)
    },

    /** Ends every note on every device, also those that nobody here knows of. */
    endNotes() {
      for (const track of tracks.values()) {
        lift(track)
        silence(track)
        for (let pitch = 0; pitch < 128; pitch++) send(track, [NOTE_OFF | track.channel, pitch, 0], now())
        // Also a pedal that nobody holds any more here: its end is lost if the cable came out just before.
        send(track, [CONTROL | track.channel, 64, 0], now())
        send(track, [CONTROL | track.channel, ALL_NOTES_OFF, 0], now())
      }
    },

    /** The page goes away, or another song comes, which sends all of its own. */
    close() {
      for (const track of tracks.values()) {
        lift(track)
        silence(track)
        track.left = true
      }
      last = { ...last, playing: false, position: 0 }
    },
  }
}
