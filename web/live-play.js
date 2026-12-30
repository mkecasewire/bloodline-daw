// Playing the instrument of a track by hand. See "Playing by hand" in docs/architecture.md.
import { createNoteInput, toAudioTime } from './note-input.js'

const SHORTEST_MS = 150

/**
 * Sends the notes of MIDI keyboards and computer keys to one track.
 *
 * `play(track, pitch, velocity, on)` makes the sound. `wheels(track, bend, modulation, pressure)` sets bend (−1 to 1),
 * modulation and the pressure of the held keys (0 to 1) for the whole track. `onNote({ type, pitch, velocity, time, track, source })` hears
 * every note that was sent, with its time in seconds on the audio clock of `context`; `type` is `on` or `off`. A pitch held
 * on several keyboards is one note, which ends with the last of them. `onWheels({ bend, modulation, pressure, time })` hears every
 * move of the wheels in the same way. `onKeys({ octave, velocity })` hears
 * about the computer keys, `onDevices(names)` about MIDI keyboards, `onGone(names)` about those that were just unplugged, none once all are back,
 * and `report(text)` about problems. `taken(deviceId, data)` says that a press is not a note but for a control.
 * Create it before the UI host, so that a key that is a note never becomes a shortcut.
 */
export function createLivePlay({ context, play, wheels, onNote, onWheels, onKeys, onDevices, onGone = () => {}, report, taken }) {
  let track = 0
  // Pitch to the keyboards that hold it, for the notes that sound.
  const held = new Map()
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
    if (!track || !wheel) return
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
    play(track, pitch, velocity, type === 'on')
    onNote({ type, pitch, velocity, time, track, source })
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

  // The key that the pointer holds below an instrument. Once the window has lost the focus with it, only a new press counts.
  let pressed = null
  let lost = false
  const pressing = (type, pitch, velocity) => receive({ type, pitch, velocity, time: toAudioTime(context), channel: 0, source: 'panel', deviceId: null })

  function endPressed() {
    const pitch = pressed
    pressed = null
    if (pitch !== null) pressing('off', pitch, 0)
  }

  function losePressed() {
    if (pressed === null || (this === document && !document.hidden)) return
    endPressed()
    lost = true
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
    onNote: receive,
    onControl: control,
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
      endPressed()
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

    /** Plays the key that the pointer holds in place of the one before, or ends it for the pitch `null`. It is a played note like any other. */
    press(pitch, velocity) {
      endPressed()
      if (pitch === null) lost = false
      if (pitch === null || lost || !track) return
      pressed = pitch
      pressing('on', pitch, velocity)
    },

    /** Turns the computer keys into notes, or back into shortcuts. */
    useKeys: (on) => input.setKeyboardEnabled(on),

    /** Asks the browser for MIDI keyboards. Resolves to whether it allowed them. */
    useMidi: () => input.connectMidi(),

    releaseAll() {
      endPressed()
      input.releaseAll()
    },
    close() {
      endPressed()
      window?.removeEventListener('blur', losePressed)
      window?.removeEventListener('pagehide', losePressed)
      document?.removeEventListener('visibilitychange', losePressed)
      input.close()
    },
  }
}
