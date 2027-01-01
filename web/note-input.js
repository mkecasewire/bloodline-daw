// Turns MIDI devices and the computer keyboard into note and control events on the audio clock.
// Makes no sound itself. See createNoteInput() for the interface.
import { wording } from './desktop.js'
import { createMpe } from './mpe.js'
import { outputTimestamp } from './output-time.js'

const MIN_OCTAVE = -1
const MAX_OCTAVE = 9
const DEFAULT_OCTAVE = 4
const DEFAULT_VELOCITY = 0.8
const MIN_VELOCITY = 1 / 127
const VELOCITY_STEP = 0.1
const MIN_STEP_VELOCITY = 0.1

/**
 * Two rows of physical key positions mapped as a piano from C of the active octave:
 * home row for white keys (A..'), upper letter row for black keys (W..P).
 * Uses `KeyboardEvent.code` so the piano shape stays the same on QWERTY, AZERTY, QWERTZ and Dvorak.
 */
export const KEYBOARD_KEYS = Object.freeze(
  [
    { code: 'KeyA', semitone: 0, black: false, label: 'A' },
    { code: 'KeyW', semitone: 1, black: true, label: 'W' },
    { code: 'KeyS', semitone: 2, black: false, label: 'S' },
    { code: 'KeyE', semitone: 3, black: true, label: 'E' },
    { code: 'KeyD', semitone: 4, black: false, label: 'D' },
    { code: 'KeyF', semitone: 5, black: false, label: 'F' },
    { code: 'KeyT', semitone: 6, black: true, label: 'T' },
    { code: 'KeyG', semitone: 7, black: false, label: 'G' },
    { code: 'KeyY', semitone: 8, black: true, label: 'Y' },
    { code: 'KeyH', semitone: 9, black: false, label: 'H' },
    { code: 'KeyU', semitone: 10, black: true, label: 'U' },
    { code: 'KeyJ', semitone: 11, black: false, label: 'J' },
    { code: 'KeyK', semitone: 12, black: false, label: 'K' },
    { code: 'KeyO', semitone: 13, black: true, label: 'O' },
    { code: 'KeyL', semitone: 14, black: false, label: 'L' },
    { code: 'KeyP', semitone: 15, black: true, label: 'P' },
    { code: 'Semicolon', semitone: 16, black: false, label: ';' },
    { code: 'Quote', semitone: 17, black: false, label: "'" },
  ].map((entry) => Object.freeze(entry)),
)

const SEMITONE_BY_CODE = new Map(KEYBOARD_KEYS.map(({ code, semitone }) => [code, semitone]))

/** Bottom-row control keys for shifting the computer keyboard's octave and velocity. */
export const KEYBOARD_CONTROLS = Object.freeze({
  octaveDown: 'KeyZ',
  octaveUp: 'KeyX',
  velocityDown: 'KeyC',
  velocityUp: 'KeyV',
})

// Input types that do not take typed text, so ticking a checkbox does not block piano keys.
const NON_TEXT_INPUTS = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
])

const isDataByte = (value) => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 127

/**
 * Parses one MIDI channel voice message. Returns `null` for system, unsupported or malformed bytes.
 * Browsers expand running status before firing `midimessage`, and a note-on with velocity 0 becomes note-off.
 */
