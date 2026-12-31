// What was played by hand while nothing was recording. See "Keeping what was just played" in docs/architecture.md.
import { REPEATED } from './live-take.js'

/** How long the notes of a track are remembered, in seconds. */
export const REMEMBERED_S = 300
/** With the song stopped, a longer pause than this begins a new part. */
export const PAUSE_S = 10
/** The song is where it should be if it is no further off than this, in seconds. */
const OFF_S = 0.08
/** Moves of a finger closer together than this are one, in seconds. */
const CLOSE_S = 0.02
/** This long before the loop begins, a hand is early for it. */
const EARLY_S = 0.05

/**
 * Remembers the notes of the last minutes, in parts: one for each track and each stretch that the song ran without a
 * jump, and with the song stopped one for each time without a long pause.
 *
 * `now()` is the audio clock, on which all times count. `place(second)` says what is at a second of the song: `beat` and
 * `bpm` there, and `loop`, null or `{ from, to, start, end }` with the beats and the seconds of a loop that is on.
 * `changed(some)` hears when there begins or ceases to be something to keep.
 */
export function createLastPlayed({ now, place, changed }) {
  let parts = []
  // The part that notes go to, and the one that `offer` gave.
  let current = null
  let offered = null
  // The last report of the engine, and the stretch the song is in: when its first beat was heard and which beat that is.
  let song = { playing: false }
  let run = null
  // The last moves of the wheels and of the pressure.
  let wheels = []
  let some = false

  function tell() {
    if (some === parts.length > 0) return
    some = !some
    changed(some)
  }

  // Where the song is in seconds at a time of the clock, if stretch `r` goes on.
  function at(r, time) {
    const since = time - r.began
    return r.loop && since > 0 ? r.at + (since % (r.loop.end - r.loop.start)) : r.at + since
  }

  function goesOn(r, loop) {
    if (JSON.stringify(r.around) !== JSON.stringify(loop)) return false
    const here = r.then && song.time >= r.then.began ? r.then : r
    const off = Math.abs(at(here, song.time) - song.position)
    return off < OFF_S || (here.loop && Math.abs(off - (loop.end - loop.start)) < OFF_S)
  }

  // The stretch that a note at `time` belongs to, or null with the song stopped.
  function stretch(time) {
    if (!song.playing) return null
    const { beat, bpm, loop } = place(song.position)
    if (!run || !goesOn(run, loop)) {
      const { time: heard, position } = song
      const round = loop && position < loop.end && { began: heard - (position - loop.start), at: loop.start, beat: loop.from, bpm, loop, around: loop }
      if (round && position >= loop.start) run = round
      // Before the loop the song runs straight up to it.
      else run = { began: heard, at: position, beat, bpm, loop: null, around: loop, then: round || null }
    }
    return run.then && time >= run.then.began - EARLY_S ? run.then : run
  }

  function forgetOld(track, time) {
    for (const part of parts) {
      if (part.track !== track) continue
      const found = part.events.findIndex((event) => event.time >= time - REMEMBERED_S)
      const kept = found < 0 ? part.events.length : found
      if (!kept) continue
      // Where the wheels were still counts for what follows.
      const turned = [2, 3].map((what) => part.events.slice(0, kept).findLast((event) => event.what === what))
      part.events.splice(0, kept, ...turned.filter(Boolean).sort((a, b) => a.time - b.time))
    }
    parts = parts.filter((part) => part === current || part.events.some((event) => event.what === 1))
  }

  function press({ track, pitch, velocity, time }) {
    const mine = stretch(time)
    const paused = current && !mine && !current.open.size && time - current.last > PAUSE_S
    if (!current || current.closed || current.track !== track || current.run !== mine || paused || time < current.events[0].time) {
      current = { track, run: mine, events: [], open: new Set(), fingers: new Map(), last: time, pressed: time, closed: false }
      for (const turn of wheels) current.events.push({ ...turn, time: Math.min(turn.time, time) })
      parts.push(current)
    }
    current.events.push({ what: 1, time, a: pitch, b: velocity })
    current.open.add(pitch)
    current.fingers.delete(pitch)
    current.last = current.pressed = Math.max(current.last, time)
    forgetOld(track, time)
    tell()
  }

  function lift({ track, pitch, time }) {
    for (const part of parts) {
      if (part.track !== track || !part.open.delete(pitch)) continue
      part.events.push({ what: 0, time, a: pitch, b: 0 })
      part.last = Math.max(part.last, time)
    }
  }

  // Tells hits of a held key that repeats from others, as live-take.js does.
  const marked = (note) => (note.repeats ? { ...note, pitch: note.pitch + REPEATED } : note)

  return {
    /** Hears each report of the engine: whether the song plays, and which second of it was heard at `time`. */
    song({ time, position, playing }) {
      song = { time, position, playing: playing && time !== undefined }
      if (!song.playing) run = null
    },

    /** Hears every note, as `onHeard` of live-play.js gives it. One that is `recorded` is not remembered. */
    note(note, recorded = false) {
      if (note.type !== 'on') lift(marked(note))
      else if (!recorded) press(marked(note))
    },

    /** Hears every move of the wheels, as `onWheels` of live-play.js gives it. */
    wheels({ bend, modulation, pressure = 0, time }) {
      const [turned, pressed] = [2, 3].map((what) => wheels.find((turn) => turn.what === what) ?? { what, a: 0, b: 0 })
      const moves = []
      if (turned.a !== bend || turned.b !== modulation) moves.push({ what: 2, time, a: bend, b: modulation })
      if (pressed.a !== pressure) moves.push({ what: 3, time, a: pressure, b: 0 })
      wheels = [...wheels.filter(({ what }) => !moves.some((move) => move.what === what)), ...moves]
      if (current && !current.closed) current.events.push(...moves)
    },

    /** Hears every move of a finger, as `onFinger` of live-play.js gives it. */
    finger({ pitch, bend, brightness, pressure, time }) {
      if (!current?.open.has(pitch)) return
      const before = current.fingers.get(pitch) ?? [null, null, null]
      current.fingers.set(pitch, before)
      for (const [k, value] of [bend, brightness, pressure].entries()) {
        const last = before[k]
        if (value === (last?.b ?? 0)) continue
        if (last && time - last.time < CLOSE_S) last.b = value
        else {
          before[k] = { what: 4 + k, time, a: pitch, b: value }
          current.events.push(before[k])
        }
      }
    },

    /**
     * The part that was played last, or null: its `track`; `run`, null with the song stopped, or the `beat` and `bpm` where
     * the song was at second 0 and the beat `end` of the loop it went round, else 0; and `events` as `keep` of
     * live-take.js has them. Keys that are down end here. It stays until `forget`.
     */
    offer() {
      // The last note counts, not the last part: the song may have gone on under a held one.
      offered = parts.reduce((best, part) => (!best || part.pressed >= best.pressed ? part : best), null)
      if (!offered) return null
      const time = Math.max(now(), offered.last)
      for (const pitch of offered.open) offered.events.push({ what: 0, time, a: pitch, b: 0 })
      offered.open.clear()
      offered.closed = true
      const { track, run, events } = offered
      const began = run ? run.began : events.find((event) => event.what === 1).time
      return {
        track,
        run: run && { beat: run.beat, bpm: run.bpm, end: run.loop ? run.loop.to : 0 },
        events: events.map(({ what, time, a, b }) => [what, time - began, a, b]),
      }
    },

    /** Forgets the part that `offer` gave, once it is in the song. */
    forget() {
      parts = parts.filter((part) => part !== offered)
      offered = null
      tell()
    },

    /** Forgets everything, for another song. */
    clear() {
      parts = []
      current = offered = null
      tell()
    },
  }
}

/** Remembers in the settings which track of which song was played last, for after a reload. */
export function createPlayedTrack(settings) {
  const of = (song) => {
    const saved = settings.get('playedTrack')
    return song !== undefined && saved?.song === song && Number.isInteger(saved.track) ? saved.track : 0
  }
  return {
    /** The track, or 0. */
    of,
    note(song, { type, track }) {
      if (type === 'on' && song !== undefined && of(song) !== track) settings.set('playedTrack', { song, track })
    },
  }
}
