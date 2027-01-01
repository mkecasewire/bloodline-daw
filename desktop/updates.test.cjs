const assert = require('node:assert/strict')
const { test } = require('node:test')
const { createServer, request } = require('node:http')
const { EventEmitter, once } = require('node:events')
const { createHash } = require('node:crypto')
const { mkdtempSync, rmSync, readFileSync, readdirSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { NsisUpdater, AppImageUpdater, DebUpdater, MacUpdater } = require('electron-updater')
const { ElectronHttpExecutor } = require('electron-updater/out/electronHttpExecutor')
const { configure, packageKind } = require('./updates.cjs')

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

test('Linux reads only latest-linux.yml, verifies the AppImage and leaves Debian installation to the user', { skip: process.platform !== 'linux' }, async t => {
  const folder = mkdtempSync(join(tmpdir(), 'bloodline-linux-'))
  const previous = process.env.APPIMAGE
  t.after(() => {
    if (previous === undefined) delete process.env.APPIMAGE
    else process.env.APPIMAGE = previous
    rmSync(folder, { recursive: true, force: true })
  })
  const current = join(folder, 'My Music.AppImage')
  const file = 'Bloodline-0.1.1-x86_64.AppImage'
  const version = '0.1.1'
  // AppImageUpdater runs the replacement once with APPIMAGE_EXIT_AFTER_INSTALL. The fixture only exits.
  const image = Buffer.from('#!/bin/sh\nexit 0\n')
  const sha512 = createHash('sha512').update(image).digest('base64')
  writeFileSync(current, 'previous version')
  process.env.APPIMAGE = current
  assert.equal(packageKind(false, 'linux', folder), null)
  assert.equal(packageKind(true, 'linux', folder), 'image')
  assert.equal(packageKind(true, 'linux', folder, ''), null)
  writeFileSync(join(folder, 'package-type'), 'deb\n')
  assert.equal(packageKind(true, 'linux', folder), 'deb')

  let damaged = true, listed = [file]
  let free = 1e9
  const requests = [], pages = []
  const server = createServer((req, res) => {
    const path = req.url.split('?')[0]
    requests.push(path)
    if (path === '/latest-linux.yml') res.end(JSON.stringify({ version, files: listed.map(url => ({ url, sha512, size: image.length })) }))
    else if (path === '/' + file) res.end(damaged ? 'broken' : image)
    else res.writeHead(404).end()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const feed = `http://127.0.0.1:${server.address().port}/`
  function connect(kind, Type) {
    const updater = new Type(null, {
      version: '0.1.0', isPackaged: true, whenReady: async () => {},
      userDataPath: folder, baseCachePath: folder, appUpdateConfigPath: join(__dirname, 'package.json'),
    })
    updater.logger = null
    updater.disableDifferentialDownload = true
    updater.httpExecutor = new ElectronHttpExecutor()
    updater.httpExecutor.createRequest = (opts, callback) => request({ ...opts, agent: false }, callback)
    // No Electron process to quit. Use the actual file replacement on the temporary image.
    updater.quitAndInstall = () => {
      assert.equal(kind, 'image')
      const room = free
      assert.equal(updater.install(true, false), room > 1e8)
      updater.quitAndInstallCalled = false // As the real one does after a refusal.
    }
    const handlers = {}
    handlers.close = configure((key, work) => { handlers[key] = work }, updater, feed, kind, url => pages.push(url), path => {
      assert.equal(path, folder)
      return { bavail: free / 1000, bsize: 1000 }
    })
    return handlers
  }
  const deb = connect('deb', DebUpdater)
  assert.deepEqual(await deb.checkUpdate(), { version, page: 'deb' })
  assert.deepEqual(pages, [])
  await deb.downloadUpdate(version)
  deb.close(true)
  const app = connect('image', AppImageUpdater)
  process.env.APPIMAGE = join(folder, 'missing.AppImage')
  assert.deepEqual(await app.checkUpdate(), { version, page: 'readOnly' })
  await app.downloadUpdate(version)
  assert.deepEqual(pages, Array(2).fill('https://github.com/mkecasewire/bloodline-daw/releases/tag/app'))
  assert.deepEqual(requests, ['/latest-linux.yml', '/latest-linux.yml'])
  process.env.APPIMAGE = current
  for (listed of [['Setup.exe'], [file, 'extra.deb'], ['other.AppImage']]) await assert.rejects(app.checkUpdate(), /release|Unexpected/)
  listed = [file]
  assert.deepEqual(await app.checkUpdate(), { version })
  assert.ok(requests.every(path => path === '/latest-linux.yml'))
  await assert.rejects(app.downloadUpdate(version), /checksum|sha512/i)
  app.close(true)
  assert.equal(readFileSync(current, 'utf8'), 'previous version')
  damaged = false
  // Too little room: nothing is loaded, and the page gets the megabytes that it needs.
  free = 1e6
  assert.deepEqual(await app.checkUpdate(), { version, full: 34 })
  const loads = requests.length
  assert.deepEqual(await app.downloadUpdate(version), { full: 34 })
  assert.equal(requests.length, loads)
  free = 1e9
  await app.downloadUpdate(version)
  // The disk fills up after the download. The library itself is asked to install, and the old file stays.
  free = 1e6
  const before = readdirSync(folder)
  app.close(true)
  assert.equal(readFileSync(current, 'utf8'), 'previous version')
  assert.deepEqual(readdirSync(folder), before)
  assert.deepEqual(await app.checkUpdate(), { version, full: 34 })
  assert.deepEqual(await app.downloadUpdate(version), { full: 34 })
  free = 1e9
  assert.deepEqual(await app.checkUpdate(), { ready: version })
  app.close(false)
  assert.equal(readFileSync(current, 'utf8'), 'previous version')
  app.close(true)
  assert.deepEqual(readFileSync(current), image)
})

test('a Mac reads only latest-mac.yml, offers a newer version alone and opens nothing but the release page', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'bloodline-mac-'))
  // The updater for the Mac listens to the one in Electron, which a test in Node lacks.
  const electron = require.resolve('electron'), before = require.cache[electron]
  require.cache[electron] = { id: electron, loaded: true, exports: { autoUpdater: new EventEmitter() } }
  t.after(() => {
    if (before) require.cache[electron] = before
    else delete require.cache[electron]
    rmSync(folder, { recursive: true, force: true })
  })
  assert.equal(packageKind(true, 'darwin', folder), 'mac')
  assert.equal(packageKind(false, 'darwin', folder), null)

  const sha512 = createHash('sha512').update('disk image').digest('base64')
  const manifest = (version, urls = [`Bloodline-${version}-mac.dmg`], sum = sha512) =>
    JSON.stringify({ version, files: urls.map(url => ({ url, sha512: sum })) })
  let served
  const requests = [], pages = []
  const server = createServer((req, res) => {
    requests.push(req.url.split('?')[0])
    if (served === undefined) res.writeHead(404).end()
    else res.end(served)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const updater = new MacUpdater(null, {
    version: '0.1.1', isPackaged: true, whenReady: async () => {},
    userDataPath: folder, baseCachePath: folder, appUpdateConfigPath: join(__dirname, 'package.json'),
  })
  updater.logger = null
  updater._testOnlyOptions = { platform: 'darwin' }
  updater.httpExecutor = new ElectronHttpExecutor()
  updater.httpExecutor.createRequest = (opts, callback) => request({ ...opts, agent: false }, callback)
  updater.downloadUpdate = updater.quitAndInstall = () => assert.fail('the program replaces nothing on a Mac')
  const handlers = {}
  const close = configure((key, work) => { handlers[key] = work }, updater, `http://127.0.0.1:${server.address().port}/`, 'mac', url => pages.push(url))

  assert.deepEqual(await handlers.checkUpdate(), { unpublished: true })
  for (const version of ['0.1.0', '0.1.1']) {
    served = manifest(version)
    assert.deepEqual(await handlers.checkUpdate(), {})
  }
  const dmg = 'Bloodline-0.1.2-mac.dmg'
  for (served of [
    '', '<html>', '{', manifest('new'), manifest('0.1.2', []), manifest('0.1.2', [dmg], ''), manifest('0.1.2', [dmg, dmg]),
    ...['Bloodline-0.1.1-mac.dmg', 'https://example.com/' + dmg, '../' + dmg, 'Bloodline-0.1.2-mac.zip', 'Bloodline-Setup-0.1.2.exe', 'Bloodline-0.1.2-x86_64.AppImage'].map(url => manifest('0.1.2', [url])),
  ]) await assert.rejects(handlers.checkUpdate(), undefined, served)
  await assert.rejects(handlers.downloadUpdate('0.1.2'), /again/)

  served = manifest('0.1.2')
  assert.deepEqual(await handlers.checkUpdate(), { version: '0.1.2', page: 'mac' })
  assert.deepEqual(pages, [])
  await assert.rejects(handlers.downloadUpdate('https://example.com/'), /again/)
  assert.deepEqual(await handlers.downloadUpdate('0.1.2'), { page: 'mac' })
  close(true)
  assert.deepEqual(pages, ['https://github.com/mkecasewire/bloodline-daw/releases/tag/app'])
  assert.ok(requests.every(path => path === '/latest-mac.yml'))
})
