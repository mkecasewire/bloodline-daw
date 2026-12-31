// The release is fixed here. The page can neither choose a server nor start an installer.
const FEED = 'https://github.com/mkecasewire/bloodline-daw/releases/download/app/'

function updates(answer, app, window, ipcMain) {
  if (process.platform !== 'win32' || !app.isPackaged) {
    ipcMain.on('updateOnClose', event => { event.returnValue = false })
    answer('checkUpdate', () => ({ unavailable: true }))
    return
  }
  const { autoUpdater } = require('electron-updater')
  // Older unsigned packages lack the builder's app-update.yml. Their package.json supplies the cache name.
  const { join } = require('node:path')
  if (!require('node:fs').existsSync(join(process.resourcesPath, 'app-update.yml'))) {
    autoUpdater.updateConfigPath = join(__dirname, 'package.json')
  }
  const close = configure(answer, autoUpdater)
  const page = window.webContents
  let closing = false
  let safe = false
  window.on('close', () => { closing = true; safe = false })
  page.on('did-start-navigation', () => { closing = safe = false })
  ipcMain.on('updateOnClose', (event) => {
    // Sent synchronously at pagehide, after any question about losing a recording.
    safe = closing && event.senderFrame === page.mainFrame && page.getURL().startsWith('bloodline://app/')
    event.returnValue = safe
  })
  window.once('closed', () => close(safe))
}

function configure(answer, updater, url = FEED) {
  updater.autoDownload = false
  updater.autoInstallOnAppQuit = false
  updater.allowDowngrade = false
  updater.allowPrerelease = false
  updater.disableWebInstaller = true
  // This release goes to everyone. Do not send the updater's installation identifier.
  updater.requestHeaders = { 'x-user-staging-id': '' }
  updater.setFeedURL({ provider: 'generic', url })
  let offered, downloading, ready
  answer('checkUpdate', async () => {
    if (ready) return { ready }
    if (downloading) return { downloading: true }
    const result = await updater.checkForUpdates()
    offered = undefined
    if (!result?.isUpdateAvailable) return {}
    const { version, files } = result.updateInfo
    // Only the full NSIS installer for this release, with its SHA-512.
    if (files?.length !== 1 || !/^[\w. -]+\.exe$/i.test(files[0].url) || !files[0].sha512) throw Error('Incomplete release')
    offered = version
    return { version }
  })
  answer('downloadUpdate', async (version) => {
    if (!offered || version !== offered || downloading || ready) throw Error('Check for updates again')
    downloading = true
    try {
      await updater.downloadUpdate()
      ready = version
    } finally {
      downloading = false
    }
  })
  return (safe) => {
    if (ready && safe) updater.quitAndInstall(true, false)
  }
}

module.exports = { updates, configure }
