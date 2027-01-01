// Web MIDI for learnable controls and Mackie Control surfaces. No project state lives here.
import { lampsOf, lampValue, outputOf, padGrid, taughtGrid } from './pads.js'
import { bankStep, findSurfacePairs, nextVpotMode, visibleTracks, vpotKey } from './surface.js'

export { findSurfacePairs }

const clamp = (value) => Math.max(0, Math.min(1, value))
const realtime = {
  now: () => performance.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id),
}

/**
 * Call from a user gesture. Pair Mackie ports explicitly by Web MIDI id in
 * surfaces: [{ input, output }]. Other inputs are available to learn(parameter, mode).
 * Modes are absolute (default), absolute14 (CC 0..31 followed by CC 32..63),
 * button (toggle, automatic for notes), twos-complement, binary-offset, signed-bit
 * and signed-bit-inverted. The first move binds without editing. learn(null) cancels.
 * Save assignments() as JSON and pass it back as assignments. Call close() on teardown.
 * Request SysEx only for surfaces (display and meter setup). Errors reject the promise
 * so the caller can report them and continue without controllers.
 *
 * program.get(key) reads a normalized number (pan centre 0.5), boolean, or undefined
 * for a missing parameter. begin(key), set(key, value), commit(key) group edits for
 * undo. begin(key, true) is a finger on a motor fader, which commit(key) tells to have left. subscribe(fn) calls fn after changes, including meters, and returns unsubscribe.
 * For Mackie, also supply 'tracks' (count), 'master.gain' and 'track.0.name', etc.
 * Track indices start at zero. Keep edits bound to the track chosen at begin().
 * Track fields gain, pan and meter are 0..1. press(key) handles mute, solo,
 * arm, select and transport commands. get(key) reads their lamps.
 * press('jog', signedSteps) moves the playhead.
 *
 * A parameter that begins with `pad.` is a button for the clip launcher: press(key) on the way down, get(key) for its
 * lamp, 0 to 4. commit(key, true) ends a single turn of a knob, which the next one may go on with. learn('pad.fill') waits for the two corners of a box and gives it all places between, `pad.cell.row.column`.
 *
 * `knobs` is what web/follow-knobs.js makes: it gets what no assignment takes, and everything while it learns.
 */
