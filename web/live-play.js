// Playing the instrument of a track by hand. See "Playing by hand" in docs/architecture.md.
import { createNoteInput, toAudioTime } from './note-input.js'

/**
 * Sends the notes of MIDI keyboards and computer keys to one track.
 *
 * `play(track, pitch, velocity, on)` makes the sound. `wheels(track, bend, modulation)` sets bend (−1 to 1)
 * and modulation (0 to 1) for the whole track. `onNote({ type, pitch, velocity, time, track, source })` hears
 * every note that was sent, with its time in seconds on the audio clock of `context`; `type` is `on` or `off`. A pitch held
 * on several keyboards is one note, which ends with the last of them. `onWheels({ bend, modulation, time })` hears every
 * move of the wheels in the same way. `onKeys({ octave, velocity })` hears
 * about the computer keys, `onDevices(names)` about MIDI keyboards and `report(text)` about problems.
 * Create it before the UI host, so that a key that is a note never becomes a shortcut.
 */
export function createLivePlay({ context, play, wheels, onNote, onWheels, onKeys, onDevices, report }) {
  let track = 0
  // Pitch to the keyboards that hold it, for the notes that sound.
  const held = new Map()
  // The last keyboard to move each wheel owns it until another takes over.
  const bend = { value: 0 }
  const modulation = { value: 0 }

  function move(time) {
    wheels(track, bend.value, modulation.value)
    onWheels({ bend: bend.value, modulation: modulation.value, time })
  }

  function control({ type, value, time, deviceId }) {
    if (!track || (type !== 'pitchBend' && type !== 'modulation')) return
    const wheel = type === 'pitchBend' ? bend : modulation
    wheel.device = deviceId
    wheel.value = value
    move(time)
  }

  function release(deviceId) {
    if (bend.device !== deviceId && modulation.device !== deviceId) return
    for (const wheel of [bend, modulation]) {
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
    play(track, pitch, velocity, type === 'on')
    onNote({ type, pitch, velocity, time, track, source })
  }

  const input = createNoteInput({
    context,
    onNote: receive,
    onControl: control,
    onRelease: release,
    onKeyboard: ({ octave, velocity }) => onKeys({ octave, velocity }),
    onDevices: (devices) => onDevices(devices.map(({ name }) => name)),
    onProblem: report,
  })

  return {
    /** Chooses the track that sounds, 0 for none. The notes on the one before it end. */
    setTrack(id) {
      if (id === track) return
      input.releaseAll()
      track = id
    },

    /** Turns the computer keys into notes, or back into shortcuts. */
    useKeys: (on) => input.setKeyboardEnabled(on),

    /** Asks the browser for MIDI keyboards. Resolves to whether it allowed them. */
    useMidi: () => input.connectMidi(),

    releaseAll: input.releaseAll,
    close: input.close,
  }
}
