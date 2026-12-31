// Paste a tune in ABC notation into the empty song.
import { lend } from './wasm.js'

/**
 * Lets the browser paste where the app has no use for Ctrl+V itself, and hands the text to the app, which shows the tune or says
 * why it cannot. `running()` is the interface while it works.
 */
export function listenForTunes(running, page = globalThis) {
  const waits = ({ target }) => {
    const ui = running()
    return !target?.closest?.('input, textarea, [contenteditable]') && ui?.exports.app_abc_waits(ui.handle) ? ui : null
  }
  // Before the listener of the interface, which takes the key away from the browser.
  page.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'v' && !event.defaultPrevented && waits(event)) event.stopImmediatePropagation()
  }, { capture: true })
  page.addEventListener('paste', (event) => {
    const ui = waits(event)
    if (!ui) return
    event.preventDefault()
    const text = new TextEncoder().encode(event.clipboardData?.getData('text/plain') ?? '')
    lend(ui.exports, [new Uint8Array(), text], (...slices) => ui.exports.app_abc_open(ui.handle, ...slices, -1, -1))
    ui.wake()
  }, { capture: true })
}
