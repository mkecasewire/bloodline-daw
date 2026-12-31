// What MIDI devices send, for the view "What comes in", and what each device was told to do differently.
// See "Playing by hand" in docs/architecture.md.

const KEY = 'midiDevices'
// Most devices whose settings are kept, and most messages that wait for the view.
const DEVICES = 32
const WAITING = 512
const WAIT_MS = 40
// How strength answers: softer, as is, harder. 1 and 127 stay what they are.
const CURVES = [1.6, 1, 0.6]
const AS_IT_IS = Object.freeze({ curve: 1, turned: false, without: -1 })

/** The strength (1 to 127) that a key struck with `strength` gets on the curve 0 (softer), 1 (as is) or 2 (harder). */
export const answer = (strength, curve) => Math.round(1 + 126 * ((strength - 1) / 126) ** CURVES[curve])

/** What is wrong in kept settings becomes what a new device has. */
function sound(saved) {
  return {
    curve: [0, 1, 2].includes(saved?.curve) ? saved.curve : 1,
    turned: saved?.turned === true,
    without: Number.isInteger(saved?.without) && saved.without >= 0 && saved.without < 16 ? saved.without : -1,
  }
}

const plain = (its) => its.curve === 1 && !its.turned && its.without < 0

/**
 * `release(id)` ends all that a device holds, before one of its settings changes. While the view is open `devices(lines)` hears of the devices,
 * `curve, pedal turned, channel left out or -1, name` with tabs between, and `came(words)` of the messages: the place of the device in
 * these lines, the time in milliseconds and three bytes each.
 */
export function createMidiIn({ settings, release, devices, came }) {
  const saved = settings.get(KEY)
  const kept = new Map(Array.isArray(saved) ? saved.filter((one) => typeof one?.id === 'string').slice(-DEVICES).map((one) => [one.id, sound(one)]) : [])
  for (const [id, its] of kept) if (plain(its)) kept.delete(id)
  let here = []
  // The messages for the view, or null while it is closed.
  let waiting = null
  let timer = 0

  function flush() {
    clearTimeout(timer)
    timer = 0
    if (waiting?.length) came(waiting.splice(0))
  }

  function tell() {
    if (!waiting) return
    flush()
    devices(here.map(({ id, name }) => {
      const { curve, turned, without } = kept.get(id) ?? AS_IT_IS
      return [curve, turned ? 1 : 0, without, name.replace(/[\t\n\r]/g, ' ')].join('\t')
    }))
  }

  return {
    /** The message of a device as it counts from now on, or null if it is left out. The view gets it as it came. */
    hear(id, event) {
      const { data } = event
      // Active sensing comes all the time and says nothing.
      if (waiting && data?.length && data[0] !== 0xfe && waiting.length < WAITING * 5) {
        const at = here.findIndex((device) => device.id === id)
        if (at >= 0) waiting.push(at, event.timeStamp || event.receivedTime || 0, data[0], data[1] ?? 0, data[2] ?? 0)
        timer ||= setTimeout(flush, WAIT_MS)
      }
      const its = kept.get(id)
      if (!its || !data || data[0] >= 0xf0) return data
      if ((data[0] & 0x0f) === its.without) return null
      const kind = data[0] & 0xf0
      if (kind === 0x90 && data[2] > 0 && its.curve !== 1) return [data[0], data[1], answer(data[2], its.curve)]
      if (kind === 0xb0 && data[1] === 64 && its.turned) return [data[0], 64, 127 - data[2]]
      return data
    },

    /** Says which devices are connected, as `{ id, name }`. */
    connected(list) {
      flush()
      here = list
      tell()
    },

    /** Opens (1) or closes (0) the view, or changes a setting: 1000 times the place of the device, counted from 1, and `change`. */
    perform(asked) {
      if (asked === 0) {
        clearTimeout(timer)
        timer = 0
        waiting = null
      } else if (asked === 1) {
        waiting ??= []
        tell()
      } else {
        const device = here[Math.floor(asked / 1000) - 1]
        const change = asked % 1000
        if (!device) return
        const its = { ...(kept.get(device.id) ?? AS_IT_IS) }
        // 0 to 2 the curve, 10 and 11 the pedal, 20 no channel left out and 21 to 36 that channel.
        if (change < 3) its.curve = change
        else if (change === 10 || change === 11) its.turned = change === 11
        else if (change >= 20 && change <= 36) its.without = change - 21
        else return
        release(device.id)
        kept.delete(device.id)
        if (!plain(its)) kept.set(device.id, its)
        while (kept.size > DEVICES) {
          const [oldest] = kept.keys()
          release(oldest)
          kept.delete(oldest)
        }
        const list = [...kept].map(([id, one]) => ({ id, ...one }))
        settings.set(KEY, list.length ? list : undefined)
        tell()
      }
    },
  }
}
