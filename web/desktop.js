// The installed program, or null in a browser. Its contract is docs/design/desktop.md. A part of it adds its functions here.
export const desktop = globalThis.bloodlineDesktop ?? null

/** The notice and news use the same places as website updates. No reload or restart button. */
export function desktopUpdates({ settings, preferences, offer, withdraw, inform }) {
  let automatic = settings.get('lookForUpdates') !== false
  let version, busy, notice

  function clear() {
    if (notice) withdraw(notice)
    notice = undefined
  }

  async function download(next) {
    if (busy) return
    busy = true
    clear()
    inform('Downloading Bloodline ' + next + '…')
    try {
      await desktop.ask('downloadUpdate', next)
      inform('Bloodline ' + next + ' is ready. It will install when you close the program with playback stopped and work saved.')
    } catch {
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
        offer(notice, 'Download', () => download(result.version))
      } else if (manual) {
        if (result.ready) inform('Bloodline ' + result.ready + ' is ready to install when you close the program.')
        else if (result.downloading) inform('The update is downloading.')
        else if (result.unavailable) inform('Updates are available in the installed Windows program.')
        else inform('You have the latest version of Bloodline.')
      }
    } catch {
      if (manual) inform('Could not look for updates. Check your connection and try again.')
    } finally {
      busy = false
    }
  }

  desktop.ask('about').then(about => {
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
