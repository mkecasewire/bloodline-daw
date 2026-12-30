// The connection to the companion app for the preferences: finding it, pairing, and the plugins it found.
import { connectCompanion } from './companion.js'

// The numbers of `app_companion`.
export const COMPANION = { looking: 0, missing: 1, unpaired: 2, asking: 3, ready: 4, scanning: 5 }

// How often a page looks for a companion that is not running, in milliseconds.
const LOOK_MS = 3000

/** Where to download the companion. The page says what Windows asks about it. */
export const COMPANION_PAGE = 'https://github.com/mkecasewire/bloodline-daw/releases/tag/companion'

/**
 * Has the browser start the companion, by the address that it registered with Windows. The page is not told whether there is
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
export function createPlugins({ settings, onChange, onReady = () => {}, onEvent = () => {}, connect = connectCompanion, later = setTimeout }) {
  let companion
  let connecting
  let waiting = false

  async function list() {
    const { plugins, failed, scanning } = await companion.list()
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
      else lookLater()
    }, LOOK_MS)
  }

  const connected = () => (connecting ??= open().finally(() => (connecting = undefined)))

  async function report() {
    if (companion.paired) await list()
    else onChange({ state: COMPANION.unpaired })
  }

  async function open() {
    companion = await connect({
      key: settings.get('companionKey'),
      onEvent: (message) => {
        if (message.event === 'scanned' && companion?.paired) list().catch(() => {})
        else onEvent(message)
      },
      onClose: () => {
        companion = undefined
        onReady(null)
        onChange({ state: COMPANION.missing })
        lookLater()
      },
    })
  }

  return {
    /** Whether this page was paired before, so that connecting asks the user for nothing. */
    known: () => !!settings.get('companionKey'),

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
      lookLater()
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
      await list()
    },
  }
}
