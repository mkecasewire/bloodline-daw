// Keyboards that send each finger on a channel of its own (MIDI Polyphonic Expression, MPE): which channels those are, and where
// each finger is. See "Fingers that bend their own note" in docs/architecture.md.

const NOTE_BEND = 48
const MASTER_BEND = 2
const REST = Object.freeze({ bend: 0, brightness: 0, pressure: 0 })
const clamp = (value, low, high) => Math.min(high, Math.max(low, value))

/**
 * Listens to the messages of MIDI devices. A device can announce its zones, as the standard asks. Many do not, so it is also found out
 * once two of its channels have each sent the pitch and the brightness of a finger before its note, as no other keyboard does.
 */
export function createMpe() {
  let mode = 'auto'
  const devices = new Map()

  function fresh() {
    return {
      // Channels of fingers, each with that of the wheels and the pedal for all of them.
      members: new Map(), masters: new Set(), announced: false,
      channels: Array.from({ length: 16 }, () => ({ raw: 0, brightness: 0, pressure: 0, range: null, cents: 0, rpn: 0x3fff, bent: false, lit: false })),
      seen: new Set(),
    }
  }

  function zone(device, master, count) {
    for (const [member, its] of device.members) if (its === master) device.members.delete(member)
    device.masters.delete(master)
    const step = master ? -1 : 1
    for (let i = 1; i <= count; i++) device.members.set(master + step * i, master)
    // The later zone takes the channels, and a master is no finger.
    device.members.delete(master)
    if (count) device.masters.add(master)
    for (const other of device.masters) {
      if (other !== master && (device.members.get(other) === master || ![...device.members.values()].includes(other))) device.masters.delete(other)
    }
  }

  function state(id) {
    let device = devices.get(id)
    if (!device) {
      devices.set(id, (device = fresh()))
      if (mode === 'on') zone(device, 0, 15)
    }
    return device
  }

  const range = (device, channel) => {
    const { range, cents } = device.channels[channel]
    return range === null ? (device.members.has(channel) ? NOTE_BEND : MASTER_BEND) : range + cents / 100
  }

  /** Where the finger on a channel is: `bend` in semitones, `brightness` from −1 to 1 and `pressure` from 0 to 1. */
  function finger(id, channel) {
    const device = state(id)
    const its = device.channels[channel]
    return { bend: clamp(its.raw * range(device, channel), -48, 48), brightness: its.brightness, pressure: its.pressure }
  }

  /** Whether the zones changed with a registered parameter. */
  function parameter(device, channel, coarse, value) {
    const its = device.channels[channel]
    if (its.rpn === 6 && coarse && (channel === 0 || channel === 15) && mode !== 'off') {
      zone(device, channel, Math.min(value, 15))
      device.announced = true
      return true
    }
    if (its.rpn === 0) {
      // What one finger may bend, all of its zone may.
      const master = device.members.get(channel)
      const all = master === undefined ? [channel] : [...device.members].filter(([, of]) => of === master).map(([member]) => member)
      for (const each of all) {
        if (coarse) Object.assign(device.channels[each], { range: value, cents: 0 })
        else device.channels[each].cents = value
      }
    }
    return false
  }

  return {
    /** `auto` finds out by itself, `on` takes every keyboard for one with a channel for each finger, `off` none. */
    setMode(next) {
      if (next === mode) return
      mode = next
      devices.clear()
    },

    /** Hears a message before anything else does. Whether the device is now taken for another kind of keyboard than before. */
    hear(id, data) {
      if (!data || data.length < 2 || data[0] < 0x80 || data[0] > 0xef) return false
      const device = state(id)
      const channel = data[0] & 0x0f
      const its = device.channels[channel]
      const [, a, b] = data
      switch (data[0] & 0xf0) {
        case 0xe0: {
          const raw = (b << 7) | a
          its.raw = raw >= 8192 ? (raw - 8192) / 8191 : (raw - 8192) / 8192
          its.bent = true
          break
        }
        case 0xd0:
          its.pressure = a / 127
          break
        case 0xb0:
          if (a === 74) {
            its.brightness = clamp((b - 64) / 63, -1, 1)
            its.lit = true
          } else if (a === 101) its.rpn = (b << 7) | (its.rpn & 0x7f)
          else if (a === 100) its.rpn = (its.rpn & 0x3f80) | b
          else if (a === 6 || a === 38) return parameter(device, channel, a === 6, b)
          break
        case 0x90: {
          if (!b) break
          const alone = its.bent && its.lit
          its.bent = its.lit = false
          if (mode !== 'auto' || device.announced || device.members.size || !channel || !alone) break
          device.seen.add(channel)
          if (device.seen.size < 2) break
          zone(device, 0, 15)
          return true
        }
      }
      return false
    },

    /** The channel of the pedal and the wheels for a finger, or undefined for a channel that is none. */
    master: (id, channel) => devices.get(id)?.members.get(channel),

    /** The channels of the fingers that share a pedal. */
    members: (id, master) => [...(devices.get(id)?.members ?? [])].filter(([, of]) => of === master).map(([member]) => member),

    /** The pitch wheel for all fingers, from −1 to 1 for two semitones either way as on every keyboard. */
    wheel(id, channel, value) {
      const device = devices.get(id)
      return device?.masters.has(channel) ? clamp((value * range(device, channel)) / 2, -1, 1) : value
    },

    finger,
    forget: (id) => devices.delete(id),
  }
}

/**
 * What all fingers have in common, for an instrument that bends its notes together: the smallest bend if all go the same way, in
 * semitones, and the hardest pressure.
 */
export function inCommon(fingers) {
  const bends = fingers.map(({ bend }) => bend)
  const bend = bends.every((x) => x > 0) ? Math.min(...bends) : bends.every((x) => x < 0) ? Math.max(...bends) : 0
  return fingers.length ? { bend, pressure: Math.max(...fingers.map(({ pressure }) => pressure)) } : REST
}
