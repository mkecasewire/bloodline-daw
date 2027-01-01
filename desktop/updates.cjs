// The release is fixed here. The page can neither choose a server nor start an installer.
const { accessSync, constants, existsSync, lstatSync, readFileSync, statfsSync, statSync } = require('node:fs')
const { dirname, isAbsolute, join } = require('node:path')
const RELEASE = 'https://github.com/mkecasewire/bloodline-daw/releases/tag/app'
const FEED = 'https://github.com/mkecasewire/bloodline-daw/releases/download/app/'

function packageKind(packaged, platform = process.platform, resources = process.resourcesPath, image = process.env.APPIMAGE) {
  if (!packaged) return null
  if (platform === 'win32') return 'windows'
  if (platform === 'darwin') return 'mac'
  if (platform !== 'linux') return null
  const type = join(resources, 'package-type')
  if (existsSync(type) && readFileSync(type, 'utf8').trim() === 'deb') return 'deb'
  return image && isAbsolute(image) ? 'image' : null
}

// electron-updater needs permission both to change the image and to replace it in its folder.
function writable() {
  try {
    const image = process.env.APPIMAGE
    if (!isAbsolute(image) || !lstatSync(image).isFile()) return false
    accessSync(image, constants.W_OK)
    accessSync(dirname(image), constants.W_OK | constants.X_OK)
    return true
  } catch { return false }
}

// What has to stay free beside the new AppImage.
const SPARE = 32 * 1024 * 1024

/** The megabytes that must be free in the folder of the AppImage for a new one of this size, or 0 if they are. */
function lacking(size, room) {
  const { bavail, bsize } = room(dirname(process.env.APPIMAGE))
  const needed = size + SPARE
  return bavail * bsize >= needed ? 0 : Math.ceil(needed / 1e6)
}

// electron-updater deletes the old AppImage and only then moves the new one there. A full disk leaves a broken half of it.
// Every way to install comes through doInstall, also the one on quitting. So the last look is here, right before it.
function keepOld(updater, room) {
  const install = updater.doInstall.bind(updater)
  updater.doInstall = options => {
    try {
      // This also throws if something cleared the download away in the meantime.
      const full = lacking(statSync(updater.installerPath).size, room)
      if (!full) return install(options)
      console.warn(`The update was not installed. It needs ${full} MB free beside the program.`)
    } catch (error) { console.warn('The update was not installed:', error.message) }
    return false
  }
}

function updates(answer, app, window, ipcMain) {
  const kind = packageKind(app.isPackaged)
  if (!kind) {
    ipcMain.on('updateOnClose', event => { event.returnValue = false })
    answer('checkUpdate', () => ({ unavailable: true }))
    return
  }
  const { AppImageUpdater, DebUpdater, MacUpdater, NsisUpdater } = require('electron-updater')
  const autoUpdater = kind === 'image' ? new AppImageUpdater() : kind === 'deb' ? new DebUpdater() : kind === 'mac' ? new MacUpdater() : new NsisUpdater()
  // Older unsigned packages lack the builder's app-update.yml. Their package.json supplies the cache name.
  if (!existsSync(join(process.resourcesPath, 'app-update.yml'))) {
    autoUpdater.updateConfigPath = join(__dirname, 'package.json')
  }
  const close = configure(answer, autoUpdater, FEED, kind, url => require('electron').shell.openExternal(url))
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

function configure(answer, updater, url = FEED, kind = 'windows', openPage, room = statfsSync) {
  if (kind === 'image') keepOld(updater, room)
  updater.autoDownload = false
  updater.autoInstallOnAppQuit = false
  updater.allowDowngrade = false
  updater.allowPrerelease = false
  updater.disableWebInstaller = true
  // This release goes to everyone. Do not send the updater's installation identifier.
  updater.requestHeaders = { 'x-user-staging-id': '' }
  updater.setFeedURL({ provider: 'generic', url })
  // On a Mac the updater replaces only a program that a known maker signed. Until then a person does it.
  const pageOnly = () => kind === 'deb' || kind === 'mac' ? kind : kind === 'image' && !writable() ? 'readOnly' : null
  const full = () => kind === 'image' ? lacking(size, room) : 0
  let offered, page, downloading, ready, size = 0
  answer('checkUpdate', async () => {
    if (ready) return full() ? { version: ready, full: full() } : { ready }
    if (downloading) return { downloading: true }
    offered = undefined
    let result
    try {
      result = await updater.checkForUpdates()
    } catch (error) {
      // A missing channel manifest means there is no published build for this platform yet.
      if (error.code === 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND' || error.statusCode === 404) return { unpublished: true }
      throw error
    }
    if (!result?.isUpdateAvailable) return {}
    const { version, files } = result.updateInfo
    // Both Linux packages read latest-linux.yml. Only the AppImage belongs in that manifest,
    // and only the one .dmg in latest-mac.yml.
    const file = Array.isArray(files) && files.length === 1 && files[0]
    if (!file || !/^[A-Za-z0-9+/]{86}==$/.test(file.sha512)) throw Error('Incomplete release')
    const expected = kind === 'windows' ? /^[\w. -]+\.exe$/i.test(file.url)
      : /^\d+\.\d+\.\d+$/.test(version) && file.url === `Bloodline-${version}-${kind === 'mac' ? 'mac.dmg' : 'x86_64.AppImage'}`
    if (!expected) throw Error('Unexpected update file')
    offered = version
    size = Number.isSafeInteger(file.size) && file.size > 0 ? file.size : 0
    page = pageOnly()
    if (page) return { version, page }
    return full() ? { version, full: full() } : { version }
  })
  answer('downloadUpdate', async (version) => {
    if (!offered || version !== offered || downloading) throw Error('Check for updates again')
    const reason = page || pageOnly()
    if (reason) {
      await openPage(RELEASE)
      return { page: reason }
    }
    if (!ready) {
      if (full()) return { full: full() }
      downloading = true
      try {
        const [file] = await updater.downloadUpdate()
        if (kind === 'image') size = statSync(file).size
        ready = version
      } finally {
        downloading = false
      }
    }
    if (full()) return { full: full() }
  })
  return (safe) => {
    if (ready && safe && !pageOnly()) updater.quitAndInstall(true, false)
  }
}

module.exports = { updates, configure, packageKind }
