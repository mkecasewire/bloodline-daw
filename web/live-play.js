// Playing the instrument of a track by hand. See "Playing by hand" in docs/architecture.md.
import { inCommon } from './mpe.js'
import { createChordPads } from './chord-pads.js'
import { createNoteInput, toAudioTime } from './note-input.js'
import { createPlaySurface } from './play-surface.js'

const SHORTEST_MS = 150

/**
 * Sends the notes of MIDI keyboards and computer keys to one track.
 *
 * `play(track, pitch, velocity, on)` makes the sound. `wheels(track, bend, modulation, pressure)` sets bend (−1 to 1),
 * modulation and the pressure of the held keys (0 to 1) for the whole track. `pedal(track, value)` tells an instrument about the sustain
 * pedal (0 to 1), which holds the notes here. `onNote({ type, pitch, velocity, time, track, source })` hears
 * every key, with its time in seconds on the audio clock of `context`; `type` is `on` or `off`, and `onHeard` hears the same of
 * every note that this plays. While keys repeat they go to `repeat.key` in place of `play`, with the same words, and whoever plays them
 * tells what is heard. `repeat.step(beats)` and `repeat.press(pitch, pressure)` say how fast and how hard. A pitch held
 * on several keyboards is one note, which ends with the last of them. `onWheels({ bend, modulation, pressure, time })` hears every
 * move of the wheels in the same way. `express(track, pitch, bend, brightness, pressure)` moves the finger on one key, and `onFinger` hears
 * it as `{ pitch, bend, brightness, pressure, time }`, after the note. `onKeys({ octave, velocity })` hears
 * about the computer keys, `onDevices(names, devices)` about MIDI keyboards, `onGone(names)` about those that were just unplugged, none once all are back,
 * and `report(text)` about problems. `taken(deviceId, data)` says that a press is not a note but for a control.
 * `onErase(on)` is that of `createNoteInput`. `onLift({ pitch, up, time })` hears when nobody holds a key any more whose note goes on by the pedal, and when it is down again.
 * `elsewhere` is that of `createNoteInput`, and `onWheels`, `onFinger` and `onLift` get the track after what is said below.
 * `tame(deviceId, event)` gives the bytes that count, as in `createNoteInput`.
 * `chord` and `song` are for the chord pads, see `createChordPads`, and `surface` has `element` and `at` of `createPlaySurface`.
 * Create it before the UI host, so that a key that is a note never becomes a shortcut.
 */
