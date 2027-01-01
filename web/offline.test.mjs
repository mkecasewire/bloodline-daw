import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { getEventListeners, once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { allowInlineScripts, collectSite, PACKAGES, scriptsOf } from '../tools/build.mjs'
import { serve } from '../tools/serve.mjs'
import { canPreload, startOffline } from './offline.js'
import { indexRows } from './song-search.js'
import { asset, cachePrefix, oldCaches, onlyTab } from './sw.js'

const scope = 'https://example.org/music/'

function site(t) {
  const root = mkdtempSync(join(tmpdir(), 'bloodline-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'web', 'icons'), { recursive: true })
  mkdirSync(join(root, 'dist'))
  return root
}

/** Runs a worker's source against stand-in browser storage. `send` settles as the browser's event would. */
async function run(t, source, caches) {
  const handlers = {}
  const calls = []
  const worker = {
    registration: { scope },
    addEventListener: (type, handler) => { handlers[type] = handler },
    skipWaiting: async () => { calls.push('skipWaiting') },
    clients: { claim: async () => { calls.push('claim') } },
  }
  for (const [key, value] of Object.entries({ self: worker, caches })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key)
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key])
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  }
  await import('data:text/javascript,' + encodeURIComponent(source))
  function send(type, event = {}) {
    let result
    const keep = (promise) => { result = promise }
    handlers[type]({ ...event, waitUntil: keep, respondWith: keep })
    return result
  }
  return { handlers, calls, send }
}

const published = (files) => `const build = ${JSON.stringify({ version: 'a'.repeat(64), files })}
${readFileSync(new URL('./sw.js', import.meta.url), 'utf8')}`

test('a host that redirects index.html still gets a page the browser accepts, cached or not', async (t) => {
  const redirected = () => Object.defineProperty(
    new Response('page', { headers: { 'content-type': 'text/html' } }), 'redirected', { value: true })
  let cached
  const { send } = await run(t, published({ 'index.html': '' }), { match: async () => cached })
  t.mock.method(globalThis, 'fetch', async () => redirected())
  for (cached of [redirected(), undefined]) {
    const response = await send('fetch', { request: { url: scope, method: 'GET', mode: 'navigate' } })
    assert.equal(response.redirected, false)
    assert.equal(response.headers.get('content-type'), 'text/html')
    assert.equal(await response.text(), 'page')
  }
})

test('an interrupted download removes its own cache but never one that was already in use', async (t) => {
  const name = cachePrefix(scope) + 'a'.repeat(64)
  const names = new Set()
  const { send } = await run(t, published({ 'engine.wasm': '' }), {
    has: async (key) => names.has(key),
    open: async (key) => {
      names.add(key)
      return { addAll: async () => { throw Error('Interrupted') } }
    },
    delete: async (key) => names.delete(key),
  })
  await assert.rejects(send('install'), /Interrupted/)
  assert.deepEqual([...names], [])
  names.add(name)
  await assert.rejects(send('install'), /Interrupted/)
  assert.deepEqual([...names], [name])
})

test('only unmetered connections can fetch instruments ahead of time', () => {
  assert.equal(canPreload({ onLine: false }), false)
  for (const connection of [{ saveData: true }, { metered: true }, { type: 'cellular' }, { effectiveType: '2g' }]) {
    assert.equal(canPreload({ onLine: true, connection }), false)
  }
  assert.ok(canPreload({ onLine: true, connection: { type: 'wifi' } }))
})

test('a file that only some songs need is kept from its first use on, also in the next version', async (t) => {
  const source = published({ 'index.html': '', 'families.wasm': 'sum' }).replace('"files":', '"late":["families.wasm"],"files":')
  const kept = new Map()
  const added = []
  const caches = {
    has: async () => false,
    keys: async () => [...kept.keys()],
    open: async (name) => ({
      addAll: async (requests) => { added.push(requests.map(({ url }) => url.slice(scope.length))) },
      put: async (url, response) => { kept.set(name, new Map([[url, response]])) },
    }),
    match: async (url, { cacheName }) => kept.get(cacheName)?.get(url)?.clone(),
  }
  const { send } = await run(t, source, caches)
  const fetched = t.mock.method(globalThis, 'fetch', async () => new Response('sounds'))
  await send('install')
  assert.deepEqual(added.pop(), ['index.html'])
  for (let i = 0; i < 2; i++) {
    const response = await send('fetch', { request: { url: scope + 'families.wasm', method: 'GET' } })
    assert.equal(await response.text(), 'sounds')
  }
  assert.equal(fetched.mock.callCount(), 1)
  const next = await run(t, source.replace('a'.repeat(64), 'b'.repeat(64)), caches)
  await next.send('install')
  assert.deepEqual(added.pop(), ['index.html', 'families.wasm'])
})

