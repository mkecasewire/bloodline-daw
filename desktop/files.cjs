// Only the operating system supplies paths. The page can collect the next file, never name one.
const { randomUUID } = require('node:crypto')
const { createReadStream } = require('node:fs')
const { stat } = require('node:fs/promises')
const { basename, resolve } = require('node:path')
const { fileURLToPath } = require('node:url')
const { Readable } = require('node:stream')

module.exports = function openFiles(app, answer, page, argv = process.argv, development = process.defaultApp) {
  const waiting = []
  const recent = []
  const add = (path) => {
    waiting.push(path)
    page()?.send('files-waiting')
  }
  function start(args, cwd) {
    // "electron ." has one more argument than the installed program.
    for (const name of args.slice(development ? 2 : 1)) {
      if (!name || name.startsWith('-')) continue
      // AppImage desktop launchers pass local files as URLs (%U).
      if (process.platform === 'linux' && name.startsWith('file:')) {
        try { add(fileURLToPath(name)) } catch {}
      } else add(resolve(cwd, name))
    }
  }
  start(argv, process.cwd())
  app.on('open-file', (event, path) => {
    event.preventDefault()
    add(path)
  })
  app.on('second-instance', (_, args, cwd) => start(args, cwd))

  // Keep the file in the queue until fetched, even when the window reloads.
  let token
  answer('opened', () => {
    if (!waiting.length) return null
    token ??= randomUUID()
    return { token, path: waiting[0], name: basename(waiting[0]) }
  })
  async function serve(request) {
    if (!token || request.method !== 'GET' || request.url !== 'bloodline://app/open/' + token ||
        request.headers.get('X-Bloodline-Open') !== '1') return new Response(null, { status: 404 })
    token = undefined
    const path = waiting.shift()
    const info = await stat(path).catch(() => null)
    if (!info?.isFile()) return new Response(null, { status: 404 })
    if (recent.includes(path)) recent.splice(recent.indexOf(path), 1)
    recent.push(path)
    if (recent.length > 10) {
      recent.shift()
      app.clearRecentDocuments?.()
      for (const file of recent) app.addRecentDocument?.(file)
    } else app.addRecentDocument?.(path)
    const stream = Readable.toWeb(createReadStream(path), { strategy: { highWaterMark: 2 } })
    return new Response(stream, { headers: {
      'Content-Type': 'application/octet-stream', 'Content-Length': String(info.size),
      'Last-Modified': info.mtime.toUTCString(), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    } })
  }
  return Object.assign(serve, { add, waiting: () => waiting.length > 0 })
}
