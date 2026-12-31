// Which device the sound goes to. The choice is a setting of this browser.

// The numbers of `app_outputs`.
export const OUTPUTS = { fixed: 0, hidden: 1, listed: 2 }
const MOST = 16
// Chrome's extra entries for whatever the computer uses at the moment.
const ALIASES = ['', 'default', 'communications']

/**
 * `context()` gives the AudioContext and `onChange({ state, chosen, names })` hears about the list: `chosen` is 0 for the
 * computer's own choice, otherwise a place in `names` counted from 1. `report(text)` tells the user about problems, and `missing(text)` that the
 * chosen device is not there, until it gets an empty text. `leaving()` hears before the sound goes to another device.
 */
export function createOutput({ media, context, settings, onChange, report, missing = report, leaving = () => {} }) {
  let devices = []
  let warned = false
  let outputs = null
  const possible = () => !!media?.enumerateDevices && typeof context().setSinkId === 'function'

  async function send(id) {
    if ((context().sinkId || '') === id) return
    leaving()
    await context().setSinkId(id)
  }

  /** Reads the devices, sends the sound to the chosen one if it is there, and passes the list on. */
  async function refresh() {
    if (!possible()) return onChange({ state: OUTPUTS.fixed, chosen: 0, names: [] })
    const all = (await media.enumerateDevices()).filter((device) => device.kind === 'audiooutput')
    outputs = all.length
    // Without permission the browser gives no names, or only one nameless entry.
    const hidden = !all.some((device) => device.label)
    devices = all.filter((device) => device.label && !ALIASES.includes(device.deviceId)).slice(0, MOST)
    const wanted = settings.get('output')
    let at = devices.findIndex((device) => device.deviceId === wanted?.id)
    // Browsers give a device a new id when the site's data was cleared, or always in private windows.
    if (at < 0) at = devices.findIndex((device) => device.label === wanted?.name)
    try {
      await send(devices[at]?.deviceId ?? '')
    } catch (error) {
      console.warn('The output was not changed.', error)
      at = -1
    }
    // Without any output, web/no-sound.js says so.
    const gone = !!wanted && at < 0 && outputs > 0
    if (gone && !warned) {
      missing(`${wanted.name} is not available, so the sound goes to this computer's default output. It goes back when the device returns.`)
    }
    if (warned && !gone) missing('')
    warned = gone
    const names = devices.map((device) => device.label.replaceAll('\n', ' '))
    onChange({ state: hidden ? OUTPUTS.hidden : OUTPUTS.listed, chosen: at + 1, names })
  }

  if (possible()) media.addEventListener('devicechange', () => refresh().catch((error) => report(error.message)))

  return {
    refresh,

    /** How many outputs there are, or null where the browser does not tell. */
    count: () => outputs,

    /** Asks for permission to see the devices. Browsers tie their names to the permission for the microphone. */
    async allow() {
      try {
        const stream = await media.getUserMedia({ audio: true })
        for (const track of stream.getTracks()) track.stop()
      } catch (error) {
        const why = error?.name === 'NotFoundError' ? 'it found no microphone, which it needs for this' : 'permission was not given'
        report(`The browser does not show the names of your audio devices: ${why}.`)
      }
      await refresh()
    },

    /** Sends the sound to a device of the last list; 0 is the computer's own choice. */
    async use(place) {
      const device = devices[place - 1]
      if (place && !device) return refresh()
      try {
        await send(device?.deviceId ?? '')
        settings.set('output', device && { id: device.deviceId, name: device.label })
      } catch (error) {
        report(`The sound could not be sent to ${device?.label ?? 'the default output'}: ${error.message}.`)
      }
      await refresh()
    },
  }
}
