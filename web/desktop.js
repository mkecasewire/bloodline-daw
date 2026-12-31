// The installed program, or null in a browser. Its contract is docs/design/desktop.md. A part of it adds its functions here.
export const desktop = globalThis.bloodlineDesktop ?? null

let name = '', progress
export function windowSong(json) {
  if (!desktop) return
  try { name = json ? JSON.parse(new TextDecoder().decode(json)).project.name : 'Untitled' }
  catch { name = '' }
}

export function windowProgress(state, value) {
  progress = state === 1 ? value : undefined
}

export function inputProblem(error) {
  if (desktop && desktop.system === 'win32' && (error.cause ?? error).name === 'NotAllowedError') {
    return 'Windows denied microphone access. In Settings, open Privacy & security, then Microphone. Allow desktop apps to use your microphone.'
  }
  return error.message
}

// Playback and takes do not all go through the same command. Report only transitions,
// including in a minimized window. On close, flush the pending edit before reporting.
export function followWindow(read, save) {
  if (!desktop) return
  let previous, preparing = false
  function report() {
    const state = { ...read(preparing), name, progress }
    const now = JSON.stringify(state)
    if (now === previous) return
    previous = now
    desktop.ask('windowState', state, preparing).catch(error => console.warn(error.message))
  }
  desktop.on('prepareClose', () => {
    preparing = true
    previous = undefined
    save()
    report()
  })
  desktop.on('stayOpen', () => { preparing = false })
  report()
  const timer = setInterval(report, 250)
  addEventListener('pagehide', () => clearInterval(timer), { once: true })
}
export const desktopCopies = desktop && (async (action, data) => {
  const { value, error } = await desktop.ask('copies', action, data)
  if (error) throw Error(error)
  return value
})
