// Starts the program with an empty folder of its own and looks whether the page has what it needs. Build the site first.
// `npm run check` in this folder; without a screen `xvfb-run npm run check`; as root add `-- --no-sandbox`.
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

const folder = mkdtempSync(join(tmpdir(), 'bloodline-desktop-'))
process.env.BLOODLINE_DATA = folder
const { app, BrowserWindow, session } = require('electron')
const { MODEL } = require('./unmix.cjs')
const { serveTiny, tiny } = require('./tiny.spec.cjs')
require('./main.cjs')

const looks = {
  'is a safe place of its own': `location.origin === 'bloodline://app' && isSecureContext`,
  'knows the program': `bloodlineDesktop.ask('about').then((x) => !!x.version)`,
  'starts with copies on': `bloodlineDesktop.ask('copies', 'status').then(x => x.value.on)`,
  'does not update a development build': `bloodlineDesktop.ask('checkUpdate').then(x => x.unavailable)`,
  'gets nothing else': `bloodlineDesktop.ask('quit').then(() => false, () => true)`,
  'has no Node': `typeof require === 'undefined' && typeof process === 'undefined'`,
  'keeps files': `navigator.storage.getDirectory().then((x) => x.getFileHandle('probe', { create: true })).then((x) => typeof x.createWritable === 'function' && typeof x.move === 'function')`,
  'may stay': `navigator.storage.persist()`,
  'plays sound': `(async () => { const x = new AudioContext(); await x.audioWorklet.addModule('./worklet.js'); await x.resume(); return x.state === 'running' })()`,
  'chooses files and folders': `!!(showSaveFilePicker && showOpenFilePicker && showDirectoryPicker)`,
  'reads nothing outside the site': `fetch('/%2e%2e%2fpackage.json').then((x) => x.status === 404)`,
  'fetches a model and has it calculate': `(async () => {
    const news = []
    bloodlineDesktop.on('unmix', (x) => news.push(x.state))
    const before = await bloodlineDesktop.ask('unmixState')
    const after = await bloodlineDesktop.ask('unmixFetch', 'https://example.com/', '/tmp')
    const run = () => bloodlineDesktop.ask('unmixRun', new Float32Array(800 * 128).fill(0.25), new Float32Array(4 * 801 * 1025).fill(1))
    const good = (x) => x instanceof Float32Array && x.length === 16 * 801 * 1025 && x[0] === 2.5 && x.at(-1) === 2.5
    const first = await run()
    const stopped = run()
    await bloodlineDesktop.ask('unmixStop')
    const words = [await stopped, await bloodlineDesktop.ask('unmixRun', new Float32Array(1), '/etc/passwd')].join()
    const again = await run()
    const end = await bloodlineDesktop.ask('unmixRemove')
    return before.state === 'none' && after.state === 'ready' && after.have === after.bytes && news.includes('ready') && good(first) && words === 'stopped,broken' && good(again) && end.state === 'none'
      || JSON.stringify([before, after, news, good(first) || first, words, good(again) || again, end])
  })()`,
  'shows the app': `document.title.includes('Bloodline')`,
}

const slow = setTimeout(() => { console.error('It took more than a minute.'); app.exit(1) }, 60_000)
let failed = 0
app.whenReady().then(async () => {
  // The program asks for its own fixed files. Here these are tiny ones from this computer.
  const { contents, files } = tiny()
  const { address } = await serveTiny(contents)
  Object.assign(MODEL, { address, files })
  while (!BrowserWindow.getAllWindows()[0]) await new Promise((done) => setTimeout(done, 50))
  const window = BrowserWindow.getAllWindows()[0]
  if (window.webContents.isLoading()) await new Promise((done) => window.webContents.once('did-finish-load', done))
  for (const [name, code] of Object.entries(looks)) {
    const good = await window.webContents.executeJavaScript(code, true).catch((error) => String(error))
    if (good !== true) failed++
    console.log(good === true ? 'ok  ' : 'FAIL', name, good === true ? '' : good)
  }
  const title = new Promise(done => session.defaultSession.once('will-download', (event, item) => {
    event.preventDefault()
    done(item.getSaveDialogOptions().title)
  }))
  await window.webContents.executeJavaScript(`Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob(['x'])), download: 'My song.wav' }).click()`, true)
  const named = await title
  if (named !== 'My song.wav') failed++
  console.log(named === 'My song.wav' ? 'ok  ' : 'FAIL', 'asks by its name where to save an export', named)
  // Closing it like a person does also ends the program.
  window.close()
})
app.on('will-quit', () => {
  clearTimeout(slow)
  rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
  console.log(failed ? `${failed} failed` : 'closed; all is well')
  if (failed) process.exitCode = 1
})