export function parseMidiMessage(data) {
  if (!data || typeof data.length !== 'number' || data.length < 2) return null
  const status = data[0]
  if (typeof status !== 'number' || !Number.isInteger(status) || status < 0x80 || status > 0xef) return null
  const command = status & 0xf0
  const channel = status & 0x0f
  const d1 = data[1]
  if (!isDataByte(d1)) return null

  if (command === 0xd0) {
    return { kind: 'pressure', channel, value: d1 / 127 }
  }

  if (data.length < 3) return null
  const d2 = data[2]
  if (!isDataByte(d2)) return null

  switch (command) {
    case 0x80:
      return { kind: 'noteOff', channel, pitch: d1, velocity: d2 / 127 }
    case 0x90:
      if (d2 === 0) return { kind: 'noteOff', channel, pitch: d1, velocity: 0 }
      return { kind: 'noteOn', channel, pitch: d1, velocity: d2 / 127 }
    case 0xa0:
      return { kind: 'keyPressure', channel, pitch: d1, value: d2 / 127 }
    case 0xb0:
      if (d1 === 64) return { kind: 'sustain', channel, value: d2 / 127, down: d2 >= 64 }
      if (d1 === 1) return { kind: 'modulation', channel, value: d2 / 127 }
      // A breath controller counts as pressure.
      if (d1 === 2) return { kind: 'pressure', channel, value: d2 / 127 }
      if (d1 === 120) return { kind: 'allSoundOff', channel }
      if (d1 === 123) return { kind: 'allNotesOff', channel }
      return null
    case 0xe0: {
      const raw = (d2 << 7) | d1
      const value = raw >= 8192 ? (raw - 8192) / 8191 : (raw - 8192) / 8192
      return { kind: 'pitchBend', channel, value }
    }
    default:
      return null
  }
}

/**
 * Converts a high-resolution clock time (`performance.now()` milliseconds) to seconds on `context`'s audio clock.
 * Falls back to `context.currentTime` before audio starts, while suspended, or when `getOutputTimestamp` is missing.
 */
export function toAudioTime(context, eventMs, nowMs = performance.now()) {
  const ctx = typeof context === 'function' ? context() : context
  if (!ctx) return 0
  const fallback = Number.isFinite(ctx.currentTime) ? Math.max(0, ctx.currentTime) : 0
  if (ctx.state && ctx.state !== 'running') return fallback

  let stamp = null
  if (typeof ctx.getOutputTimestamp === 'function') {
    try {
      stamp = outputTimestamp(ctx)
    } catch {
      stamp = null
    }
  }
  const ms = typeof eventMs === 'number' && Number.isFinite(eventMs) && eventMs > 0 ? eventMs : nowMs
  if (
    stamp &&
    Number.isFinite(stamp.contextTime) &&
    Number.isFinite(stamp.performanceTime) &&
    stamp.performanceTime > 0 &&
    Number.isFinite(ms)
  ) {
    return Math.max(0, stamp.contextTime + (ms - stamp.performanceTime) / 1000)
  }
  return fallback
}

const NO_MIDI = 'MIDI devices are unavailable here. Draw notes in a note clip or play with the computer keyboard.'

/** Explains a Web MIDI failure in plain words for the user. */
export function explainMidiError(error) {
  switch (error?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return wording("Bloodline was not allowed to use MIDI devices. Allow MIDI in the browser's settings for this site, then try again.", 'Allow MIDI access for Bloodline, then try again.')
    case 'NotSupportedError':
      return NO_MIDI
    case 'AbortError':
    case 'InvalidStateError':
      return 'MIDI devices could not be started. Another program may be using them: close that program, then try again.'
    default:
      return `MIDI devices could not be started: ${error?.message ?? error}`
  }
}

function explainMidiUnavailable() {
  if (typeof globalThis.isSecureContext === 'boolean' && !globalThis.isSecureContext) {
    return 'MIDI needs a secure address: use https or localhost.'
  }
  return NO_MIDI
}

/** Whether what is typed there is text. */
export function isTextTarget(node) {
  if (!node) return false
  const tag = node.tagName?.toUpperCase?.()
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (tag === 'INPUT') {
    const type = (node.type ?? '').toLowerCase()
    return !NON_TEXT_INPUTS.has(type)
  }
  if (typeof node.isContentEditable === 'boolean') return node.isContentEditable
  const editable = node.getAttribute?.('contenteditable') ?? node.contentEditable
  if (editable === '' || editable === 'true' || editable === 'plaintext-only') return true
  return false
}

