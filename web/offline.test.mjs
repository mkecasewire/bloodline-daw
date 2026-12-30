import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { collectSite } from '../tools/build.mjs'
import { serve } from '../tools/serve.mjs'
import { startOffline } from './offline.js'
import { asset, cachePrefix, oldCaches, onlyTab } from './sw.js'

const scope = 'https://example.org/music/'

function site(t) {
  const root = mkdtempSync(join(tmpdir(), 'bloodline-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'web', 'icons'), { recursive: true })
  mkdirSync(join(root, 'dist'))
  return root
}

test('the worker covers only shipped files and changes when any of their contents change', (t) => {
  const root = site(t)
  const files = ['index.html', 'main.js', 'icons/one #.png', 'engine.wasm', 'app.wasm']
  const path = (file) => join(root, file.endsWith('.wasm') ? 'dist' : 'web', file)
  for (const file of [...files, 'sw.js', 'package.json', 'offline.test.mjs']) writeFileSync(path(file), file)
  writeFileSync(join(root, 'dist', 'obsolete.js'), 'unused')
  function build() {
    collectSite(root)
    const source = readFileSync(join(root, 'dist', 'sw.js'), 'utf8')
    return JSON.parse(source.split('\n')[0].slice('const build = '.length))
  }
  const first = build()
  assert.deepEqual(Object.keys(first.files), ['app.wasm', 'engine.wasm', 'icons/one%20%23.png', 'index.html', 'main.js'])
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

test('the development server serves the manifest and icon but no caching code', async (t) => {
  const root = site(t)
  const dist = join(root, 'dist')
  for (const name of ['sw.js', 'manifest.webmanifest', 'icon.png']) writeFileSync(join(dist, name), name)
  const server = serve(dist).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const get = (name) => fetch('http://127.0.0.1:' + server.address().port + '/' + name)
  assert.equal(await (await get('sw.js')).text(), '')
  assert.equal((await get('manifest.webmanifest')).headers.get('Content-Type'), 'application/manifest+json')
  assert.equal((await get('icon.png')).headers.get('Content-Type'), 'image/png')
})
