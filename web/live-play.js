// Playing the instrument of a track by hand. See "Playing by hand" in docs/architecture.md.
import { createNoteInput, toAudioTime } from './note-input.js'

const SHORTEST_MS = 150

/**
 * Sends the notes of MIDI keyboards and computer keys to one track.
 *
 * `play(track, pitch, velocity, on)` makes the sound. `wheels(track, bend, modulation, pressure)` sets bend (−1 to 1),
 * modulation and the pressure of the held keys (0 to 1) for the whole track. `onNote({ type, pitch, velocity, time, track, source })` hears
 * every key, with its time in seconds on the audio clock of `context`; `type` is `on` or `off`, and `onHeard` hears the same of
 * every note that this plays. While keys repeat they go to `repeat.key` in place of `play`, with the same words, and whoever plays them
 * tells what is heard. `repeat.step(beats)` and `repeat.press(pitch, pressure)` say how fast and how hard. A pitch held
 * on several keyboards is one note, which ends with the last of them. `onWheels({ bend, modulation, pressure, time })` hears every
 * move of the wheels in the same way. `onKeys({ octave, velocity })` hears
 * about the computer keys, `onDevices(names)` about MIDI keyboards, `onGone(names)` about those that were just unplugged, none once all are back,
 * and `report(text)` about problems. `taken(deviceId, data)` says that a press is not a note but for a control.
 * Create it before the UI host, so that a key that is a note never becomes a shortcut.
 */
export function createLivePlay({ context, play, repeat, wheels, onNote, onHeard = () => {}, onWheels, onKeys, onDevices, onGone = () => {}, report, taken }) {
  let track = 0
  // Pitch to the keyboards that hold it, for the notes that sound.
  const held = new Map()
  // How hard each was struck, and the beats between two hits while keys repeat, otherwise 0.
  const struck = new Map()
  let step = 0
  // The last keyboard to move each wheel owns it until another takes over.
  const bend = { value: 0 }
  const modulation = { value: 0 }
  // The channel's own pressure, or that of the hardest pressed key.
  const pressure = { value: 0 }

  function move(time) {
    wheels(track, bend.value, modulation.value, pressure.value)
    onWheels({ bend: bend.value, modulation: modulation.value, pressure: pressure.value, time })
  }

  function control({ type, value, time, deviceId }) {
    const wheel = { pitchBend: bend, modulation, pressure }[type]
    // The pads play their pressure as loudness then.
    if (!track || !wheel || (step && type === 'pressure')) return
    wheel.device = deviceId
    wheel.value = value
    move(time)
  }

  function release(deviceId) {
    if (![bend, modulation, pressure].some((wheel) => wheel.device === deviceId)) return
    for (const wheel of [bend, modulation, pressure]) {
      if (wheel.device === deviceId) {
        wheel.value = 0
        wheel.device = undefined
      }
    }
    move(toAudioTime(context))
  }

  function receive({ type, pitch, velocity, time, channel, source, deviceId }) {
    const holder = `${deviceId ?? source}:${channel}`
    const holders = held.get(pitch)
    if (type === 'on') {
      if (!track) return
      if (holders) holders.add(holder)
      else held.set(pitch, new Set([holder]))
    } else {
      if (!holders?.delete(holder) || holders.size) return
      held.delete(pitch)
    }
    if (type === 'on') struck.set(pitch, velocity)
    const note = { type, pitch, velocity, time, track, source }
    if (step) repeat.key(track, pitch, velocity, type === 'on')
    else {
      play(track, pitch, velocity, type === 'on')
      onHeard(note)
    }
    onNote(note)
  }

  function press({ pitch, value, channel, deviceId }) {
    if (!step) return
    for (const [key, holders] of held) {
      if ((pitch ?? key) === key && holders.has(`${deviceId}:${channel}`)) repeat.press(key, value)
    }
  }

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

  // The names of the MIDI keyboards, and of those that were here before.
  let names = []
  let gone = []

  const input = createNoteInput({
    context,
    onNote: receive,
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
      onDevices(now)
    },
    onProblem: report,
    taken,
  })

  return {
    /** Chooses the track that sounds, 0 for none. The notes on the one before it end. */
    setTrack(id) {
      if (id === track) return
      input.releaseAll()
      endWritten()
      track = id
    },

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
      step = beats
      repeat.step(beats)
      if (beats) for (const pitch of keys) repeat.key(track, pitch, struck.get(pitch), true)
    },

    /** Turns the computer keys into notes, or back into shortcuts. */
    useKeys: (on) => input.setKeyboardEnabled(on),

    /** Asks the browser for MIDI keyboards. Resolves to whether it allowed them. */
    useMidi: () => input.connectMidi(),

    releaseAll: input.releaseAll,
    close: input.close,
  }
}
