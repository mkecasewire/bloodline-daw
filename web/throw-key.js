// Lets go of Throw with the key that pressed it, whatever keys were chosen for the command.

/**
 * `held()` tells whether the app holds Throw by a key, and `lift()` lets go of that. Create it after the listeners of the
 * interface: when a key arrives here, the app has already acted on it.
 */
export function createThrowKey({ target = globalThis, held, lift }) {
  // The `code` of the key that turned Throw on. Null while nothing holds it, or if the command was chosen with the mouse.
  let key = null
  const release = () => {
    key = null
    if (held()) lift()
  }
  target.addEventListener('keydown', (event) => { if (!key && held()) key = event.code }, { capture: true })
  target.addEventListener('keyup', (event) => { if (!key || event.code === key) release() }, { capture: true })
  target.addEventListener('pointerup', () => { if (!key) release() }, { capture: true })
  target.addEventListener('blur', release)
}
