// Plays the chord pads: from the pointer, the number keys and MIDI keyboards. See "Chord pads" in docs/architecture.md.
import { isTextTarget } from './note-input.js'
import { unpackChord } from './chord-sound.js'

/** The positions of the keys for the pads, in order. */
export const PAD_CODES = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal']
// The pad for each key of an octave from C: the white ones have the chords of the key, the black ones those that are borrowed.
const PIANO_PADS = [0, 7, 1, 8, 2, 3, 9, 4, 10, 5, 11, 6]
const LOUDNESS = 0.8
/** How long a pad sounds that was pressed without holding it, as a screen reader does. */
export const TAP_MS = 1200

// The next two stand in app/chord_pads.blood as well.
const STRUM_MS = 30
// For each way to play that has a rhythm: beats from one chord to the next, and where in the beat the first one is.
const RHYTHMS = { 3: [1, 0], 4: [0.5, 0], 5: [1, 0.5] }
/** How much of each step a chord in a rhythm sounds. */
const GATE = 0.8
// The place of the song is asked again at least this often, as it can jump.
const LOOK_MS = 60
const EARLY = 0.01

/**
 * `chord(pad, on)` tells the app that a pad went down or up. Going down returns what it plays as one number, 0 for nothing (see
 * `app_chord_pad`). A pad keeps what it began with until it is let go, so a new key of the song never leaves a note behind.
 * `send(event)` takes a note as `createNoteInput` gives them. `now()` is the audio clock. `song()` returns `{ playing, beat, bpm }`.
 */
export function createChordPads({ chord, send, now, song }) {
  let on = false
  // What holds a pad, to what it plays.
  const voices = new Map()
  let tap = 0

  function end(id, voice, pitch) {
    if (voice.sounding.delete(pitch)) send({ type: 'off', pitch, velocity: 0, time: now(), channel: 0, source: 'pads', deviceId: `pads ${id}` })
  }

  function start(id, voice, pitch) {
    voice.sounding.add(pitch)
    send({ type: 'on', pitch, velocity: voice.velocity, time: now(), channel: 0, source: 'pads', deviceId: `pads ${id}` })
  }

  function later(voice, ms, act) {
    const timer = setTimeout(() => {
      voice.timers.delete(timer)
      act()
    }, ms)
    voice.timers.add(timer)
  }

  // With the song stopped, the first beat is when the pad went down.
  function beatOf(voice) {
    const { playing, beat, bpm } = song()
    if (playing !== voice.playing) voice.next = null
    voice.playing = playing
    return { bpm, beat: playing ? beat : ((now() - voice.began) * bpm) / 60 }
  }

  function strike(id, voice, step, bpm) {
    for (const pitch of voice.keys) start(id, voice, pitch)
    const struck = (voice.struck = {})
    later(voice, (step * GATE * 60000) / bpm, () => {
      if (voice.struck === struck) for (const pitch of voice.keys) end(id, voice, pitch)
    })
  }

  function follow(id, voice, [step, first]) {
    const { beat, bpm } = beatOf(voice)
    const following = (after) => Math.ceil((after - first) / step) * step + first
    // The song went back or jumped ahead.
    if (voice.next === null || voice.next - beat > step * 1.5 || beat - voice.next > step) voice.next = following(beat - EARLY)
    if (beat >= voice.next - EARLY) {
      strike(id, voice, step, bpm)
      voice.next = following(beat + step / 2)
    }
    later(voice, Math.max(1, Math.min(LOOK_MS, ((voice.next - beat) * 60000) / bpm)), () => follow(id, voice, [step, first]))
  }

  function release(id) {
    const voice = voices.get(id)
    if (!voice) return false
    voices.delete(id)
    for (const timer of voice.timers) clearTimeout(timer)
    for (const pitch of [...voice.sounding]) end(id, voice, pitch)
    if (![...voices.values()].some(({ pad }) => pad === voice.pad)) chord(voice.pad, false)
    return true
  }

  function press(id, pad, velocity) {
    release(id)
    const [way, ...keys] = unpackChord(chord(pad, true))
    if (!keys.length) return
    const voice = { pad, keys, velocity, sounding: new Set(), timers: new Set(), began: now(), next: null, playing: null, struck: null }
    voices.set(id, voice)
    if (RHYTHMS[way]) {
      follow(id, voice, RHYTHMS[way])
      return
    }
    keys.forEach((pitch, i) => {
      if (way === 2 && i) later(voice, i * STRUM_MS, () => start(id, voice, pitch))
      else start(id, voice, pitch)
    })
  }

  function releaseAll() {
    clearTimeout(tap)
    for (const id of [...voices.keys()]) release(id)
  }

  function onKeyDown(event) {
    const pad = PAD_CODES.indexOf(event.code)
    if (!on || pad < 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    if (isTextTarget(event.target) || isTextTarget(globalThis.document?.activeElement)) return
    event.preventDefault()
    if (!event.repeat && !voices.has(event.code)) press(event.code, pad, LOUDNESS)
  }

  function onKeyUp(event) {
    // It ends even if Ctrl went down or a text field was entered in between.
    if (release(event.code)) event.preventDefault()
  }

  const onHidden = () => {
    if (document.hidden) releaseAll()
  }
  window.addEventListener('keydown', onKeyDown, true)
  window.addEventListener('keyup', onKeyUp, true)
  window.addEventListener('blur', releaseAll)
  document.addEventListener('visibilitychange', onHidden)

  return {
    /** Opens or closes the pads for all keys. */
    use(open) {
      on = open
      if (!on) releaseAll()
    },

    /** What the app asks for: the number of a pad from 1 on holds it, 0 lets go, and 100 more plays it for a moment. */
    point(number) {
      if (number > 100) {
        clearTimeout(tap)
        press('tap', number - 101, LOUDNESS)
        tap = setTimeout(() => release('tap'), TAP_MS)
      } else if (number > 0) press('pointer', number - 1, LOUDNESS)
      else release('pointer')
    },

    /** Takes a note of a MIDI keyboard for a pad. False if it is an ordinary note. */
    midi({ type, pitch, velocity, channel, deviceId }) {
      const id = `${deviceId}:${channel}:${pitch}`
      if (type === 'off') return release(id)
      if (!on) return false
      press(id, PIANO_PADS[pitch % 12], velocity)
      return true
    },

    releaseAll,

    close() {
      releaseAll()
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp, true)
      window.removeEventListener('blur', releaseAll)
      document.removeEventListener('visibilitychange', onHidden)
    },
  }
}
