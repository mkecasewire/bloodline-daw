// Run in desktop/ with electron offline.cjs. Catch Chromium's own requests as well as the site's.
const { app, BrowserWindow, netLog } = require('electron')
const { mkdtempSync, readFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { setTimeout: wait } = require('node:timers/promises')
const folder = mkdtempSync(join(tmpdir(), 'bloodline-offline-'))
const file = join(folder, 'network.json')
process.env.BLOODLINE_DATA = folder

async function check() {
  await app.whenReady()
  await netLog.startLogging(file)
  await wait(60000)
  await netLog.stopLogging()
  const { constants, events } = JSON.parse(readFileSync(file, 'utf8'))
  const starts = events.filter(e => e.type === constants.logEventTypes.URL_REQUEST_START_JOB)
  const remote = new Set()
  for (const { params } of starts) {
    if (!/^(?:https?|wss?):/.test(params?.url)) continue
    const { hostname } = new URL(params.url)
    if (!['localhost', '127.0.0.1', '[::1]'].includes(hostname)) remote.add(hostname)
  }
  const window = BrowserWindow.getAllWindows()[0]
  const page = window?.webContents
  const ready = window?.getTitle().endsWith('— Bloodline') && await page.executeJavaScript("location.origin === 'bloodline://app' && !document.getElementById('opening') && !!document.querySelector('canvas')")
  console.log('Editor opened:', ready, 'Requests:', starts.length, 'Remote hosts:', [...remote])
  if (!ready) console.error(await page?.executeJavaScript('document.body.innerText.slice(0, 300)'))
  app.exit(ready && events.length && !remote.size ? 0 : 1)
}
app.on('quit', () => rmSync(folder, { recursive: true, force: true, maxRetries: 3 }))
check().catch(error => { console.error(error); app.exit(1) })
require('./main.cjs')