export async function connectControllers(program, {
  navigator = globalThis.navigator, surfaces = [], assignments, knobs, clock = realtime,
} = {}) {
  const pairs = new Map(surfaces.map(({ input, output }) => [input, output]))
  if (pairs.size !== surfaces.length || new Set(pairs.values()).size !== pairs.size) {
    throw Error('Each surface needs its own MIDI input and output')
  }
  if (!navigator?.requestMIDIAccess) throw Error('Web MIDI is unavailable in this window')
  let access
  try {
    access = await navigator.requestMIDIAccess({ sysex: pairs.size > 0 })
  } catch (cause) {
    throw Error('Could not access MIDI devices. Check MIDI permission for Bloodline.', { cause })
  }

  const controls = mappings(program, assignments, knobs)
  const ports = new Map()
  // Lamps are only sent to boxes that have pads assigned.
  function light(id) {
    const { input, surface, lamps } = ports.get(id)
    if (surface) return
    const pads = controls.pads(id)
    if (!pads.length && !lamps.used) return
    lamps.used = true
    // Keep the other box on its own output while one of two identical boxes is unplugged.
    const inUse = new Set([...ports.values()].map(port => port.lamps.output))
    const current = lamps.output
    const available = [...access.outputs.values()].filter(out => !inUse.has(out))
    const matched = [...access.inputs.values()].filter(port => port === input || !ports.get(port.id)?.lamps.output)
    const keep = current && current.state !== 'disconnected' && access.outputs.get(current.id) === current
    const output = !pads.length ? null : keep ? current : outputOf(input, matched, available)
    if (output !== lamps.output) {
      dark(lamps)
      lamps.out.connect(output)
      lamps.output = output
    }
    if (!output) return
    program.refreshPads?.()
    const look = lampsOf(input.name ?? '')
    for (const { type, channel, number, parameter } of pads) {
      const status = (type === 'note' ? 0x90 : 0xb0) | (type === 'note' ? look.channel ?? channel : channel)
      const key = `${status} ${number}`
      lamps.off.set(key, [status, number, look.values[0]])
      lamps.out.set(key, [status, number, lampValue(look, program.get(parameter), program.colour?.(parameter))])
    }
  }

  // Timers may never run after pagehide. Cancel queued feedback and turn off the pads now.
  function dark(lamps) {
    lamps.out.reset()
    if (lamps.output && lamps.output.state !== 'disconnected') {
      for (const bytes of lamps.off.values()) {
        try { lamps.output.send(bytes) } catch { break } // The device may already have gone.
      }
    }
    lamps.off.clear()
  }

  function detach(id) {
    const port = ports.get(id)
    ports.delete(id)
    port.input.onmidimessage = null
    release(port.input)
    port.feedback?.connect(null)
    dark(port.lamps)
    port.lamps.out.connect(null)
    port.surface?.disconnect()
    controls.disconnect(id)
  }

  // Desks configured with a shared step form one bank. Independent surfaces keep their own.
  const linked = newBank()
  const read = (key) => program.peek ? program.peek(key) : program.get(key)
  function refreshSurfaces(current = false) {
    if (!pairs.size) return
    if (!current) program.refreshSurface?.()
    const shown = visibleTracks({ get: read })
    for (const { surface } of ports.values()) surface?.refresh(shown)
  }
  const surfaceCfg = new Map(surfaces.map((s) => [s.input, s]))
  function updatePorts() {
    for (const [id, { input }] of ports) {
      if (access.inputs.get(id) !== input || input.state === 'disconnected') detach(id)
    }
    for (const [id, input] of access.inputs) {
      if (input.state === 'disconnected') continue
      if (!ports.has(id)) {
        const cfg = surfaceCfg.get(id)
        const feedback = pairs.has(id) ? midiOutput(clock, access.sysexEnabled !== false) : null
        const surface = feedback && mackie(program, feedback, cfg, cfg.step > 8 ? linked : newBank(), read, refreshSurfaces)
        ports.set(id, { input, feedback, surface, lamps: { out: midiOutput(clock, false), off: new Map(), used: false } })
        input.onmidimessage = ({ data }) => {
          if (data.length !== 3 || data[0] < 0x80 || data[0] >= 0xf0 || data[1] > 127 || !(data[2] < 128)) return
          if (surface) surface.receive(data)
          else {
            controls.receive(id, data)
            // Many boxes put a lamp out themselves when the pad is let go.
            if (controls.pads(id).length) {
              ports.get(id)?.lamps.out.forget()
              light(id)
            }
          }
        }
      }
      // Keep listening for finger releases even if only the output disappears.
      const { feedback, surface } = ports.get(id)
      if (surface) {
        const output = access.outputs.get(pairs.get(id))
        feedback.connect(output?.state === 'disconnected' ? null : output)
      }
      light(id)
    }
    refreshSurfaces()
  }

  const unsubscribe = program.subscribe(() => {
    refreshSurfaces(true)
    for (const id of ports.keys()) light(id)
  })
  access.onstatechange = updatePorts
  updatePorts()
  return {
    learn: controls.learn,
    learning: controls.learning,
    assignments: controls.assignments,
    dark() {
      for (const { lamps } of ports.values()) dark(lamps)
    },
    close() {
      access.onstatechange = null
      unsubscribe()
      for (const id of ports.keys()) detach(id)
    },
  }
}

function release(port) {
  // A port can be exclusive. Closing it rejects if it was just unplugged.
  if (port?.connection === 'open') port.close().catch(() => {})
}

// DIN MIDI carries 31,250 bits/s, ten bits per byte. Keep one pending message
// per control. Never schedule ahead on the device: touch must cancel a motor move.
function midiOutput(clock, sysex) {
  const known = new Map()
  const pending = new Map()
  let output, timer
  let ready = 0

  function schedule() {
    if (timer == null && pending.size) timer = clock.setTimeout(write, Math.max(0, Math.ceil(ready - clock.now())))
  }

  function write() {
    timer = null
    if (!pending.size) return
    if (clock.now() < ready) return schedule()
    const [key, bytes] = pending.entries().next().value
    pending.delete(key)
    try {
      output.send(bytes)
    } catch (error) {
      // The port can disappear before its statechange reaches us.
      if (error.name !== 'InvalidStateError') throw error
      pending.clear()
      return
    }
    ready = clock.now() + bytes.length * 0.32
    known.set(key, bytes)
    schedule()
  }

  return {
    reset() {
      if (timer != null) clock.clearTimeout(timer)
      timer = null
      pending.clear()
      known.clear()
    },
    connect(port) {
      if (port === output) return false
      this.reset()
      release(output)
      output = port
      return !!output
    },
    set(key, bytes) {
      if (!output || (!sysex && bytes[0] === 0xf0)) return
      const last = known.get(key)
      if (last && last.length === bytes.length && last.every((byte, i) => byte === bytes[i])) pending.delete(key)
      else pending.set(key, bytes)
      schedule()
    },
    /** Sends everything again the next time, because the device may have changed it. */
    forget: () => known.clear(),
    cancel(key, position) {
      pending.delete(key)
      if (position) known.set(key, position)
    },
  }
}

