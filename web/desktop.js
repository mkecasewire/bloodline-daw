// The installed program, or null in a browser. Its contract is docs/design/desktop.md. A part of it adds its functions here.
export const desktop = globalThis.bloodlineDesktop ?? null

// What a person does with the file from the release page. macOS replaces no program that is open.
const MAC_STEPS = 'Download the new one and close Bloodline. Drag it into Applications, choose Replace, and allow it once with Open Anyway in System Settings, Privacy & Security. Your songs stay.'

/** The notice and news use the same places as website updates. No reload or restart button. */
export function desktopUpdates({ settings, preferences, offer, withdraw, inform }) {
  let automatic = settings.get('lookForUpdates') !== false
  let version, busy, notice

  function clear() {
    if (notice) withdraw(notice)
    notice = undefined
  }

  function announce(next, page) {
    notice = 'Bloodline ' + next + ' is available.'
    if (page === 'readOnly') notice += ' This AppImage cannot be replaced here.'
    if (page === 'mac') notice += ' ' + MAC_STEPS
    offer(notice, page ? 'Open release page' : 'Download', () => download(next, page))
  }

  async function download(next, page) {
    if (busy) return
    busy = true
    clear()
    if (!page) inform('Downloading Bloodline ' + next + '…')
    try {
      const result = await desktop.ask('downloadUpdate', next)
      if (result?.page === 'readOnly') return inform('Bloodline cannot replace this AppImage here. Save the new one from the release page in a folder you can write to.')
      // The steps are still needed after the browser has come to the front.
      if (result?.page === 'mac') return announce(next, page)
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
        announce(result.version, result.page)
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
