// Serves dist/ on this computer only. Usage: node tools/serve.mjs   (PORT changes the port)
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { cachePrefix, oldCaches } from '../web/sw.js'

const TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.wgsl': 'text/plain; charset=utf-8',
}

// Development always reads the latest build. This worker replaces a real one installed earlier at the same address,
// deletes its files and never intercepts requests.
const DEV_WORKER = `${cachePrefix}
${oldCaches}
self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()))
self.addEventListener('activate', (event) => event.waitUntil((async () => {
  const old = oldCaches(await caches.keys(), self.registration.scope, '')
  await Promise.all(old.map((key) => caches.delete(key)))
  await self.clients.claim()
})()))
`

/** A server for the files under `folder` and nothing outside it. */
export function serve(folder) {
  const root = resolve(folder)
  return createServer(async (request, response) => {
    const send = (status, body, type = 'text/plain') => {
      response.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' })
      response.end(request.method === 'HEAD' ? undefined : body)
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') return send(405, 'Method not allowed')
    let path
    try {
      path = decodeURIComponent(request.url.split('?')[0])
    } catch {
      return send(400, 'Bad address')
    }
    const file = resolve(root, `.${path.endsWith('/') ? `${path}index.html` : path}`)
    if (!file.startsWith(root + sep) || path.includes('\0')) return send(404, 'Not found')
    try {
      if (file === resolve(root, 'sw.js')) return send(200, DEV_WORKER, TYPES['.js'])
      send(200, await readFile(file), TYPES[extname(file)] ?? 'application/octet-stream')
    } catch {
      send(404, 'Not found')
    }
  })
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const port = Number(process.env.PORT ?? 4173)
  const server = serve(fileURLToPath(new URL('../dist', import.meta.url)))
  server.on('error', (error) => {
    console.error(error.code === 'EADDRINUSE' ? `Port ${port} is in use. Set PORT to another one.` : error.message)
    process.exit(1)
  })
  server.listen(port, '127.0.0.1', () => console.log(`Bloodline is at http://localhost:${port}`))
}