// Relative encoders disagree on direction and on the value for a single tick.
// Choose the mode explicitly: the same byte can be a position or a step.
export function relativeStep(mode, value) {
  switch (mode) {
    case 'twos-complement': return value < 64 ? value : value - 128
    case 'binary-offset': return value - 64
    case 'signed-bit': return value < 64 ? value : 64 - value
    case 'signed-bit-inverted': return value < 64 ? -value : value - 64
  }
}

const FILL = 'pad.fill'
const TEACH = 'pad.teach'

function mappings(program, saved = [], knobs) {
  let bindings = []
  let pending

  // Each assignment owns one physical control, including both halves of a pair.
  function bind({ input, channel, type, number, parameter, mode }) {
    const numbers = mode === 'absolute14' ? [number, number + 32] : [number]
    bindings = bindings.filter(b => !numbers.some(n => b.matches(input, channel, type, n)))
    const binding = {
      assignment: { input, channel, type, number, parameter, mode },
      matches: (id, ch, kind, n) => id === input && ch === channel && kind === type && numbers.includes(n),
      state: {},
    }
    bindings.push(binding)
    return binding
  }

  for (const assignment of saved) bind(assignment)

  // Collect two corners for a known layout or four for a regular eight by eight grid.
  function corner(pad) {
    const { parameter, corners = [] } = pending
    const [first] = corners
    if (first && (first.input !== pad.input || first.type !== pad.type)) corners.length = 0
    corners.push(pad)
    if (corners.length < (parameter === TEACH ? 4 : 2)) {
      pending = { parameter, corners }
      return
    }
    const pads = parameter === TEACH ? taughtGrid(corners) : padGrid(first, pad)
    pending = pads ? null : { parameter, failed: true }
    for (const { row, col, channel, number } of pads ?? []) {
      bind({ input: pad.input, channel, type: pad.type, number, parameter: `pad.cell.${row}.${col}`, mode: 'button' })
    }
  }

  // What to do with a button of the clip launcher, or null for another control.
  function pad(binding, input, channel, type, number, value) {
    const learns = pending?.parameter.startsWith('pad.')
    if (!learns && (pending || !binding?.assignment.parameter.startsWith('pad.'))) return false
    if (!value) {
      if (binding?.state.down && !learns) program.release?.(binding.assignment.parameter)
      if (binding) binding.state.down = false
    } else if (learns) {
      if (pending.parameter === FILL || pending.parameter === TEACH) corner({ input, channel, type, number })
      else {
        bind({ input, channel, type, number, parameter: pending.parameter, mode: 'button' }).state.down = true
        pending = null
      }
    } else if (!binding.state.down) {
      binding.state.down = true
      program.press(binding.assignment.parameter)
    }
    return true
  }

  function learn(parameter, mode = 'absolute') {
    pending = parameter == null ? null : { parameter, mode }
  }

  function receive(input, [status, number, value]) {
    const channel = status & 15
    const command = status >> 4
    if (command !== 11 && command !== 9 && command !== 8) return
    if (knobs && knobs.learning() !== null) return knobs.receive(input, [status, number, value])
    const type = command === 11 ? 'cc' : 'note'
    const down = type === 'cc' ? value >= 64 : command === 9 && value > 0
    let binding = bindings.find(b => b.matches(input, channel, type, number))
    if (pad(binding, input, channel, type, number, command === 8 ? 0 : value)) return
    if (!down && binding?.assignment.mode === 'button' && binding.state.down) {
      binding.state.down = false
      return
    }
    const learning = !!pending
    if (learning) {
      let { mode, parameter } = pending
      if (type === 'note' && mode === 'absolute') mode = 'button'
      if (type === 'note' && mode !== 'button') return
      if (mode === 'button' && !down) return
      if (mode === 'absolute14' && number >= 64) return
      const base = mode === 'absolute14' ? number % 32 : number
      binding = bind({ input, channel, type, number: base, mode, parameter })
      pending = null
    }
    if (!binding) return knobs?.receive(input, [status, number, value])

    const { assignment: { mode, parameter }, state } = binding
    const current = program.get(parameter)
    if (!Number.isFinite(current) && !(mode === 'button' && typeof current === 'boolean')) {
      binding.state = {}
      return
    }
    let next
    if (mode === 'button') {
      if (state.down || !down) return
      state.down = true
      next = typeof current === 'boolean' ? !current : current >= 0.5 ? 0 : 1
    } else if (mode === 'absolute' || mode === 'absolute14') {
      const max = mode === 'absolute' ? 127 : 16383
      if (mode === 'absolute14') {
        // Wait for the fine byte to avoid a false crossing on the coarse byte.
        if (number < 32) {
          state.learning = learning
          state.msb = value
          return
        }
        if (state.msb === undefined) return
        value += state.msb * 128
        if (state.learning) {
          state.learning = false
          state.last = value
          return
        }
      }
      // Pickup preserves the full range without changing the knob's sensitivity.
      // Compare with the live value every time, so moving a slider in the app
      // automatically requires the knob to cross it again.
      const target = Math.round(current * max)
      const last = state.last ?? value
      state.last = value
      if ((value - target) * (last - target) > 0) return
      next = value / max
    } else {
      const step = relativeStep(mode, value)
      if (!step) return
      next = clamp(current + step / 127)
    }

    if (learning || next === current) return
    edit(program, parameter, next)
  }

  function disconnect(input) {
    knobs?.disconnect(input)
    for (const b of bindings) if (b.assignment.input === input) b.state = {}
  }

  return {
    learn,
    /** The parameter, number of corners received and whether the last attempt failed. */
    learning: () => pending && { parameter: pending.parameter, corners: pending.corners?.length ?? 0, failed: !!pending.failed },
    pads: (input) => bindings.map((b) => b.assignment).filter((a) => a.input === input && a.parameter.startsWith('pad.')),
    receive, disconnect, assignments: () => bindings.map(b => ({ ...b.assignment })),
  }
}

