// The program that shows Bloodline in a window of its own. See docs/design/desktop.md.
const { app, BrowserWindow, dialog, ipcMain, net, protocol, session, shell } = require('electron')
const { install } = require('./window.cjs')
const { existsSync } = require('node:fs')
const { join, resolve, sep } = require('node:path')
const { pathToFileURL } = require('node:url')

const linux = process.platform === 'linux' && require('./linux.cjs')
if (linux && linux.startOnX11()) process.exit()
const mac = process.platform === 'darwin' && require('./mac.cjs')
const ORIGIN = 'bloodline://app'
// Packed, the site lies beside the program. Otherwise it is the build of this checkout.
const SITE = app.isPackaged ? join(process.resourcesPath, 'site') : resolve(__dirname, '../dist')
// What our own page may ask for. Nobody else's page is ever shown.
const ALLOWED = new Set(['media', 'midi', 'midiSysex', 'speaker-selection', 'persistent-storage', 'fileSystem', 'fullscreen', 'clipboard-sanitized-write', 'clipboard-read', 'screen-wake-lock'])

// Songs are large: they belong in the local folder of the user and not in the one that some networks copy at every sign-in.
if (process.env.BLOODLINE_DATA) app.setPath('userData', resolve(process.env.BLOODLINE_DATA))
else if (process.platform === 'win32' && process.env.LOCALAPPDATA) app.setPath('userData', join(process.env.LOCALAPPDATA, 'Bloodline', 'data'))

if (linux) linux.prepare(app, process.env)

protocol.registerSchemesAsPrivileged([{ scheme: 'bloodline', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } }])

// Setting spellcheck on the window alone still lets the session fetch a dictionary from Google.
app.on('session-created', current => {
  current.setSpellCheckerEnabled(false)
  current.setSpellCheckerLanguages([])
  current.setSpellCheckerDictionaryDownloadURL(ORIGIN + '/dictionaries/')
})

let window, serveOpened
const ours = (url) => url === ORIGIN || url?.startsWith(`${ORIGIN}/`)
const refused = () => new Response('Not found', { status: 404 })

/** A file of the site, and nothing outside it. */
async function serve(request) {
  const { host, pathname } = new URL(request.url)
  if (host === 'app' && pathname.startsWith('/open/')) return serveOpened(request)
  let file
  try { file = resolve(SITE, `.${pathname === '/' ? '/index.html' : decodeURIComponent(pathname)}`) } catch { return refused() }
  if (host !== 'app' || !file.startsWith(SITE + sep) || !existsSync(file)) return refused()
  return net.fetch(pathToFileURL(file).href)
}

/** Handles `bloodlineDesktop.ask(name, …)`, for our own page alone. */
function answer(name, work) {
  ipcMain.handle(name, (event, ...args) => {
    if (!ours(event.senderFrame?.url)) throw Error('Not allowed')
    return work(...args)
  })
}

function open() {
  window = install(require('electron'), answer, bounds => new BrowserWindow({
    ...bounds, show: false, backgroundColor: '#c8c9ca', autoHideMenuBar: true,
    // The song plays on while the window is hidden.
    webPreferences: { preload: join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, backgroundThrottling: false, spellcheck: false, devTools: false },
  }))
  if (mac) mac.behave(require('electron'), window, serveOpened.add)
  window.once('ready-to-show', () => {
    window.show()
    if (linux && app.isPackaged && !process.env.BLOODLINE_DATA) linux.startupNotice(app, window, dialog)
  })
  window.on('closed', () => { window = undefined })
  const page = window.webContents
  page.on('will-navigate', (event) => { if (!ours(event.url)) event.preventDefault() })
  page.setWindowOpenHandler(({ url }) => {
    if (ours(url)) return { action: 'allow' }
    if (/^https:\/\//.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  protocol.handle('bloodline', require('./companion.cjs')(app, answer, serve, () => window?.webContents))
  window.loadURL(`${ORIGIN}/`)
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  serveOpened = require('./files.cjs')(app, answer, () => window?.webContents)
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore()
    window?.focus()
  })
  app.on('window-all-closed', () => app.quit())
  app.whenReady().then(() => {
    // Not while a file waits: the moved program would not get it.
    if (mac && !serveOpened.waiting() && mac.moveIn(require('electron'))) return
    const { defaultSession } = session
    // The page waits for the main program's answer before opening the audio helper.
    // A Chromium permission check may read the answer, but must never ask again.
    if (mac) answer('microphone', () => mac.mayRecord(require('electron'), window))
    const micGranted = () => require('electron').systemPreferences.getMediaAccessStatus('microphone') === 'granted'
    defaultSession.setPermissionRequestHandler((page, name, done, details) => {
      const allowed = ours(page?.getURL()) && ALLOWED.has(name)
      done(allowed && (!mac || name !== 'media' || !details.mediaTypes?.includes('audio') || micGranted()))
    })
    defaultSession.setPermissionCheckHandler((page, name, origin, details) =>
      ours(origin.replace(/\/$/, '')) && ALLOWED.has(name) &&
      (!mac || name !== 'media' || details?.mediaType !== 'audio' || micGranted()))
    answer('about', () => ({ version: app.getVersion(), system: process.platform, packaged: app.isPackaged,
      missing: linux ? linux.missing(app, process.env) : [] }))
    // Otherwise the window that asks where to save has the address of the data as its title.
    defaultSession.on('will-download', (_, item) => item.setSaveDialogOptions({ title: item.getFilename() }))
    require('./unmix.cjs').unmix(app, answer, () => window?.webContents)
    require('./downloads.cjs')(answer, app.getPath('downloads'))
    const folders = linux ? {
      dialog: {
        showOpenDialog: options => dialog.showOpenDialog(window, options),
        showMessageBox: options => dialog.showMessageBox(window, options),
      },
      shell: { showItemInFolder: file => linux.reveal(file, shell) },
    } : { dialog, shell }
    answer('copies', require('./copies.cjs').createCopies({ app, ...folders }))
    open()
    require('./updates.cjs').updates(answer, app, window, ipcMain)
  })
}
