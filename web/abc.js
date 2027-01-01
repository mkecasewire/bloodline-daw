// Paste a tune in ABC notation into the empty song.
import { lend } from './wasm.js'

/**
 * Lets the browser paste where the app has no use for Ctrl+V itself, and hands the text to the app, which shows the tune or says
 * why it cannot. `running()` is the interface while it works.
 */
export function listenForTunes(running, page = globalThis, familiesForNotes) {
  const waits = ({ target }) => {
    const ui = running()
    return !target?.closest?.('input, textarea, [contenteditable]') && ui?.exports.app_abc_waits(ui.handle) ? ui : null
  }
  // Before the listener of the interface, which takes the key away from the browser.
  page.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'v' && !event.defaultPrevented && waits(event)) event.stopImmediatePropagation()
  }, { capture: true })
  page.addEventListener('paste', async (event) => {
    const ui = waits(event)
    if (!ui) return
    event.preventDefault()
    const pasted = event.clipboardData?.getData('text/plain') ?? ''
    // Plain text should still get an immediate explanation without fetching any instruments.
    const unavailable = familiesForNotes && /^\s*[XK]:/m.test(pasted) && !(await familiesForNotes())
    if (waits(event) !== ui) return
    const text = new TextEncoder().encode(pasted)
    lend(ui.exports, [new Uint8Array(), text], (...slices) => ui.exports.app_abc_open(ui.handle, ...slices, -1, -1, unavailable))
    ui.wake()
  }, { capture: true })
}
