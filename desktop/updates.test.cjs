const assert = require('node:assert/strict')
const { test } = require('node:test')
const { createServer, request } = require('node:http')
const { once } = require('node:events')
const { createHash } = require('node:crypto')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { NsisUpdater } = require('electron-updater')
const { ElectronHttpExecutor } = require('electron-updater/out/electronHttpExecutor')
const { configure } = require('./updates.cjs')

test('offer a newer Windows release, verify the file after consent and wait for a quiet close', async t => {
  const { safeForUpdate } = await import('../web/desktop.js')
  const folder = mkdtempSync(join(tmpdir(), 'bloodline-update-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const installer = Buffer.from('a pretend NSIS installer')
  const sha512 = createHash('sha512').update(installer).digest('base64')
  const requests = []
  let version = '0.1.1', damaged = true
  const server = createServer((req, res) => {
    const path = req.url.split('?')[0]
    requests.push(path)
    assert.ok(!req.headers['x-user-staging-id'])
    if (path === '/latest.yml') res.end(`version: ${version}\nfiles:\n  - url: Setup.exe\n    sha512: ${sha512}\n`)
    else if (path === '/Setup.exe') res.end(damaged ? 'damaged' : installer)
    else res.writeHead(404).end()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  // Use the real provider, YAML parser, Windows downloader and checksum stream, substituting only the transport and installation.
  const updater = new NsisUpdater(null, {
    version: '0.1.0', isPackaged: true, whenReady: async () => {},
    userDataPath: folder, baseCachePath: folder, appUpdateConfigPath: join(__dirname, 'package.json'),
  })
  updater.logger = null
  updater._testOnlyOptions = { platform: 'win32' }
  updater.disableDifferentialDownload = true
  updater.httpExecutor = new ElectronHttpExecutor()
  updater.httpExecutor.createRequest = (options, callback) => request(options, callback)
  let installed = 0
  updater.quitAndInstall = () => installed++
  const handlers = {}
  const close = configure((name, work) => { handlers[name] = work }, updater, `http://127.0.0.1:${server.address().port}/`)
  assert.deepEqual(await handlers.checkUpdate(), { version })
  assert.deepEqual(requests, ['/latest.yml'])
  await assert.rejects(handlers.downloadUpdate(version), /checksum|sha512/i)
  close(true)
  assert.equal(installed, 0)
  version = '0.0.9'
  assert.deepEqual(await handlers.checkUpdate(), {})
  version = '0.1.1'
  damaged = false
  await handlers.checkUpdate()
  await handlers.downloadUpdate(version)
  assert.equal(updater.autoInstallOnAppQuit, false)
  for (const activity of [{ recording: true }, { exporting: true }, { saving: true }, { idle: false }]) {
    close(safeForUpdate({ idle: true, ...activity }))
    assert.equal(installed, 0)
  }
  close(safeForUpdate({ idle: true }))
  assert.equal(installed, 1)
})
