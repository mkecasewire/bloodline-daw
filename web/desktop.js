// The installed program, or null in a browser. Its contract is docs/design/desktop.md. A part of it adds its functions here.
export const desktop = globalThis.bloodlineDesktop ?? null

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

// Set this to the HTTPS release page when the installer is available.
export const download = null

export const desktopCopies = desktop && (async (action, data) => {
  const { value, error } = await desktop.ask('copies', action, data)
  if (error) throw Error(error)
  return value
})

/** The notice and news use the same places as website updates. No reload or restart button. */
export function desktopUpdates({ settings, preferences, offer, withdraw, inform }) {
  let automatic = settings.get('lookForUpdates') !== false
  let version, busy, notice

  function clear() {
    if (notice) withdraw(notice)
    notice = undefined
  }

  async function download(next, page) {
    if (busy) return
    busy = true
    clear()
    if (!page) inform('Downloading Bloodline ' + next + '…')
    try {
      const result = await desktop.ask('downloadUpdate', next)
      if (result?.page === 'readOnly') return inform('Bloodline cannot replace this AppImage here. Save the new one from the release page in a folder you can write to.')
      if (result?.page) return
      inform('Bloodline ' + next + ' is ready. It will install when you close the program with playback stopped and work saved.')
    } catch {
      if (page) return inform('Could not open the release page. Check your browser settings.')
      inform('The update could not be downloaded and checked. Look for updates again in Preferences.')
    } finally {
      busy = false
    }
  }

  async function check(manual = false) {
    if (busy || (!manual && !automatic)) return
    busy = true
    if (manual) inform('Looking for updates…')
    try {
      const result = await desktop.ask('checkUpdate')
      if (!manual && !automatic) return
      clear()
      if (result.version) {
        notice = 'Bloodline ' + result.version + ' is available.'
        if (result.page === 'readOnly') notice += ' This AppImage cannot be replaced here.'
        offer(notice, result.page ? 'Open release page' : 'Download', () => download(result.version, result.page))
      } else if (manual) {
        if (result.ready) inform('Bloodline ' + result.ready + ' is ready to install when you close the program.')
        else if (result.downloading) inform('The update is downloading.')
        else if (result.unavailable) inform('Updates are available in the installed program.')
        else inform('You have the latest version of Bloodline.')
      }
    } catch {
      if (manual) inform('Could not look for updates. Check your connection and try again.')
    } finally {
      busy = false
    }
  }

  desktop.ask('about').then(about => {
    if (about.packaged === false) return
    version = about.version
    preferences(version, automatic)
    void check()
    setInterval(() => check(), 24 * 60 * 60 * 1000)
  })
  return {
    check: () => check(true),
    toggle() {
      automatic = !automatic
      settings.set('lookForUpdates', automatic)
      preferences(version, automatic)
      if (automatic) void check()
      else clear()
    },
  }
}

// The ordinary reload gate also covers playback, preview, a song take and queued or failed saves.
export function safeForUpdate({ idle, recording, exporting, saving }) {
  return idle && !recording && !exporting && !saving
}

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
