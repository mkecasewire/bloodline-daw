// tools/build.mjs puts the version and integrity hashes at the top of the published worker.
export function cachePrefix(scope) {
  return 'bloodline:' + encodeURIComponent(scope) + ':'
}

/** Other apps and other installations of Bloodline can share this origin. */
export function oldCaches(names, scope, version) {
  const prefix = cachePrefix(scope)
  return names.filter((name) =>
    name.startsWith(prefix) && name !== prefix + version && /^[a-f0-9]{64}$/.test(name.slice(prefix.length)),
  )
}

/** Only the entry page has aliases. Leave project URLs and unrelated requests alone. */
export function asset(request, scope, files) {
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return
  const relative = request.url.slice(scope.length)
  const page = relative.split('?')[0]
  if (request.mode === 'navigate' && (page === '' || page === 'index.html')) return 'index.html'
  if (Object.hasOwn(files, relative)) return relative
}

export function onlyTab(windows, scope, id) {
  const tabs = windows.filter((client) => client.url.startsWith(scope))
  return tabs.length === 1 && tabs[0].id === id
}

function start({ version, files, late = [] }) {
  const scope = self.registration.scope
  const name = cachePrefix(scope) + version
  // addAll commits as one operation. The integrity check also rejects a server mid-deployment.
  async function install() {
    // Rolling back installs the active version again. Its cache is in use, so a failure must not delete it.
    const inUse = await caches.has(name)
    const cache = await caches.open(name)
    // Whoever has used what only some songs need has it offline in the next version too.
    const used = await Promise.all(late.map(async (file) => {
      for (const old of oldCaches(await caches.keys(), scope, version)) if (await caches.match(scope + file, { cacheName: old })) return file
    }))
    try {
      // The first visit has just fetched the editor and its scripts. Revalidate those responses
      // so an unchanged file can cost only a 304. The hash still covers the complete body.
      await cache.addAll(Object.entries(files).filter(([file]) => !late.includes(file) || used.includes(file)).map(([file, integrity]) =>
        new Request(scope + file, { integrity, cache: 'no-cache' })))
    } catch (error) {
      if (!inUse) await caches.delete(name)
      throw error
    }
  }

  async function activate() {
    const old = oldCaches(await caches.keys(), scope, version)
    await Promise.all(old.map((key) => caches.delete(key)))
    await self.clients.claim()
  }

  // A request already in flight on the old page must never get the new engine during controllerchange.
  let switching
  async function switchVersion(event) {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    if (!onlyTab(windows, scope, event.source.id)) {
      event.ports[0].postMessage('other-tabs')
      return
    }
    switching = event.source.id
    await self.skipWaiting()
  }

  async function serve(file) {
    const url = scope + file
    const cached = await caches.match(url, { cacheName: name }).catch(() => null)
    // Even if storage disappears, accept only bytes from this version.
    const response = cached ?? await fetch(url, { integrity: files[file], cache: 'no-store' })
    if (!cached && response.ok && late.includes(file)) await caches.open(name).then((cache) => cache.put(url, response.clone())).catch(() => {})
    // Some hosts redirect index.html to the folder, and browsers refuse a redirected answer to a navigation.
    return response.redirected ? new Response(response.body, response) : response
  }

  self.addEventListener('install', (event) => event.waitUntil(install()))
  self.addEventListener('activate', (event) => event.waitUntil(activate()))
  self.addEventListener('message', (event) => {
    if (event.data === 'switch' && event.ports[0]) event.waitUntil(switchVersion(event))
  })
  self.addEventListener('fetch', (event) => {
    const file = asset(event.request, scope, files)
    if (!file) return
    const stale = switching && event.clientId === switching && event.request.mode !== 'navigate'
    event.respondWith(stale ? Response.error() : serve(file))
  })
}

if (typeof build !== 'undefined') start(build)
