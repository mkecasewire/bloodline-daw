// Helpers and a stand-in simulator for Mackie Control motor-fader surfaces.
// Built from public protocol descriptions; no physical desk was used to test this.

const SURFACE_NAME = /\b(mackie|mcu|xtouch|x-touch|faderport|platform\s*m|bcf2000|qcon|logic\s*control)\b/i

const bare = (name) => String(name ?? '').toLowerCase().replace(/\b(in|out|input|output|midi)\b/g, '').replace(/\s+/g, ' ').trim()

/**
 * Matches connected MIDI input/output ports whose names look like Mackie Control surfaces.
 * Two identical devices are paired in port order so they can run side by side as 16 faders.
 */
export function findSurfacePairs(inputs, outputs) {
  const ins = [...inputs].filter((p) => p && p.state !== 'disconnected' && SURFACE_NAME.test(p.name ?? ''))
  const outs = [...outputs].filter((p) => p && p.state !== 'disconnected' && SURFACE_NAME.test(p.name ?? ''))
  const used = new Set()
  const pairs = []
  for (const input of ins) {
    const key = bare(input.name)
    const match = outs.find((out) => !used.has(out.id) && bare(out.name) === key)
      ?? outs.find((out) => !used.has(out.id))
    if (!match) continue
    used.add(match.id)
    pairs.push({ input: input.id, output: match.id, name: input.name ?? match.name ?? 'Control surface' })
  }
  return pairs
}

/**
 * Returns the indices of tracks that should appear on control surface strips.
 * Tracks with `program.get('track.<i>.hidden') === true` are skipped.
 */
export function visibleTracks(program) {
  const count = Math.max(0, Math.floor(Number(program.get('tracks')) || 0))
  const list = []
  for (let i = 0; i < count; i++) {
    if (program.get(`track.${i}.hidden`)) continue
    list.push(i)
  }
  return list
}

/** Bank step for `devices` surfaces placed side by side (8 faders each). */
export function bankStep(devices = 1) {
  return Math.max(1, Math.floor(Number(devices) || 1)) * 8
}

/** Parameter key controlled by V-pot `i` in `'pan'` mode or `'send.<n>'` mode. */
export function vpotKey(trackPrefix, mode) {
  if (!trackPrefix) return null
  if (mode === 'pan' || !mode) return `${trackPrefix}pan`
  if (typeof mode === 'string' && mode.startsWith('send.')) return `${trackPrefix}${mode}.gain`
  return null
}

/** Cycles V-pot mode: `'pan'` -> `'send.0'` -> ... -> `'send.<sendCount-1>'` -> `'pan'`. */
export function nextVpotMode(current, sendCount = 0) {
  const count = Math.max(0, Math.floor(Number(sendCount) || 0))
  if (count === 0) return 'pan'
  if (current === 'pan' || !current) return 'send.0'
  const idx = Number(String(current).slice(5))
  if (!Number.isFinite(idx) || idx + 1 >= count) return 'pan'
  return `send.${idx + 1}`
}

/**
 * A small in-memory stand-in for an 8-fader Mackie Control desk.
 * Records outgoing motor faders, lamps, meters, and LCD strip names for testing.
 */
export function createStandInSurface({ id = 'stand-in', name = 'Mackie Control Stand-In' } = {}) {
  const listeners = new Set()
  const faders = new Array(9).fill(0)
  const lamps = new Map()
  const meters = new Array(8).fill(0)
  const names = new Array(8).fill('')
  const sent = []
  const input = {
    id,
    name,
    state: 'connected',
    get onmidimessage() { return this._handler },
    set onmidimessage(fn) {
      listeners.clear()
      this._handler = fn
      if (fn) listeners.add(fn)
    },
  }
  const output = {
    id,
    name,
    state: 'connected',
    send(bytes) {
      const msg = Array.from(bytes)
      sent.push(msg)
      const [status, a, b] = msg
      if (status >= 0xe0 && status <= 0xe8) {
        faders[status - 0xe0] = (a + b * 128) / 16383
      } else if (status === 0x90) {
        lamps.set(a, b > 0)
      } else if (status === 0xd0) {
        const strip = a >> 4
        if (strip >= 0 && strip < 8) meters[strip] = (a & 0x0f) / 12
      } else if (status === 0xf0 && msg[4] === 0x14 && msg[5] === 0x12) {
        const offset = msg[6]
        const text = String.fromCharCode(...msg.slice(7, -1))
        const strip = Math.floor(offset / 7)
        if (strip >= 0 && strip < 8) names[strip] = text
      }
    },
  }
  const emit = (bytes) => {
    for (const fn of listeners) fn({ data: Uint8Array.from(bytes) })
  }
  return {
    input,
    output,
    faders,
    lamps,
    meters,
    names,
    sent,
    touch: (strip, down) => emit([down ? 0x90 : 0x80, 0x68 + strip, down ? 127 : 0]),
    moveFader(strip, norm) {
      const v = Math.max(0, Math.min(16383, Math.round(norm * 16383)))
      emit([0xe0 + strip, v & 127, v >> 7])
    },
    turnVpot(strip, steps) {
      const n = Math.min(63, Math.abs(Math.round(steps)))
      if (!n) return
      emit([0xb0, 0x10 + strip, (steps < 0 ? 0x40 : 0) | n])
    },
    press: (note) => emit([0x90, note, 127]),
    release: (note) => emit([0x80, note, 0]),
    bankLeft: () => emit([0x90, 0x2e, 127]),
    bankRight: () => emit([0x90, 0x2f, 127]),
    panMode: () => emit([0x90, 0x28, 127]),
    sendMode: () => emit([0x90, 0x29, 127]),
  }
}
