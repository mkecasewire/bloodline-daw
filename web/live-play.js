// Playing the instrument of a track by hand. See "Playing by hand" in docs/architecture.md.
import { createNoteInput } from './note-input.js'

/**
 * Sends the notes of MIDI keyboards and computer keys to one track.
 *
 * `play(track, pitch, velocity, on)` makes the sound. `onNote({ type, pitch, velocity, time, track, source })` hears
 * every note that was sent, with its time in seconds on the audio clock of `context`; `type` is `on` or `off`. A pitch held
 * on several keyboards is one note, which ends with the last of them. `onKeys({ octave, velocity })` hears
 * about the computer keys, `onDevices(names)` about MIDI keyboards and `report(text)` about problems.
 * Create it before the UI host, so that a key that is a note never becomes a shortcut.
 */
export function createLivePlay({ context, play, onNote, onKeys, onDevices, report }) {
  let track = 0
  // Pitch to the keyboards that hold it, for the notes that sound.
  const held = new Map()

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
