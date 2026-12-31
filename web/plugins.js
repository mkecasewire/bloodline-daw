// The connection to the companion app for the preferences: finding it, pairing, and the plugins it found.
import { desktop } from './desktop.js'
import { rememberFailures } from './plugin-list.js'
import { connectCompanion, companionAddress } from './companion.js'

// The numbers of `app_companion`.
export const COMPANION = { looking: 0, missing: 1, unpaired: 2, asking: 3, ready: 4, scanning: 5 }

// The numbers of `app_system`.
export const SYSTEM = { unknown: 0, windows: 1, mac: 2, linux: 3 }

/** Detects the computer's system from `navigator`, treating tablets, phones and ChromeOS as unknown. */
export function detectSystem(nav = globalThis.navigator) {
  const ua = String(nav?.userAgent ?? '')
  const uad = nav?.userAgentData
  if (typeof uad?.platform === 'string' && uad.platform) {
    if (uad.mobile || /android|iphone|ipad|ipod|cros|chromeos/i.test(ua)) return SYSTEM.unknown
    const p = uad.platform.toLowerCase()
    if (p === 'windows') return SYSTEM.windows
    if (p === 'macos') return SYSTEM.mac
    if (p === 'linux') return SYSTEM.linux
    return SYSTEM.unknown
  }
  const plat = String(nav?.platform ?? '')
  if (/android|iphone|ipad|ipod|cros|chromeos/i.test(ua) || /android|iphone|ipad|ipod/i.test(plat)) return SYSTEM.unknown
  if (/^mac/i.test(plat) && (nav?.maxTouchPoints ?? 0) > 1) return SYSTEM.unknown
  if (/win/i.test(plat) || /windows/i.test(ua)) return SYSTEM.windows
  if (/^mac/i.test(plat) || /macintosh|mac os x/i.test(ua)) return SYSTEM.mac
  if (/linux|x11/i.test(plat) || /linux/i.test(ua)) return SYSTEM.linux
  return SYSTEM.unknown
}

// How often a page looks for a companion that is not running, in milliseconds.
const LOOK_MS = 3000

/** Where to download the companion. The page says what the system asks about it. */
export const COMPANION_PAGE = 'https://github.com/mkecasewire/bloodline-daw/releases/tag/companion'

/**
 * Has the browser start the companion, by the address that it registered with the system. The page is not told whether there is
 * one. The frame keeps an address that nobody knows from replacing the song with an error page.
 */
export function startCompanion(document = globalThis.document) {
  const frame = document.createElement('iframe')
  frame.hidden = true
  frame.src = 'bloodline-companion:start'
  document.body.append(frame)
  setTimeout(() => frame.remove(), 60_000)
}

/**
 * `onChange` gets `{ state, count, text }`, the arguments of `app_companion`, after every change. `onReady` gets the paired
 * companion with its plugins after every list, and null when it is gone. `onEvent` gets the events of the protocol.
 * Once it has looked for a companion, it keeps looking until there is one. `later` is `setTimeout`.
 */
export function createPlugins({ settings, host = desktop, onChange: reportState, onReady = () => {}, onEvent = () => {}, connect = connectCompanion, later = setTimeout }) {
  let companion
  let connecting
  let waiting = false
  // The installed program owns its companion, even when it could not start.
  const onChange = change => reportState(host ? { ...change, state: change.state + 8 } : change)
  host?.on('companion-changed', () => lookLater())
  let retrying = false

  async function list() {
    const { plugins, failed, scanning } = await companion.list()
    if (retrying && !scanning) {
      retrying = false
      rememberFailures(settings, failed.map(({ file }) => 'file:' + file))
    }
    onReady(companion, plugins)
    onChange({
      state: scanning ? COMPANION.scanning : COMPANION.ready,
      count: plugins.length,
      text: failed.map(({ file, why }) => `${file}: ${why}`.replaceAll('\n', ' ')).join('\n'),
    })
  }

  /** Looks again in a while, without a word unless there is a companion. */
  function lookLater() {
    if (waiting) return
    waiting = true
    later(async () => {
      waiting = false
      if (companion) return
      if (globalThis.document?.hidden) return lookLater()
      await connected().catch(() => {})
      if (companion) await report().catch(() => {})
      else if (!host) lookLater()
    }, LOOK_MS)
  }

  const connected = () => (connecting ??= open().finally(() => (connecting = undefined)))

  async function report() {
    if (companion.paired) await list()
    else onChange({ state: COMPANION.unpaired })
  }

  async function open() {
    const address = await companionAddress(host ? undefined : settings.get('companionKey'), host)
    if (!address) return
    companion = await connect({
      ...address,
      onEvent: (message) => {
        if (message.event === 'scanned' && companion?.paired) list().catch(() => {})
        else onEvent(message)
      },
      onClose: () => {
        retrying = false
        companion = undefined
        onReady(null)
        onChange({ state: COMPANION.missing })
        lookLater()
      },
    })
  }

  return {
    /** Whether this page was paired before, so that connecting asks the user for nothing. */
    known: () => !!host || !!settings.get('companionKey'),

    /** Connects if there is no connection yet, and shows what there is. */
    async find() {
      try {
        if (!companion) {
          onChange({ state: COMPANION.looking })
          await connected()
        }
      } catch (error) {
        onChange({ state: COMPANION.missing })
        throw error
      }
      if (companion) return report()
      onChange({ state: COMPANION.missing })
      if (!host) lookLater()
    },

    // Request 256 carries a device and a one-based place in My sounds. Read the
    // choice now, before a later save can move it in the list.
    async preset(argument, sounds, tracks) {
      const device = argument % 2 ** 32
      const place = Math.floor(argument / 2 ** 32)
      const plugin = place ? sounds.preset(place - 1) : null
      if (place && !plugin) throw Error('This sound is no longer in My sounds.')
      await tracks.preset(device, plugin)
    },

    async showCode() {
      try {
        await companion?.showCode()
        if (companion) onChange({ state: COMPANION.asking })
      } catch (error) {
        if (companion) onChange({ state: COMPANION.asking, text: error.message })
      }
    },

    /** `code` is a number, so zeros at its start are put back. */
    async enterCode(code) {
      if (!companion) return
      try {
        settings.set('companionKey', await companion.enterCode(String(code).padStart(6, '0')))
      } catch (error) {
        if (companion) onChange({ state: COMPANION.asking, text: error.message })
        return
      }
      await list()
    },

    async scan() {
      if (!companion) return
      await companion.scan()
      retrying = true
      await list()
    },
  }
}
