// The connection to the companion app for the preferences: finding it, pairing, and the plugins it found.
import { connectCompanion } from './companion.js'

// The numbers of `app_companion`.
export const COMPANION = { looking: 0, missing: 1, unpaired: 2, asking: 3, ready: 4, scanning: 5 }

/**
 * `onChange` gets `{ state, count, text }`, the arguments of `app_companion`, after every change. `onReady` gets the paired
 * companion with its plugins after every list, and null when it is gone. `onEvent` gets the events of the protocol.
 */
export function createPlugins({ settings, onChange, onReady = () => {}, onEvent = () => {}, connect = connectCompanion }) {
  let companion
  let connecting

  async function list() {
    const { plugins, failed, scanning } = await companion.list()
    onReady(companion, plugins)
    onChange({
      state: scanning ? COMPANION.scanning : COMPANION.ready,
      count: plugins.length,
      text: failed.map(({ file, why }) => `${file}: ${why}`.replaceAll('\n', ' ')).join('\n'),
    })
  }

  async function open() {
    onChange({ state: COMPANION.looking })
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
      },
    })
  }

  return {
    /** Whether this page was paired before, so that connecting asks the user for nothing. */
    known: () => !!settings.get('companionKey'),

    /** Connects if there is no connection yet, and shows what there is. */
    async find() {
      try {
        if (!companion) await (connecting ??= open().finally(() => (connecting = undefined)))
      } catch (error) {
        onChange({ state: COMPANION.missing })
        throw error
      }
      if (!companion) return onChange({ state: COMPANION.missing })
      if (companion.paired) await list()
      else onChange({ state: COMPANION.unpaired })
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