export function createLivePlay({ context, play, repeat, wheels, pedal = () => {}, express = () => {}, hardwarePedal = () => {}, onNote, onHeard = () => {}, onWheels, onFinger = () => {}, onKeys, onDevices, onGone = () => {}, onErase, onLift = () => {}, report, taken, tame, elsewhere, chord = () => 0, song = () => ({ playing: false, beat: 0, bpm: 120 }), surface }) {
  let track = 0
  // Whether its instrument bends each note on its own. For the others the wheels do what all fingers have in common.
  let separate = false
  let common = { bend: 0, pressure: 0 }
  // Pitch to the finger on it, for keyboards that tell them apart.
  const fingers = new Map()
  // Pitch to the keyboards that hold it, for the notes that sound.
  const held = new Map()
  // The keyboards that hold a pitch only by the pedal, as `pitch holder`, and the pitches that no key holds.
  const resting = new Set()
  const lifted = new Set()
  // How hard each was struck, and the beats between two hits while keys repeat, otherwise 0.
  const struck = new Map()
  let step = 0
  // The last keyboard to move each wheel owns it until another takes over.
  const bend = { value: 0 }
  const modulation = { value: 0 }
  // The channel's own pressure, or that of the hardest pressed key.
  const pressure = { value: 0 }

  function move(time) {
    const now = { bend: Math.min(1, Math.max(-1, bend.value + common.bend / 2)), modulation: modulation.value, pressure: Math.max(pressure.value, common.pressure) }
    wheels(track, now.bend, now.modulation, now.pressure)
    onWheels({ ...now, time }, track)
  }

  // After the last finger the wheels stay, so that what still rings keeps its pitch.
  function gather(time) {
    if (separate || !fingers.size) return
    const now = inCommon([...fingers.values()])
    if (now.bend === common.bend && now.pressure === common.pressure) return
    common = { bend: now.bend, pressure: now.pressure }
    move(time)
  }

  function rest() {
    fingers.clear()
    if (!common.bend && !common.pressure) return
    common = { bend: 0, pressure: 0 }
    move(toAudioTime(context))
  }

  function touch({ pitch, finger, time, channel, deviceId }) {
    // The last finger on a pitch leads.
    if (!track || [...(held.get(pitch) ?? [])].at(-1) !== `${deviceId}:${channel}`) return
    // Of a key that repeats, only the pressure counts.
    if (step) return repeat.press(pitch, finger.pressure)
    fingers.set(pitch, finger)
    if (!separate) return gather(time)
    express(track, pitch, finger.bend, finger.brightness, finger.pressure)
    onFinger({ pitch, ...finger, time }, track)
  }

  // All keyboards share the instrument's pedal. Lifting one leaves the others down.
  const pedals = new Map()
  // The same for hardware synths, which only hear of a pedal that goes down or up.
  const pressed = new Set()
  function control({ type, value, time, deviceId, channel, down }) {
    if (type === 'sustain') {
      if (!track) return
      const key = `${deviceId}:${channel}`
      if (value) pedals.set(key, value)
      else pedals.delete(key)
      pedal(track, Math.max(0, ...pedals.values()))
      const was = pressed.size > 0
      if (down) pressed.add(key)
      else pressed.delete(key)
      if (was !== (pressed.size > 0)) hardwarePedal(track, !was)
      return
    }
    const wheel = { pitchBend: bend, modulation, pressure }[type]
    // The pads play their pressure as loudness then.
    if (!track || !wheel || (step && type === 'pressure')) return
    wheel.device = deviceId
    wheel.value = value
    move(time)
  }

  function release(deviceId) {
    // A half pedal below the sustain threshold gets no pedal-up event from note-input.
    let lifted = false
    for (const key of pedals.keys()) {
      if (key.slice(0, key.lastIndexOf(':')) !== deviceId) continue
      pedals.delete(key)
      lifted = true
    }
    if (lifted) pedal(track, Math.max(0, ...pedals.values()))
    if (![bend, modulation, pressure].some((wheel) => wheel.device === deviceId)) return
    for (const wheel of [bend, modulation, pressure]) {
      if (wheel.device === deviceId) {
        wheel.value = 0
        wheel.device = undefined
      }
    }
    move(toAudioTime(context))
  }

  // `holder` let go of a key and the pedal keeps its note.
  function letGo(pitch, holder, time) {
    if (!held.get(pitch)?.has(holder)) return
    resting.add(`${pitch} ${holder}`)
    settle(pitch, time)
  }

  function settle(pitch, time) {
    if (lifted.has(pitch) || ![...held.get(pitch)].every((holder) => holder === 'editor' || resting.has(`${pitch} ${holder}`))) return
    lifted.add(pitch)
    onLift({ pitch, up: true, time }, track)
  }

  function lift({ pitch, time, channel, deviceId }) {
    letGo(pitch, `${deviceId}:${channel}`, time)
    // The key of a chord pad holds several notes.
    for (const key of held.keys()) letGo(key, `pads ${deviceId}:${channel}:${pitch}:0`, time)
  }

  function receive({ type, pitch, velocity, time, channel, source, deviceId, finger }) {
    const holder = `${deviceId ?? source}:${channel}`
    const holders = held.get(pitch)
    if (type === 'on') {
      if (!track) return
      if (holders) holders.add(holder)
      else held.set(pitch, new Set([holder]))
      if (lifted.delete(pitch)) onLift({ pitch, up: false, time }, track)
    } else {
      if (!holders?.delete(holder)) return
      resting.delete(`${pitch} ${holder}`)
      if (holders.size) return settle(pitch, time)
      held.delete(pitch)
      fingers.delete(pitch)
    }
    const note = { type, pitch, velocity, time, track, source }
    if (type === 'on') struck.set(pitch, velocity)
    if (step) {
      repeat.key(track, pitch, velocity, type === 'on')
      if (type === 'on' && finger?.pressure) repeat.press(pitch, finger.pressure)
      return onNote(note)
    }
    if (type === 'on') {
      if (finger) fingers.set(pitch, finger)
      // Other keyboards have their notes on the key.
      else if (fingers.size) fingers.set(pitch, { bend: 0, brightness: 0, pressure: 0 })
      else if (common.bend || common.pressure) rest()
      // The note starts where the finger is.
      if (separate && finger) express(track, pitch, finger.bend, finger.brightness, finger.pressure)
    }
    gather(time)
    play(track, pitch, velocity, type === 'on')
    onHeard(note)
    onNote(note)
    if (type === 'on' && separate && finger) onFinger({ pitch, ...finger, time }, track)
  }

  function press({ pitch, value, channel, deviceId }) {
    if (!step) return
    for (const [key, holders] of held) {
      if ((pitch ?? key) === key && holders.has(`${deviceId}:${channel}`)) repeat.press(key, value)
    }
  }

  const pads = createChordPads({ chord, song, send: receive, now: () => toAudioTime(context) })
  const hands = surface && createPlaySurface({
    ...surface,
    send: receive,
    touch,
    modulate: (value) => control({ type: 'modulation', value, time: toAudioTime(context), deviceId: 'surface' }),
    now: () => toAudioTime(context),
  })

  // The note that is held in the note editor.
  let written = null
  let started = 0
  let ending = 0

  function endWritten() {
    clearTimeout(ending)
    const holders = held.get(written)
    if (!holders?.delete('editor') || holders.size) return
    held.delete(written)
    play(track, written, 0, false)
  }

  // The key that the pointer holds below an instrument. Once the window has lost the focus with it, only a new press counts.
  let pointed = null
  let lost = false
  const pressing = (type, pitch, velocity) => receive({ type, pitch, velocity, time: toAudioTime(context), channel: 0, source: 'panel', deviceId: null })

  function endPressed() {
    const pitch = pointed
    pointed = null
    if (pitch !== null) pressing('off', pitch, 0)
  }

  // The keys the tuning panel is holding, at most two.
  let tuned = []
  function endTuned() {
    const keys = tuned
    tuned = []
    const time = toAudioTime(context)
    for (const pitch of keys) receive({ type: 'off', pitch, velocity: 0, time, channel: 0, source: 'tuning', deviceId: null })
  }

  function losePressed() {
    if (this === document && !document.hidden) return
    if (pointed !== null) { endPressed(); lost = true }
    if (tuned.length) endTuned()
  }
  const { window, document } = globalThis
  window?.addEventListener('blur', losePressed)
  window?.addEventListener('pagehide', losePressed)
  document?.addEventListener('visibilitychange', losePressed)

  // The names of the MIDI keyboards, and of those that were here before.
  let names = []
  let gone = []

  const input = createNoteInput({
    context,
    onNote: (note) => (note.source === 'midi' && pads.midi(note)) || receive(note),
    onFinger: touch,
    onLift: lift,
    onControl: control,
    onPressure: press,
    onRelease: release,
    onKeyboard: ({ octave, velocity }) => onKeys({ octave, velocity }),
    onDevices(devices) {
      const now = devices.map(({ name }) => name)
      const missing = [...new Set([...gone, ...names])].filter((name) => !now.includes(name))
      if (missing.join('\n') !== gone.join('\n')) onGone(missing)
      gone = missing
      names = now
      onDevices(now, devices)
    },
    onProblem: report,
    onErase,
    taken,
    tame,
    elsewhere,
  })

  return {
    /** Chooses the track that sounds, 0 for none, and whether its instrument bends `each` note on its own. The notes on the one before it end. */
    setTrack(id, each = false, octave = -2) {
      // The app supplies a starting octave once per instrument, including a new voice on the same track.
      if (octave >= -1) input.setOctave(octave)
      if (id === track && each === separate) return
      pads.releaseAll()
      hands?.releaseAll()
      input.releaseAll()
      endWritten()
      endPressed()
      endTuned()
      if (track) rest()
      track = id
      separate = each
    },

    setFingers: input.setFingers,
    releaseDevice: input.releaseDevice,

    /**
     * Plays the note being written in the editor in place of the one before, or ends it for the pitch `null`. It is not
     * a played note, so `onNote` does not hear it. A short click is heard for `SHORTEST_MS`.
     */
    sound(pitch, velocity) {
      if (pitch === null) {
        clearTimeout(ending)
        ending = setTimeout(endWritten, SHORTEST_MS - (performance.now() - started))
        return
      }
      endWritten()
      if (!track) return
      written = pitch
      started = performance.now()
      if (held.has(pitch)) held.get(pitch).add('editor')
      else held.set(pitch, new Set(['editor']))
      play(track, pitch, velocity, true)
    },

    /** Plays the key that the pointer holds in place of the one before, or ends it for the pitch `null`. It is a played note like any other. */
    press(pitch, velocity) {
      endPressed()
      if (pitch === null) lost = false
      if (pitch === null || lost || !track) return
      pointed = pitch
      pressing('on', pitch, velocity)
    },

    /**
     * Plays one or two keys of the tuning panel, in place of those before. An empty list ends them.
     * They follow the song's tuning, because they go to the track that notes played by hand go to.
     */
    hearTuning(keys, velocity = 0.8) {
      endTuned()
      if (!track || !keys.length) return
      tuned = keys.filter((pitch) => pitch >= 0 && pitch <= 127)
      const time = toAudioTime(context)
      for (const pitch of tuned) receive({ type: 'on', pitch, velocity, time, channel: 0, source: 'tuning', deviceId: null })
    },

    /**
     * Has held keys repeat every `beats`, or not any more for 0. Those that are down begin to repeat, and are silent after
     * that until they are pressed again.
     */
    repeat(beats) {
      const turned = !beats !== !step
      const time = toAudioTime(context)
      const keys = turned ? [...held].filter(([, holders]) => [...holders].some((holder) => holder !== 'editor')).map(([pitch]) => pitch) : []
      for (const pitch of keys) {
        if (step) repeat.key(track, pitch, 0, false)
        else {
          play(track, pitch, 0, false)
          onHeard({ type: 'off', pitch, velocity: 0, time, track })
        }
      }
      if (beats && turned && pressure.value) {
        pressure.value = 0
        move(time)
      }
      if (beats && turned) rest()
      step = beats
      repeat.step(beats)
      if (beats) for (const pitch of keys) repeat.key(track, pitch, struck.get(pitch), true)
    },

    /** Turns the computer keys into notes, or back into shortcuts. */
    useKeys: (on) => input.setKeyboardEnabled(on),

    /** Takes the computer keys of another page too, as `listen` in note-input.js. */
    listen: input.listen,

    /** Asks the browser for MIDI keyboards. Resolves to whether it allowed them. */
    useMidi: () => input.connectMidi(),

    /** Takes MIDI messages of something that is not a MIDI device, as `hear` in note-input.js, and lets go of them. */
    hear: input.hear,
    unplug: input.unplug,

    /** Opens or closes the chord pads, and plays them for the app. */
    usePads: pads.use,
    playPad: pads.point,

    /** Tells which keys the surface to play on has, 0 while it is closed. */
    useSurface: hands?.use,

    releaseAll() {
      endPressed()
      endTuned()
      pads.releaseAll()
      hands?.releaseAll()
      input.releaseAll()
      endWritten()
    },
    close() {
      endPressed()
      endTuned()
      window?.removeEventListener('blur', losePressed)
      window?.removeEventListener('pagehide', losePressed)
      document?.removeEventListener('visibilitychange', losePressed)
      pads.close()
      hands?.close()
      input.close()
    },
  }
}