function midiEventMs(event) {
  if (typeof event?.receivedTime === 'number' && Number.isFinite(event.receivedTime) && event.receivedTime > 0) {
    return event.receivedTime
  }
  if (typeof event?.timeStamp === 'number' && Number.isFinite(event.timeStamp) && event.timeStamp > 0) {
    return event.timeStamp
  }
  return undefined
}

function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value))
}

function describeInput(port) {
  return {
    id: String(port.id),
    name: port.name?.trim() || port.manufacturer?.trim() || 'MIDI input',
    manufacturer: port.manufacturer?.trim() || '',
    state: port.state || 'connected',
  }
}

function sameDevices(a, b) {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i].id !== b[i].id || a[i].name !== b[i].name || a[i].manufacturer !== b[i].manufacturer || a[i].state !== b[i].state) {
      return false
    }
  }
  return true
}

/**
 * Creates a note and control input handler for Web MIDI devices and the computer keyboard.
 *
 * Call this before `web/blood-ui/host.js` `start()` so its capture listener on `window` runs first and prevents
 * handled piano keys (such as W) from triggering app shortcuts.
 *
 * Options:
 * - `context`: an `AudioContext` (or `() => AudioContext`) used to timestamp events on the audio clock.
 * - `onNote({ type, pitch, velocity, time, channel, source, deviceId, finger? })`: called on note-on (`'on'`) and note-off (`'off'`).
 *   A keyboard with a channel for each finger says where the `finger` is, `{ bend, brightness, pressure }` as in mpe.js.
 * - `onFinger({ pitch, finger, time, channel, deviceId })`: called when the finger on a key that is down moves.
 * - `onLift({ pitch, time, channel, deviceId })`: called when a key goes up while the pedal holds its note, whose note-off comes later.
 * - `onControl({ type, value, time, channel, source, deviceId, down? })`: called for `'sustain'`, `'pitchBend'`,
 *   `'modulation'` and `'pressure'`. Pressure of single keys counts as that of the hardest pressed one.
 * - `onPressure({ pitch, value, channel, deviceId })`: how hard one key is pressed, or all of the channel without a `pitch`.
 * - `onRelease(deviceId)`: called when an input is disconnected or all its keys and controls are released together.
 * - `onDevices(devices)`: called when MIDI connects and whenever connected MIDI inputs change.
 * - `onProblem(text)`: called with a plain-English explanation when Web MIDI is unavailable or refused.
 * - `onErase(on)`: Delete or Backspace went down or up, which erases the notes of the keys that are down while notes are added
 *   to a clip. Returns whether it was used; otherwise the key does what it always does.
 * - `taken(deviceId, data)`: whether a note-on is for something else, such as a pad that launches a clip.
 * - `tame(deviceId, event)`: the bytes that count in place of those of the event, or null for none; see midi-in.js.
 * - `elsewhere`: `hear(deviceId, event)` says that a message of a MIDI input is played by somebody else, and `gone(deviceId)` hears that an
 *   input was unplugged.
 * - `onKeyboard({ enabled, octave, velocity })`: called when computer keyboard settings change.
 */
