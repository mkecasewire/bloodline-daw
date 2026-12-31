// The release is fixed here. The page can neither choose a server nor start an installer.
const { accessSync, constants, existsSync, lstatSync, readFileSync } = require('node:fs')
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

function configure(answer, updater, url = FEED, kind = 'windows', openPage) {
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
  let offered, page, downloading, ready
  answer('checkUpdate', async () => {
    if (ready) return { ready }
    if (downloading) return { downloading: true }
    const result = await updater.checkForUpdates()
    offered = undefined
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
    page = pageOnly()
    return page ? { version, page } : { version }
  })
  answer('downloadUpdate', async (version) => {
    if (!offered || version !== offered || downloading || ready) throw Error('Check for updates again')
    const reason = page || pageOnly()
    if (reason) {
      await openPage(RELEASE)
      return { page: reason }
    }
    downloading = true
    try {
      await updater.downloadUpdate()
      ready = version
    } finally {
      downloading = false
    }
  })
  return (safe) => {
    if (ready && safe && !pageOnly()) updater.quitAndInstall(true, false)
  }
}

module.exports = { updates, configure, packageKind }
