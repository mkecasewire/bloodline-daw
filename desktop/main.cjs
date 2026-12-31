// The program that shows Bloodline in a window of its own. See docs/design/desktop.md.
const { app, BrowserWindow, dialog, ipcMain, net, protocol, session, shell } = require('electron')
const { existsSync } = require('node:fs')
const { join, resolve, sep } = require('node:path')
const { pathToFileURL } = require('node:url')

const ORIGIN = 'bloodline://app'
// Packed, the site lies beside the program. Otherwise it is the build of this checkout.
const SITE = app.isPackaged ? join(process.resourcesPath, 'site') : resolve(__dirname, '../dist')
// What our own page may ask for. Nobody else's page is ever shown.
const ALLOWED = new Set(['media', 'midi', 'midiSysex', 'speaker-selection', 'persistent-storage', 'fileSystem', 'fullscreen', 'clipboard-sanitized-write', 'clipboard-read', 'screen-wake-lock'])

// Songs are large: they belong in the local folder of the user and not in the one that some networks copy at every sign-in.
if (process.env.BLOODLINE_DATA) app.setPath('userData', resolve(process.env.BLOODLINE_DATA))
else if (process.platform === 'win32' && process.env.LOCALAPPDATA) app.setPath('userData', join(process.env.LOCALAPPDATA, 'Bloodline', 'data'))

protocol.registerSchemesAsPrivileged([{ scheme: 'bloodline', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } }])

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
  window = new BrowserWindow({
    width: 1440, height: 900, minWidth: 800, minHeight: 500, show: false, backgroundColor: '#c8c9ca', autoHideMenuBar: true,
    // The song plays on while the window is hidden.
    webPreferences: { preload: join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, backgroundThrottling: false, spellcheck: false },
  })
  window.once('ready-to-show', () => window.show())
  window.on('closed', () => { window = undefined })
  const page = window.webContents
  // The page saves when it is about to close, and objects while something would be lost.
  let asked = 0
  page.on('will-prevent-unload', (event) => {
    if (!asked++) return void setTimeout(() => window?.close(), 1000)
    const quit = dialog.showMessageBoxSync(window, { type: 'question', message: 'Bloodline is still recording or saving. Close it anyway?', detail: 'What is not saved yet would be lost.', buttons: ['Close anyway', 'Go back'], defaultId: 1, cancelId: 1, noLink: true }) === 0
    if (quit) event.preventDefault()
    else asked = 0
  })
  page.on('will-navigate', (event) => { if (!ours(event.url)) event.preventDefault() })
  page.setWindowOpenHandler(({ url }) => {
    if (ours(url)) return { action: 'allow' }
    if (/^https:\/\//.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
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
    protocol.handle('bloodline', require('./companion.cjs')(app, answer, serve, () => window?.webContents))
    const { defaultSession } = session
    defaultSession.setPermissionRequestHandler((page, name, done) => done(ours(page?.getURL()) && ALLOWED.has(name)))
    defaultSession.setPermissionCheckHandler((page, name, origin) => ours(origin.replace(/\/$/, '')) && ALLOWED.has(name))
    answer('about', () => ({ version: app.getVersion(), system: process.platform }))
    require('./downloads.cjs')(answer, app.getPath('downloads'))
    answer('copies', require('./copies.cjs').createCopies({ app, dialog, shell }))
    open()
    require('./updates.cjs').updates(answer, app, window, ipcMain)
  })
}