export function createNoteInput({ context, onNote, onFinger, onLift, onControl, onPressure, onRelease, onDevices, onProblem, onKeyboard, onErase = () => false, taken = () => false, tame = (id, event) => event?.data, elsewhere } = {}) {
  const win = typeof globalThis.window !== 'undefined' ? globalThis.window : null
  const doc = typeof globalThis.document !== 'undefined' ? globalThis.document : null

  let closed = false
  let midiAccess = null
  let midiRequest = null
  let selectedId = null
  let lastDevices = []
  let announcedDevices = false

  // Connected MIDIInput ports currently carrying our `onmidimessage` handler: deviceId -> port.
  const attachedPorts = new Map()
  // Active note and sustain state per MIDI device and channel: deviceId -> Map<channel, { sustainDown, pressed, sustained }>.
  const midiState = new Map()

  // Inputs that are not MIDI devices, such as a game controller. The browser does not list them.
  const others = new Set()

  const mpe = createMpe()

  // Computer keyboard state: disabled until switched on.
  let keyboardOn = false
  let octave = DEFAULT_OCTAVE
  let velocity = DEFAULT_VELOCITY
  // Physical `event.code` -> MIDI pitch currently sounding from the computer keyboard.
  const heldKeys = new Map()
  // The key that erases while it is down, or null.
  let erasing = null

  const audioTime = (eventMs) => toAudioTime(context, eventMs)

  function emitNote(event) {
    onNote?.(event)
  }

  function emitControl(event) {
    onControl?.(event)
  }

  function emitKeyboardState() {
    onKeyboard?.({ enabled: keyboardOn, octave, velocity })
  }

  function channelState(deviceId, channel) {
    let channels = midiState.get(deviceId)
    if (!channels) {
      channels = new Map()
      midiState.set(deviceId, channels)
    }
    let state = channels.get(channel)
    if (!state) {
      state = { sustainDown: false, pressed: new Set(), sustained: new Set(), keyPressures: new Map(), pressure: 0 }
      channels.set(channel, state)
    }
    return state
  }

  function releaseMidiDevice(deviceId, time) {
    const channels = midiState.get(deviceId)
    if (!channels) return
    const noteOffs = []
    const sustainUps = []
    for (const [channel, state] of channels) {
      for (const pitch of state.pressed) noteOffs.push({ pitch, channel })
      for (const pitch of state.sustained) noteOffs.push({ pitch, channel })
      if (state.sustainDown) sustainUps.push(channel)
      state.pressed.clear()
      state.sustained.clear()
      state.sustainDown = false
    }
    midiState.delete(deviceId)
    mpe.forget(deviceId)
    for (const { pitch, channel } of noteOffs) {
      emitNote({ type: 'off', pitch, velocity: 0, time, channel, source: 'midi', deviceId })
    }
    for (const channel of sustainUps) {
      emitControl({ type: 'sustain', value: 0, down: false, time, channel, source: 'midi', deviceId })
    }
    onRelease?.(deviceId)
  }

  function releaseAllMidi(time) {
    for (const deviceId of [...midiState.keys()]) releaseMidiDevice(deviceId, time)
  }

  function releaseKeyboard(time) {
    if (!heldKeys.size) return
    const pitches = [...heldKeys.values()]
    heldKeys.clear()
    for (const pitch of pitches) {
      emitNote({ type: 'off', pitch, velocity: 0, time, channel: 0, source: 'keyboard', deviceId: null })
    }
  }

  function releaseAll(time = audioTime()) {
    releaseKeyboard(time)
    releaseAllMidi(time)
  }

  function pressHardest(state, time, channel, deviceId) {
    const value = Math.max(0, ...state.keyPressures.values())
    if (value === state.pressure) return
    state.pressure = value
    emitControl({ type: 'pressure', value, time, channel, source: 'midi', deviceId })
  }

  // Whether a message only moves the finger of its channel.
  function moveFinger(deviceId, channel, data, time) {
    const kind = data[0] & 0xf0
    if (kind !== 0xe0 && kind !== 0xd0 && !(kind === 0xb0 && data[1] === 74)) return false
    // Remember the device, even if the finger moved before its first note. Once the key is up, the pedal holds the note as it is.
    for (const pitch of channelState(deviceId, channel).pressed) onFinger?.({ pitch, finger: mpe.finger(deviceId, channel), time, channel, deviceId })
    return true
  }

  function handleMidiMessage(deviceId, event) {
    if (closed) return
    if (selectedId !== null && selectedId !== deviceId) return
    const data = tame(deviceId, event)
    // A pad or a learned key counts as the device sent it.
    const pad = parseMidiMessage(event?.data)?.kind === 'noteOn' && taken(deviceId, event.data)
    if (pad || !data) return
    const parsed = parseMidiMessage(data)
    const time = audioTime(midiEventMs(event))
    if (mpe.hear(deviceId, data)) {
      // What these channels did to all notes until now was meant for one.
      for (const type of ['pitchBend', 'pressure']) emitControl({ type, value: 0, time, channel: 0, source: 'midi', deviceId })
    }
    const channel = data[0] & 0x0f
    const master = mpe.master(deviceId, channel)
    if (master !== undefined && moveFinger(deviceId, channel, data, time)) return
    if (!parsed) return

    switch (parsed.kind) {
      case 'noteOn': {
        const state = channelState(deviceId, channel)
        const wasSounding = state.sustained.delete(parsed.pitch) || state.pressed.delete(parsed.pitch)
        // Close a sustained or already-held note on the same pitch before starting the new one.
        if (wasSounding) {
          emitNote({ type: 'off', pitch: parsed.pitch, velocity: 0, time, channel, source: 'midi', deviceId })
          if (closed) return
        }
        channelState(deviceId, channel).pressed.add(parsed.pitch)
        emitNote({
          type: 'on', pitch: parsed.pitch, velocity: parsed.velocity, time, channel, source: 'midi', deviceId,
          ...(master !== undefined && { finger: mpe.finger(deviceId, channel) }),
        })
        break
      }
      case 'noteOff': {
        const state = midiState.get(deviceId)?.get(channel)
        if (!state || !state.pressed.delete(parsed.pitch)) return
        if (state.keyPressures.delete(parsed.pitch)) pressHardest(state, time, channel, deviceId)
        if (state.sustainDown || midiState.get(deviceId)?.get(master)?.sustainDown) {
          state.sustained.add(parsed.pitch)
          onLift?.({ pitch: parsed.pitch, time, channel, deviceId })
        } else {
          emitNote({ type: 'off', pitch: parsed.pitch, velocity: parsed.velocity, time, channel, source: 'midi', deviceId })
        }
        break
      }
      case 'sustain': {
        const state = channelState(deviceId, channel)
        const toRelease = []
        state.sustainDown = parsed.down
        if (!parsed.down && state.sustained.size) {
          for (const pitch of state.sustained) toRelease.push(pitch)
          state.sustained.clear()
        }
        emitControl({ type: 'sustain', value: parsed.value, down: parsed.down, time, channel, source: 'midi', deviceId })
        for (const pitch of toRelease) {
          emitNote({ type: 'off', pitch, velocity: 0, time, channel, source: 'midi', deviceId })
        }
        // The pedal for all fingers holds the notes of each.
        for (const member of parsed.down ? [] : mpe.members(deviceId, channel)) {
          const its = midiState.get(deviceId)?.get(member)
          if (!its || its.sustainDown) continue
          for (const pitch of [...its.sustained]) {
            its.sustained.delete(pitch)
            emitNote({ type: 'off', pitch, velocity: 0, time, channel: member, source: 'midi', deviceId })
          }
        }
        break
      }
      case 'pitchBend':
      case 'modulation':
      case 'pressure':
        // Remember the device even if the wheel moved before the first note.
        channelState(deviceId, channel)
        if (parsed.kind === 'pressure') onPressure?.({ value: parsed.value, channel, deviceId })
        emitControl({
          type: parsed.kind, value: parsed.kind === 'pitchBend' ? mpe.wheel(deviceId, channel, parsed.value) : parsed.value,
          time, channel, source: 'midi', deviceId,
        })
        break
      case 'keyPressure': {
        const state = channelState(deviceId, channel)
        if (!state.pressed.has(parsed.pitch)) return
        state.keyPressures.set(parsed.pitch, parsed.value)
        onPressure?.({ pitch: parsed.pitch, value: parsed.value, channel, deviceId })
        pressHardest(state, time, channel, deviceId)
        break
      }
      case 'allNotesOff': {
        const state = midiState.get(deviceId)?.get(channel)
        if (!state || !state.pressed.size) return
        const pressed = [...state.pressed]
        state.pressed.clear()
        state.keyPressures.clear()
        pressHardest(state, time, channel, deviceId)
        if (state.sustainDown) {
          for (const pitch of pressed) {
            state.sustained.add(pitch)
            onLift?.({ pitch, time, channel, deviceId })
          }
        } else {
          for (const pitch of pressed) {
            emitNote({ type: 'off', pitch, velocity: 0, time, channel, source: 'midi', deviceId })
          }
        }
        break
      }
      case 'allSoundOff': {
        const state = midiState.get(deviceId)?.get(channel)
        if (!state) return
        const all = [...state.pressed, ...state.sustained]
        state.pressed.clear()
        state.sustained.clear()
        state.keyPressures.clear()
        pressHardest(state, time, channel, deviceId)
        for (const pitch of all) {
          emitNote({ type: 'off', pitch, velocity: 0, time, channel, source: 'midi', deviceId })
        }
        break
      }
    }
  }

  function connectedInputs() {
    if (!midiAccess?.inputs) return []
    const list = []
    for (const port of midiAccess.inputs.values()) {
      if (port && (port.type === undefined || port.type === 'input') && port.state === 'connected') {
        list.push(port)
      }
    }
    return list
  }

  function syncMidiInputs(forceNotify = false, eventMs = undefined) {
    if (closed || !midiAccess) return
    const inputs = connectedInputs()
    const byId = new Map(inputs.map((port) => [String(port.id), port]))
    const now = audioTime(eventMs)

    // Release notes and detach handlers for any device that disappeared, disconnected, changed port object or is no longer selected.
    for (const [deviceId, port] of [...attachedPorts]) {
      const current = byId.get(deviceId)
      const want = current && (selectedId === null || selectedId === deviceId)
      if (!want || current !== port) {
        port.onmidimessage = null
        attachedPorts.delete(deviceId)
        releaseMidiDevice(deviceId, now)
        elsewhere?.gone(deviceId)
      }
    }
    for (const deviceId of [...midiState.keys()]) {
      if (others.has(deviceId)) continue
      if (!byId.has(deviceId) || (selectedId !== null && selectedId !== deviceId)) {
        releaseMidiDevice(deviceId, now)
      }
    }

    // Attach handlers to newly connected or newly selected inputs.
    for (const [deviceId, port] of byId) {
      if (selectedId !== null && selectedId !== deviceId) continue
      if (attachedPorts.get(deviceId) === port) continue
      port.onmidimessage = (event) => {
        if (closed || !elsewhere?.hear(deviceId, event)) handleMidiMessage(deviceId, event)
      }
      attachedPorts.set(deviceId, port)
    }

    const described = inputs.map(describeInput)
    if (forceNotify || !announcedDevices || !sameDevices(lastDevices, described)) {
      lastDevices = described
      announcedDevices = true
      onDevices?.(described.map((device) => ({ ...device })))
    }
  }

  async function connectMidi() {
    if (closed) return false
    if (midiAccess) {
      syncMidiInputs(false)
      return true
    }
    if (midiRequest) return midiRequest

    const nav = typeof globalThis.navigator !== 'undefined' ? globalThis.navigator : null
    if (!nav || typeof nav.requestMIDIAccess !== 'function') {
      onProblem?.(explainMidiUnavailable())
      return false
    }

    midiRequest = (async () => {
      try {
        const access = await nav.requestMIDIAccess({ sysex: false })
        if (closed) return false
        midiAccess = access
        midiAccess.onstatechange = (event) => syncMidiInputs(false, event?.timeStamp)
        syncMidiInputs(true)
        return true
      } catch (error) {
        if (!closed) onProblem?.(explainMidiError(error))
        return false
      } finally {
        midiRequest = null
      }
    })()
    return midiRequest
  }

  function isTyping(event) {
    if (isTextTarget(event?.target)) return true
    if ((event?.target === win || event?.target === doc) && isTextTarget(doc?.activeElement)) return true
    return false
  }

  function setOctaveInternal(next, time) {
    if (typeof next !== 'number' || !Number.isFinite(next)) return
    const clamped = clamp(Math.round(next), MIN_OCTAVE, MAX_OCTAVE)
    if (clamped === octave) return
    releaseKeyboard(time)
    octave = clamped
    emitKeyboardState()
  }

  function setVelocityInternal(next) {
    if (typeof next !== 'number' || !Number.isFinite(next)) return
    const clamped = clamp(next, MIN_VELOCITY, 1)
    if (clamped === velocity) return
    velocity = clamped
    emitKeyboardState()
  }

  function stepVelocity(delta) {
    const stepped = Math.round(clamp(velocity + delta, MIN_STEP_VELOCITY, 1) * 100) / 100
    setVelocityInternal(stepped)
  }

  function endErase() {
    if (erasing === null) return
    erasing = null
    onErase(false)
  }

  function eraseKey(event) {
    if (closed || !event || (event.code !== 'Delete' && event.code !== 'Backspace')) return false
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || isTyping(event)) return false
    if (event.repeat ? erasing !== event.code : !onErase(true)) return false
    erasing = event.code
    event.preventDefault?.()
    return true
  }

  function onKeyDown(event, late = 0) {
    if (eraseKey(event)) return
    if (closed || !keyboardOn || !event) return
    if (event.defaultPrevented || event.isComposing) return
    if (event.ctrlKey || event.altKey || event.metaKey) return
    if (isTyping(event)) return

    const { code } = event
    const semitone = SEMITONE_BY_CODE.get(code)
    const isControl =
      code === KEYBOARD_CONTROLS.octaveDown ||
      code === KEYBOARD_CONTROLS.octaveUp ||
      code === KEYBOARD_CONTROLS.velocityDown ||
      code === KEYBOARD_CONTROLS.velocityUp

    if (semitone === undefined && !isControl) return

    // Prevent default before checking `repeat` so holding keys like W or ' never falls through to app or browser shortcuts.
    event.preventDefault?.()
    if (event.repeat) return

    const time = audioTime(event.timeStamp + late)
    if (isControl) {
      if (code === KEYBOARD_CONTROLS.octaveDown) setOctaveInternal(octave - 1, time)
      else if (code === KEYBOARD_CONTROLS.octaveUp) setOctaveInternal(octave + 1, time)
      else if (code === KEYBOARD_CONTROLS.velocityDown) stepVelocity(-VELOCITY_STEP)
      else if (code === KEYBOARD_CONTROLS.velocityUp) stepVelocity(VELOCITY_STEP)
      return
    }

    if (heldKeys.has(code)) return
    const pitch = (octave + 1) * 12 + semitone
    if (pitch < 0 || pitch > 127) return
    heldKeys.set(code, pitch)
    emitNote({ type: 'on', pitch, velocity, time, channel: 0, source: 'keyboard', deviceId: null })
  }

  function onKeyUp(event, late = 0) {
    if (closed || !event) return
    if (event.code === erasing) endErase()
    const pitch = heldKeys.get(event.code)
    if (pitch === undefined) return
    heldKeys.delete(event.code)
    if (keyboardOn && !isTyping(event)) event.preventDefault?.()
    emitNote({ type: 'off', pitch, velocity: 0, time: audioTime(event.timeStamp + late), channel: 0, source: 'keyboard', deviceId: null })
  }

  function onBlur(event, late = 0) {
    if (closed) return
    endErase()
    releaseAll(audioTime(event && event.timeStamp + late))
  }

  function onVisibilityChange(event) {
    if (doc?.hidden) onBlur(event)
  }

  /** Takes the keys of a page until the function that it returns is called. */
  function listen(page) {
    // Each page counts its time from its own start.
    const late = page === win ? 0 : page.performance.timeOrigin - performance.timeOrigin
    const down = (event) => onKeyDown(event, late)
    const up = (event) => onKeyUp(event, late)
    const blur = (event) => onBlur(event, late)
    page.addEventListener('keydown', down, { capture: true })
    page.addEventListener('keyup', up, { capture: true })
    page.addEventListener('blur', blur)
    page.addEventListener('pagehide', blur)
    return () => {
      page.removeEventListener('keydown', down, { capture: true })
      page.removeEventListener('keyup', up, { capture: true })
      page.removeEventListener('blur', blur)
      page.removeEventListener('pagehide', blur)
    }
  }

  const unlisten = win?.addEventListener && listen(win)
  if (doc?.addEventListener) {
    doc.addEventListener('visibilitychange', onVisibilityChange)
  }

  function close() {
    if (closed) return
    endErase()
    releaseAll(audioTime())
    closed = true
    unlisten?.()
    if (doc?.removeEventListener) {
      doc.removeEventListener('visibilitychange', onVisibilityChange)
    }
    for (const port of attachedPorts.values()) port.onmidimessage = null
    attachedPorts.clear()
    if (midiAccess) {
      midiAccess.onstatechange = null
      midiAccess = null
    }
    midiState.clear()
    lastDevices = []
  }

  return {
    connectMidi,

    /** Takes a message from something that is not a MIDI device but plays like one, with its time in milliseconds. */
    hear(deviceId, data, timeStamp) {
      others.add(deviceId)
      handleMidiMessage(deviceId, { data, timeStamp })
    },

    /** Lets go of all that `hear` got from it. */
    unplug(deviceId) {
      if (!closed) releaseMidiDevice(deviceId, audioTime())
    },

    /** Connected MIDI inputs as `{ id, name, manufacturer, state }`. */
    devices: () => lastDevices.map((device) => ({ ...device })),

    /** Listens to one MIDI input by id, or all inputs when passed `null`, `''` or `'all'`. */
    selectInput(id) {
      if (closed) return
      const next = id === null || id === undefined || id === '' || id === 'all' ? null : String(id)
      if (next === selectedId) return
      releaseAllMidi(audioTime())
      selectedId = next
      syncMidiInputs(false)
    },

    /** The chosen MIDI input id, or `null` when listening to all inputs. */
    selectedInput: () => selectedId,

    /** Whether keyboards send each finger on a channel of its own: `auto`, `on` or `off`; see mpe.js. */
    setFingers(mode) {
      if (closed) return
      releaseAllMidi(audioTime())
      mpe.setMode(mode)
    },

    /** Switches the computer keyboard on or off. Switching off releases any held keyboard notes. */
    setKeyboardEnabled(on) {
      if (closed) return
      const next = Boolean(on)
      if (next === keyboardOn) return
      if (!next) releaseKeyboard(audioTime())
      keyboardOn = next
      emitKeyboardState()
    },

    keyboardEnabled: () => keyboardOn,

    /**
     * Also takes the computer keys of another page of the app, such as the window of an instrument, which has the focus after a click in it.
     * Returns a function that stops this and ends the notes of the keys that are down.
     */
    listen(page) {
      const stop = listen(page)
      return () => {
        stop()
        if (closed) return
        endErase()
        releaseKeyboard(audioTime())
      }
    },

    /** Sets the computer keyboard's base octave (-1 to 9; 4 puts C4 / MIDI 60 on A). */
    setOctave(next) {
      if (!closed) setOctaveInternal(next, audioTime())
    },

    octave: () => octave,

    /** Sets the computer keyboard's note velocity (clamped to 1/127..1). */
    setVelocity(next) {
      if (!closed) setVelocityInternal(next)
    },

    velocity: () => velocity,

    /** Releases every held and sustained note across MIDI and the computer keyboard. */
    releaseAll: () => {
      if (!closed) releaseAll(audioTime())
    },

    /** Releases what one MIDI input holds: its notes, pedal and wheels. */
    releaseDevice: (id) => releaseMidiDevice(id, audioTime()),

    /** Releases everything held and detaches all listeners and MIDI ports. */
    close,
  }
}
