// What the stage needs besides sound: a screen that stays awake, and one pad or pedal that goes on.

/** Keeps the screen awake from `on()` to `off()`. The browser lets go when the page is hidden, so it is asked again after that. */
export function stayAwake(nav = globalThis.navigator, page = globalThis.document) {
  let wanted = false, lock = null, asking = false
  async function ask() {
    if (!wanted || lock || asking || !nav?.wakeLock || page.visibilityState !== 'visible') return
    asking = true
    try {
      const got = await nav.wakeLock.request('screen')
      if (wanted) {
        lock = got
        got.addEventListener('release', () => { if (lock === got) lock = null })
      } else await got.release()
    } catch { /* A computer that saves its battery may refuse. The view works without it. */ }
    asking = false
  }
  return {
    on() {
      wanted = true
      page.addEventListener('visibilitychange', ask)
      return ask()
    },
    off() {
      wanted = false
      page.removeEventListener('visibilitychange', ask)
      const held = lock
      lock = null
      return held?.release().catch(() => {})
    },
  }
}

/**
 * Names what was pressed on a MIDI device: a pad, or a pedal on its way down. Returns undefined for everything else.
 * `down` is a set that remembers the pedals that are held, as some send every position on their way.
 */
export function pressOf(device, [code, number, value], down) {
  const key = JSON.stringify([device, code, number])
  if ((code & 240) === 144) return value ? key : undefined
  if ((code & 240) !== 176) return
  if (value < 64) down.delete(key)
  else if (!down.has(key)) {
    down.add(key)
    return key
  }
}

/** The large view of the editor's song. `go()` is called for the pad of the set list while it is open. */
export function createStageView({ settings, go, awake = stayAwake(), nav = globalThis.navigator }) {
  let open = false, midi
  const ports = new Set(), down = new Set()
  const press = (event) => {
    const key = pressOf(event.currentTarget.id, event.data, down)
    if (key && key === settings.get('setListPad')) go()
  }
  function connect() {
    if (!open) return
    for (const port of midi.inputs.values()) {
      ports.add(port)
      port.addEventListener('midimessage', press)
    }
  }
  return {
    /** Whether a message belongs to the pad, so that it is not also a note or a control. */
    takes(device, [code, number]) {
      const on = (code & 240) === 128 ? code + 16 : code
      return open && JSON.stringify([device, on, number]) === settings.get('setListPad')
    },
    async show(on) {
      if (on === open) return
      open = on
      if (!on) {
        awake.off()
        midi?.removeEventListener('statechange', connect)
        for (const port of ports) port.removeEventListener('midimessage', press)
        ports.clear()
        down.clear()
        return
      }
      awake.on()
      if (!settings.get('setListPad')) return
      try {
        midi ??= await nav.requestMIDIAccess()
        if (!open) return
        connect()
        midi.addEventListener('statechange', connect)
      } catch { /* Without MIDI, Space goes on. */ }
    },
  }
}