test('copies in different folders are different installed apps', () => {
  const manifest = JSON.parse(readFileSync(new URL('./manifest.webmanifest', import.meta.url), 'utf8'))
  // Browsers resolve `id` against the origin, and use the start URL when it is absent.
  const identity = (folder) => {
    const start = new URL(manifest.start_url, folder)
    return manifest.id === undefined ? start.href : new URL(manifest.id, start.origin).href
  }
  assert.notEqual(identity('https://example.org/'), identity(scope))
})

test('the worker covers only shipped files and changes when any of their contents change', (t) => {
  const root = site(t)
  const files = ['index.html', 'main.js', 'icons/one #.png', ...PACKAGES.map((name) => name + '.wasm')]
  const path = (file) => join(root, file.endsWith('.wasm') ? 'dist' : 'web', file)
  for (const file of [...files, 'sw.js', 'package.json', 'offline.test.mjs']) writeFileSync(path(file), file)
  writeFileSync(join(root, 'dist', 'obsolete.js'), 'unused')
  function build() {
    collectSite(root)
    const source = readFileSync(join(root, 'dist', 'sw.js'), 'utf8')
    return JSON.parse(source.split('\n')[0].slice('const build = '.length))
  }
  const first = build()
  assert.deepEqual(Object.keys(first.files), files.map((file) => file.split('/').map(encodeURIComponent).join('/')).sort())
  for (const file of files) {
    const url = file.split('/').map(encodeURIComponent).join('/')
    assert.equal(first.files[url], 'sha256-' + createHash('sha256').update(file).digest('base64'))
  }
  writeFileSync(path('offline.test.mjs'), 'ignored')
  assert.deepEqual(build(), first)
  for (const file of [...files, 'sw.js']) {
    writeFileSync(path(file), 'changed')
    assert.notEqual(build().version, first.version, file)
    writeFileSync(path(file), file)
  }
  assert.deepEqual(build(), first)
})

