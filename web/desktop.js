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

/** Runs what was chosen in the menu bar of a Mac: the name of a command. */
export function followMenu(run) { desktop?.on('menu', run) }

export function inputProblem(error) {
  // The program itself shows where to change it.
  if (desktop?.system === 'darwin' && (error.cause ?? error).name === 'NotAllowedError') return 'macOS does not let Bloodline use the microphone.'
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

// A File made from a response has no native path. A dropped or picked File already has one.
const paths = new WeakMap()
export const pathOf = file => file && (paths.get(file) || (file instanceof File && desktop?.pathOf(file)))

/** Collect files one at a time, also when a second launch arrives during the first import. */
export function acceptFiles(drop, busy, tell, host = desktop, read = fetch) {
  if (!host) return
  async function wait() {
    while (busy()) await new Promise(done => setTimeout(done, 100))
  }
  async function drain() {
    for (;;) {
      const next = await host.ask('opened')
      if (!next) return
      await wait()
      const response = await read('/open/' + next.token, { headers: { 'X-Bloodline-Open': '1' } })
      if (!response.ok) {
        tell('Could not open ' + next.name)
        continue
      }
      try {
        // Chromium streams the response into its blob store. No whole-file array in JS or IPC.
        const file = new File([await response.blob()], next.name, { lastModified: Date.parse(response.headers.get('Last-Modified')) })
        paths.set(file, next.path)
        await wait()
        await drop({ files: [file], items: [{ kind: 'file', getAsFile: () => file }] }, [-1, -1])
      } catch (error) { tell(next.name + ': ' + error.message) }
    }
  }
  let queue = Promise.resolve()
  const check = () => (queue = queue.then(drain).catch(error => tell(error.message)))
  host.on('files-waiting', check)
  return check()
}

/** Ask only the companion for audio under the project folder. It keeps its own file restrictions. */
export async function besideProject(project, companion, wanted) {
  const path = companion?.files && pathOf(project)
  if (!path) return wanted.map(() => undefined)
  const folder = path.slice(0, Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1)
  return Promise.all(wanted.map(async name => {
    const parts = name.split(/[\\/]/)
    // A Live project moved to another drive can still have its Samples folder.
    const samples = parts.findLastIndex(part => part.toLowerCase() === 'samples')
    const relative = /^(?:[a-z]:|[\\/])/i.test(name) ? parts.slice(samples < 0 ? -1 : samples) : parts
    if (relative.some(part => part === '..' || /[:\x00-\x1f]/.test(part))) return
    const file = await companion.file(folder + relative.join(folder.at(-1))).catch(() => undefined)
    if (file) return { ...file, webkitRelativePath: name }
  }))
}