function edit(program, key, value) {
  program.begin(key)
  program.set(key, value)
  program.commit(key, true)
}

// Mackie Control MIDI Map (buttons), and TouchMCU's Mackie Control Protocol (display and feedback).
// https://htlab.net/computer/protocol/mackie-control/Mackie_Control_MIDI_Map.pdf
// https://github.com/NicoG60/TouchMCU/blob/main/doc/mackie_control_protocol.md
const stripButtons = ['arm', 'solo', 'mute', 'select']
const transport = new Map([
  [0x56, 'loop'], [0x5b, 'rewind'], [0x5c, 'forward'], [0x5d, 'stop'], [0x5e, 'play'], [0x5f, 'record'],
])

function stripName(name) {
  // Six printable cells and a gap. Keep the numbers that distinguish e.g. Track 11 and Track 12.
  let text = name.replace(/[^ -~]/gu, '?')
  if (text.length > 6) text = text.replaceAll(' ', '')
  const digits = text.match(/\d+$/)?.[0].slice(-6) ?? ''
  if (text.length > 6) text = text.slice(0, 6 - digits.length) + digits
  return text.padEnd(7)
}

function newBank() {
  return { at: 0, requested: 0, touches: 0 }
}

function mackie(program, feedback, cfg, bank, peek, refreshSurfaces) {
  const offset = Math.max(0, Math.floor(Number(cfg?.offset) || 0))
  const step = Math.max(8, Math.floor(Number(cfg?.step) || bankStep(1)))
  let shown = []
  let vpotMode = 'pan'
  const held = new Map()
  const track = (i) => {
    const pos = bank.at + offset + i
    return pos < shown.length ? `track.${shown[pos]}.` : null
  }
  function gain(i) {
    const prefix = i === 8 ? 'master.' : track(i)
    const key = prefix && prefix + 'gain'
    return key && Number.isFinite(peek(key)) ? key : null
  }
  const lastBank = () => {
    const total = shown.length
    return Math.max(0, Math.floor((total - 1) / step) * step)
  }

  function touch(i, down) {
    if (down === held.has(i)) return
    if (down) {
      const key = gain(i)
      held.set(i, key)
      bank.touches++
      feedback.cancel(i)
      if (key) program.begin(key, true)
    } else {
      const key = held.get(i)
      held.delete(i)
      bank.touches--
      if (key) program.commit(key)
      refreshSurfaces()
    }
  }

  function receive([status, a, b]) {
    if (status >= 0xe0 && status <= 0xe8) {
      const i = status - 0xe0
      // Only trust touch gestures. A motor can echo an earlier program value.
      if (!held.has(i)) return
      const key = gain(i)
      feedback.cancel(i, [status, a, b])
      if (key && held.get(i) === key) program.set(key, (a + b * 128) / 16383)
    } else if (status === 0xb0) {
      const delta = (b & 63) * (b & 64 ? -1 : 1)
      if (!delta) return
      if (a === 0x3c) program.press('jog', delta)
      if (a >= 0x10 && a <= 0x17 && track(a - 0x10)) {
        const key = vpotKey(track(a - 0x10), vpotMode)
        const current = key && program.get(key)
        if (!Number.isFinite(current)) return
        const next = clamp(current + delta / 127)
        if (next !== current) edit(program, key, next)
      }
    } else if (status === 0x90 || status === 0x80) {
      const down = status === 0x90 && b > 0
      if (a >= 0x68 && a <= 0x70) touch(a - 0x68, down)
      if (!down) return
      if (a < 32 && track(a % 8)) program.press(track(a % 8) + stripButtons[a >> 3])
      if (transport.has(a)) program.press(transport.get(a))
      if (a === 0x28) {
        vpotMode = 'pan'
        refreshSurfaces()
      } else if (a === 0x29) {
        vpotMode = nextVpotMode(vpotMode, program.get('sends') ?? 0)
        refreshSurfaces()
      }
      if (a === 0x2e || a === 0x2f) {
        bank.requested = Math.max(0, Math.min(lastBank(), bank.requested + (a === 0x2e ? -step : step)))
        refreshSurfaces()
      }
    }
  }

  function lamp(note, on) {
    feedback.set(`lamp${note}`, [0x90, note, on ? 127 : 0])
  }

  function display(key, ...bytes) {
    feedback.set(key, [0xf0, 0, 0, 0x66, 0x14, ...bytes, 0xf7])
  }

  function refresh(list) {
    shown = list
    // Don't move either bank while a fader is held on either desk.
    bank.requested = Math.min(bank.requested, lastBank())
    if (!bank.touches) bank.at = bank.requested
    for (const [note, command] of transport) lamp(note, peek(command))
    lamp(0x28, vpotMode === 'pan')
    lamp(0x29, vpotMode.startsWith('send.'))
    for (let i = 0; i <= 8; i++) {
      if (held.has(i)) continue
      const key = gain(i)
      const position = key ? Math.round(clamp(peek(key) ?? 0) * 16383) : 0
      feedback.set(i, [0xe0 + i, position & 127, position >> 7])
    }

    display('horizontal', 0x21, 0)
    for (let i = 0; i < 8; i++) {
      const prefix = track(i)
      const read = (field) => prefix && peek(prefix + field)
      stripButtons.forEach((button, row) => lamp(row * 8 + i, read(button)))
      const key = vpotKey(prefix, vpotMode)
      const value = key ? peek(key) : undefined
      const ring = prefix ? 0x11 + Math.round(clamp(value ?? (vpotMode === 'pan' ? 0.5 : 0)) * 10) : 0
      feedback.set(`pan${i}`, [0xb0, 0x30 + i, ring])
      display(`mode${i}`, 0x20, i, 5) // Signal LED and LCD meter on the lower line.
      feedback.set(`meter${i}`, [0xd0, i * 16 + Math.round(clamp(read('meter') ?? 0) * 12)])
      const name = stripName(read('name') ?? '')
      display(`name${i}`, 0x12, i * 7, ...Array.from(name, (c) => c.charCodeAt(0)))
    }
  }

  function disconnect() {
    for (const key of held.values()) if (key) program.commit(key)
    bank.touches -= held.size
    held.clear()
  }

  return { receive, refresh, disconnect }
}