test('the policy of the page allows the scripts written in it, also from a checkout with Windows line ends', () => {
  const page = readFileSync(new URL('./index.html', import.meta.url), 'utf8').replaceAll('\r\n', '\n')
  const code = page.match(/<script>(.*?)<\/script>/s)[1]
  const hash = `'sha256-${createHash('sha256').update(code).digest('base64')}'`
  for (const html of [page, page.replaceAll('\n', '\r\n')]) {
    const [, policy] = allowInlineScripts(html).match(/Content-Security-Policy" content="([^"]+)"/)
    assert.match(policy, /^default-src 'none'; /)
    const scripts = policy.split('; ').find((rule) => rule.startsWith('script-src '))
    assert.equal(scripts, `script-src 'self' 'wasm-unsafe-eval' ${hash}`)
  }
})

test('the page names a build that changes with the scripts alone, and a song that could not be read is tried again once', async (t) => {
  const root = site(t)
  const json = new TextEncoder().encode('{"tracks":[],"clips":[],"samples":[],"bpm":120}')
  const saved = new Map([['project1', json], ['song-search:1', { unreadable: true }]])
  let reads = 0
  const projects = {
    get(key) {
      if (key === 'project1') reads++
      const request = { result: saved.get(key) }
      queueMicrotask(() => request.onsuccess({ target: request }))
      return request
    },
    put: () => {},
  }
  async function list() {
    collectSite(root)
    const [, build] = readFileSync(join(root, 'dist', 'index.html'), 'utf8').match(/<meta name="build" content="([a-f0-9]{64})">/)
    // As the last build left it.
    saved.set('song-search:1', { unreadable: true, build: seen ?? build })
    seen = build
    indexRows(projects, [{ id: 1 }], (id) => 'project' + id, build)
    await new Promise(setImmediate)
    return reads
  }
  let seen
  for (const name of PACKAGES) writeFileSync(join(root, 'dist', name + '.wasm'), name)
  writeFileSync(join(root, 'web', 'index.html'), '<!-- build -->')
  for (const name of ['sw.js', 'song-search.js']) writeFileSync(join(root, 'web', name), 'old')
  assert.deepEqual([await list(), await list()], [0, 0])
  writeFileSync(join(root, 'web', 'song-search.js'), 'repaired')
  assert.deepEqual([await list(), await list()], [1, 1])
})

test('the page announces the scripts of the first picture and knows the hashes of those that come later', (t) => {
  const root = site(t)
  const scripts = {
    'main.js': "import { a } from './a.js'\nimport {\n  b,\n} from './parts/b.js'\nconst panel = () => import('./panel.js')\n",
    'a.js': "export { c } from './c.js'\n", 'c.js': '', 'parts/b.js': "import { c } from '../c.js'\nimport { a } from '../a.js'\n",
    'panel.js': "import { c } from './c.js'\nimport { d } from './d.js'\n", 'd.js': '', 'unused.js': '',
  }
  mkdirSync(join(root, 'web', 'parts'))
  for (const [file, code] of Object.entries(scripts)) writeFileSync(join(root, 'web', file), code)
  writeFileSync(join(root, 'web', 'index.html'), `<meta content="script-src 'self' 'inline-scripts'"><!-- scripts --><!-- build -->`)
  collectSite(root)
  const page = readFileSync(join(root, 'dist', 'index.html'), 'utf8')
  assert.deepEqual([...page.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map(([, file]) => file).sort(), ['a.js', 'c.js', 'parts/b.js'])
  const [, map] = page.match(/<script type="importmap">(.*?)<\/script>/)
  const sum = (text) => 'sha256-' + createHash('sha256').update(text).digest('base64')
  assert.deepEqual(JSON.parse(map), { integrity: { './d.js': sum(''), './panel.js': sum(scripts['panel.js']) } })
  assert.ok(page.includes(`script-src 'self' '${sum(map)}'`), 'the policy allows the map')
  assert.ok(page.indexOf('importmap') < page.indexOf('modulepreload'), 'a map after the first script is ignored')
})

test('panels, imports and exports are not among the scripts of the first picture', () => {
  const { now, later } = scriptsOf((file) => readFileSync(new URL('./' + file, import.meta.url), 'utf8'), 'main.js')
  for (const file of ['credits.js', 'song-mix.js', 'sampled.js', 'aaf.js', 'ableton-export.js', 'capture-instrument.js']) {
    assert.ok(later.includes(file) && !now.includes(file), file)
  }
})

test('a partial build on a clean checkout does not publish an incomplete worker', (t) => {
  const root = site(t)
  writeFileSync(join(root, 'web', 'sw.js'), 'worker')
  writeFileSync(join(root, 'dist', 'engine.wasm'), 'engine')
  collectSite(root)
  assert.equal(existsSync(join(root, 'dist', 'sw.js')), false)
})

test('only app GETs are served, including the start URL and page links with queries', () => {
  const files = { 'index.html': '', 'engine.wasm': '', 'icons/one.png': '' }
  for (const base of [scope, 'https://example.org/']) {
    const lookup = (url, mode = 'cors', method = 'GET') => asset({ url, method, mode }, base, files)
    for (const page of ['', '?project=1', 'index.html?project=2']) {
      assert.equal(lookup(base + page, 'navigate'), 'index.html')
    }
    for (const file of Object.keys(files)) assert.equal(lookup(base + file), file)
    for (const file of ['audio.wav', 'other/', 'sw.js', 'engine.wasm?other', 'toString']) {
      assert.equal(lookup(base + file, 'navigate'), undefined)
    }
    assert.equal(lookup('https://other.org/engine.wasm'), undefined)
    assert.equal(lookup(base + 'engine.wasm', 'cors', 'POST'), undefined)
  }
})

test('clean-up preserves the active version, other apps and Bloodline in another folder', () => {
  const current = 'a'.repeat(64)
  const stale = 'b'.repeat(64)
  const prefix = cachePrefix(scope)
  const other = cachePrefix(scope + 'nested/')
  const names = [prefix + current, prefix + stale, other + stale, prefix + 'samples', 'another-app']
  assert.deepEqual(oldCaches(names, scope, current), [prefix + stale])
})

test('a switch needs exactly the requesting tab, including any newly opened pages in scope', () => {
  const a = { url: scope, id: 'a' }
  const b = { url: scope + 'index.html', id: 'b' }
  const other = { url: 'https://example.org/elsewhere/', id: 'c' }
  assert.equal(onlyTab([a, other], scope, 'a'), true)
  assert.equal(onlyTab([a, b], scope, 'a'), false)
  assert.equal(onlyTab([b], scope, 'a'), false)
  assert.equal(onlyTab([], scope, 'a'), false)
})

test('service workers are optional even when the browser denies access', async (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'navigator', original)
    else delete globalThis.navigator
  })
  for (const value of [{}, { serviceWorker: { register: async () => { throw Error('Storage disabled') } } }]) {
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value })
    const offers = []
    await startOffline((update) => offers.push(update), () => {})
    assert.deepEqual(offers, [])
  }
})

