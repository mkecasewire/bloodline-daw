// One production worker in a fresh Chrome profile. Run with node tools/offline_visit.mjs [dist].
// The development server deliberately turns offline use off, so serve the published files here.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { open } from './browser.mjs'

const folder = process.argv[2] ?? 'dist'
const worker = readFileSync(join(folder, 'sw.js'), 'utf8')
const build = JSON.parse(worker.split('\n')[0].slice('const build = '.length))
const files = new Map(Object.keys(build.files).map(file => [file, readFileSync(join(folder, decodeURIComponent(file)))]))
const types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.wasm': 'application/wasm' }
const hash = bytes => createHash('sha256').update(bytes)
// Files that the server does not have for now, and those of which it sends only half before the connection ends.
const missing = new Set(['main.js'])
const cut = new Set()
let offline = false
let script = worker
let editorBytes = 0
let revalidated = 0
const server = createServer((request, response) => {
  if (offline) return request.socket.destroy()
  const file = request.url.slice(1) || 'index.html'
  const body = file === 'sw.js' ? script : files.get(file)
  if (!body || missing.has(file)) return response.writeHead(503).end()
  const etag = '"' + hash(body).digest('hex') + '"'
  response.setHeader('ETag', etag)
  response.setHeader('Cache-Control', 'no-cache')
  if (request.headers['if-none-match'] === etag && !cut.has(file)) {
    if (file === 'app.wasm') revalidated++
    return response.writeHead(304).end()
  }
  if (file === 'app.wasm') editorBytes += body.length
  response.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Content-Length': body.length })
  if (cut.delete(file)) return response.write(body.subarray(0, body.length / 2), () => setTimeout(() => request.socket.destroy(), 500))
  response.end(body)
})

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
let page
try {
  page = await open(`http://127.0.0.1:${server.address().port}/`)
  async function until(expression) {
    for (const end = Date.now() + 30000; Date.now() < end; await delay(100)) {
      try {
        if (await page.run(expression)) return
      } catch (error) {
        if (!/navigated or closed|context was destroyed/i.test(error.message)) throw error
      }
    }
    throw Error(`Timed out waiting for ${expression}. ${page.log.slice(-4).join('\n')}`)
  }
  const command = async (words, name) => {
    await page.press('k', 2)
    await until(`document.querySelector('#access-overlay input')`)
    await page.type(words)
    await until(`document.querySelector('#access-overlay button[aria-label="${name}"]')`)
    await page.run(`document.querySelector('#access-overlay button[aria-label="${name}"]').click()`)
  }
  // The editor takes the keyboard when the song is there, which is later than its first buttons.
  const ready = `!window.beforeReload && document.activeElement?.id === 'surface'`
  const button = (name) => `[...document.querySelectorAll('#access button, #access-overlay button')].find(x => (x.ariaLabel || x.textContent) === ${JSON.stringify(name)})`
  const click = async (name) => {
    await until(`!!${button(name)}`)
    await page.run(`${button(name)}.click()`)
  }
  /** Runs `work` and answers with the first bytes of the file that it downloads, and its length. */
  async function download(work) {
    const count = page.downloads.length
    await work()
    for (const end = Date.now() + 60000; !page.downloads[count]; await delay(100)) if (Date.now() > end) throw Error('No download came. ' + page.log.slice(-4).join('\n'))
    const bytes = readFileSync(join(page.profile, page.downloads[count]))
    return [bytes.toString('latin1', 0, 4), bytes.length]
  }
  const openCredits = () => command('Credits', 'Credits: who wrote, played and sang…')
  await until(`document.querySelector('#error:not([hidden])')?.textContent.includes('Reload') && !document.querySelector('#opening')`)
  missing.clear()
  // Now the connection ends while the app comes.
  cut.add('app.wasm')
  const again = `[...document.querySelectorAll('#error button')].find(x => x.textContent === 'Reload')`
  await page.run(`${again}.click()`)
  await until(`document.querySelector('#opening-amount')?.textContent.includes('% of ')`)
  await until(`document.querySelector('#error')?.textContent.includes('the connection was lost') && !!${again}`)
  console.log('A first visit that is cut off says so and offers to reload.')
  editorBytes = 0
  revalidated = 0
  await page.run(`${again}.click()`)
  await until(`navigator.serviceWorker.controller && document.querySelector('#access button')`)
  const cached = await page.run(`(async () => (await (await caches.open((await caches.keys())[0])).keys()).map(r => new URL(r.url).pathname.slice(1)))()`)
  assert.deepEqual(cached.sort(), [...files.keys()].filter((file) => !(build.late ?? []).includes(file)).sort())
  console.log(`Installed ${cached.length} files. Editor after retry: ${editorBytes} bytes, ${revalidated} unchanged responses.`)

  // The build finds the scripts by reading them. One that it missed would be asked for late, or come from another version.
  const front = files.get('index.html').toString()
  const announced = [...front.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map(([, file]) => file)
  const later = Object.keys(JSON.parse(front.match(/<script type="importmap">(.*?)<\/script>/)[1]).integrity).map(file => file.slice(2))
  const loaded = await page.run(`performance.getEntriesByType('resource').map(x => new URL(x.name).pathname.slice(1)).filter(x => x.endsWith('.js'))`)
  assert.deepEqual(loaded.filter(file => !['main.js', 'sw.js', ...announced, ...later].includes(file)), [])
  assert.ok(!loaded.includes('credits.js'))
  console.log(`${announced.length + 1} scripts are announced, ${later.length} come when they are used.`)

  // Drop all network connections. Open the guide for the first time and import a deferred tool.
  offline = true
  await page.run('window.beforeReload = true')
  await page.reload()
  await until(ready)
  await command('Guide', 'Guide')
  await until(`document.querySelector('#guide:not([hidden]) #guide-README:not([hidden])')`)
  assert.equal(await page.run(`import('./mixes.js').then(m => typeof m.runMixJob)`), 'function')
  await page.run(`document.querySelector('#guide-close').click()`)
  await openCredits()
  await until(`document.querySelector('#credits-panel[open]')`)
  console.log('Reloaded offline and opened the guide, a deferred module and a panel that loads late.')

  // Play, save and export without a network.
  await page.run(`document.querySelector('#credits-panel').close()`)
  await click('Load the demo song')
  await until(`!!${button('Drums menu')}`)
  await click('Play (Space)')
  await until(`!${button('Go to position')}.getAttribute('aria-description').startsWith('1.')`)
  await click('Pause (Space)')
  await page.allowDownloads(page.profile)
  const [song] = await download(() => page.press('s', 2))
  assert.equal(song, 'PK\x03\x04')
  const [wave, length] = await download(async () => { for (const name of ['Export…', 'Export']) await click(name) })
  assert.equal(wave, 'RIFF')
  assert.ok(length > 1e6)
  console.log('Without a network the demo song was made, played, saved and exported.')

  // Publish a new page without changing the files on disk. Its worker must wait for Reload.
  offline = false
  const next = files.get('index.html').toString().replace('<title>Bloodline</title>', '<title>Updated Bloodline</title>')
  files.set('index.html', Buffer.from(next))
  build.files['index.html'] = 'sha256-' + hash(next).digest('base64')
  build.version = hash(JSON.stringify(build.files)).digest('hex')
  script = 'const build = ' + JSON.stringify(build) + worker.slice(worker.indexOf('\n'))
  await page.run('navigator.serviceWorker.getRegistration().then(r => r.update()).then(() => true)')
  await until(`document.querySelector('#notice button:not([hidden])')?.textContent === 'Reload'`)
  assert.equal(await page.run('document.title'), 'Bloodline')
  await page.run(`document.querySelector('#notice button:not([hidden])').click()`)
  await until(`document.title === 'Updated Bloodline' && document.querySelector('#access button')`)
  assert.equal(await page.run('caches.keys().then(keys => keys.length)'), 1)
  console.log('The update waited for Reload, then replaced the old cache.')

  // Without the worker, a panel of a newer version must not get into a page that is open.
  await page.send('Network.enable')
  await page.send('Network.setBypassServiceWorker', { bypass: true })
  await page.run('window.beforeReload = true')
  await page.reload()
  await until(ready)
  const credits = files.get('credits.js')
  files.set('credits.js', Buffer.from(credits + '\n// newer'))
  await openCredits()
  await until(`document.body.textContent.includes('A part of Bloodline could not be loaded.')`)
  assert.equal(await page.run(`document.querySelector('#credits-panel')`), null)
  files.set('credits.js', credits)
  console.log('A late script of another version was refused, with a word about it.')

  // A worker that does not arrive: a sentence, the song stays, and the next try works.
  missing.add('export-worker.js')
  await page.run(`document.querySelector('#dismiss').click()`)
  await click('Export…')
  await page.run(`{
    const { prototype } = CanvasRenderingContext2D, { fillText } = prototype
    window.drawn = ''
    prototype.fillText = function (text, ...at) { window.drawn += text; return fillText.call(this, text, ...at) }
  }`)
  await click('Export')
  // The dialog of the export only draws what went wrong.
  await until(`window.drawn.includes('A part of Bloodline could not be loaded.')`)
  missing.clear()
  assert.equal((await download(() => click('Export')))[0], 'RIFF')
  await click('Close')
  await until(`!!${button('Drums menu')}`)
  console.log('A worker that did not arrive was named, the song stayed open, and the worker arrived at the next try.')

  // The policy of the page let all of that through, and stops a script that somebody else got into the page.
  const refused = () => page.log.filter(line => /Content Security Policy/i.test(line))
  assert.deepEqual(refused(), [])
  await page.run(`new Promise(done => {
    document.addEventListener('securitypolicyviolation', done, { once: true })
    document.body.insertAdjacentHTML('beforeend', '<img hidden src="data:," onerror="window.intruder = true">')
  }).then(() => true)`)
  assert.equal(await page.run('window.intruder'), undefined)
  assert.ok(refused().length)
  await assert.rejects(page.run(`fetch('https://example.org/')`), /Failed to fetch/)
  console.log('Nothing that the app needs was refused, and a foreign script was.')
} finally {
  await page?.close()
  server.close()
}