async function updateSite(t) {
  const registration = new EventTarget()
  const workers = new EventTarget()
  workers.register = async () => registration
  workers.controller = registration.active = {}
  const offers = [], reports = [], messages = []
  let reloads = 0
  const globals = {
    navigator: { serviceWorker: workers },
    location: { reload() { reloads++ } },
    MessageChannel: class {
      port1 = { close() { this.closed = true } }
      port2 = { reply: () => this.port1.onmessage('other-tabs'), closed: () => this.port1.closed }
    },
  }
  for (const [key, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key])
  }
  await startOffline(update => offers.push(update), message => reports.push(message))
  assert.equal(offers.length, 0)
  const next = new EventTarget()
  next.postMessage = (message, [port]) => {
    assert.equal(message, 'switch')
    messages.push(port)
  }
  registration.installing = next
  registration.dispatchEvent(new Event('updatefound'))
  registration.waiting = next
  next.dispatchEvent(new Event('statechange'))
  next.dispatchEvent(new Event('statechange'))
  assert.equal(offers.length, 1)
  function activate() {
    registration.waiting = null
    workers.controller = registration.active = next
    workers.dispatchEvent(new Event('controllerchange'))
  }
  const listeners = () => getEventListeners(workers, 'controllerchange').length
  return { update: offers[0], reports, messages, activate, reloads: () => reloads, listeners }
}

test('if playback or saving starts during activation, reload waits for another click', async t => {
  const site = await updateSite(t)
  let idle = true
  site.update(() => idle)
  site.update(() => idle)
  assert.equal(site.messages.length, 1)
  idle = false
  site.activate()
  assert.equal(site.reloads(), 0)
  assert.equal(site.listeners(), 0)
  assert.ok(site.messages[0].closed())
  idle = true
  site.activate()
  assert.equal(site.reloads(), 0)
  site.update(() => idle)
  site.update(() => idle)
  assert.equal(site.reloads(), 1)
  assert.equal(site.messages.length, 1)
})

test('other tabs block the switch and leave the button ready for a clean retry', async t => {
  const site = await updateSite(t)
  site.update()
  site.messages[0].reply()
  assert.deepEqual(site.reports, ['Close the other Bloodline tabs before switching versions.'])
  assert.equal(site.listeners(), 0)
  assert.ok(site.messages[0].closed())
  assert.equal(site.reloads(), 0)
  site.update()
  assert.equal(site.messages.length, 2)
  site.activate()
  assert.equal(site.reloads(), 1)
  assert.equal(site.listeners(), 0)
  assert.ok(site.messages[1].closed())
})

test('the development server serves the manifest and icon, and a worker that removes the real one', async (t) => {
  const root = site(t)
  const dist = join(root, 'dist')
  for (const name of ['sw.js', 'manifest.webmanifest', 'icon.png']) writeFileSync(join(dist, name), name)
  const server = serve(dist).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const get = (name) => fetch('http://127.0.0.1:' + server.address().port + '/' + name)
  const own = cachePrefix(scope) + 'a'.repeat(64)
  const names = new Set([own, cachePrefix(scope + 'nested/') + 'a'.repeat(64), 'another-app'])
  const { handlers, calls, send } = await run(t, await (await get('sw.js')).text(), {
    keys: async () => [...names],
    delete: async (key) => names.delete(key),
  })
  assert.deepEqual(Object.keys(handlers).sort(), ['activate', 'install'])
  await send('install')
  await send('activate')
  assert.deepEqual(calls, ['skipWaiting', 'claim'])
  assert.equal(names.has(own), false)
  assert.equal(names.size, 2)
  assert.equal((await get('manifest.webmanifest')).headers.get('Content-Type'), 'application/manifest+json')
  assert.equal((await get('icon.png')).headers.get('Content-Type'), 'image/png')
})
