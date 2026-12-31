// Measures the first visit over a slow line in a fresh Chrome profile. Usage: node tools/first_visit.mjs [dist]
// The line has 1.5 Mbit/s and takes 150 ms for an answer. The server compresses, as GitHub Pages does.
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { gzipSync } from 'node:zlib'
import { open } from './browser.mjs'

const folder = process.argv[2] ?? 'dist'
const types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.wasm': 'application/wasm' }
const packed = new Map()
const asked = []
// The whole line: also workers and the service worker share it, which Chrome's own slow line leaves out.
const BYTES_PER_MS = 1.5e6 / 8 / 1000
const waiting = []
let sent = 0
const done = new Map()
/** Each file on its way gets a piece in turn. */
async function run() {
  for (let free = performance.now(); ; ) {
    const next = waiting.shift()
    if (!next) {
      await delay(5)
      free = performance.now()
      continue
    }
    const { file, body, response } = next
    if (response.destroyed) continue
    const piece = body.subarray(next.at, next.at += 4096)
    free += piece.length / BYTES_PER_MS
    sent += piece.length
    if (free > performance.now()) await delay(free - performance.now())
    response.write(piece)
    if (next.at < body.length) waiting.push(next)
    else {
      response.end()
      if (!done.has(file)) done.set(file, performance.now())
    }
  }
}
const server = createServer(async (request, response) => {
  await delay(150)
  const file = decodeURIComponent(request.url.split('?')[0].slice(1)) || 'index.html'
  try {
    if (!packed.has(file)) packed.set(file, gzipSync(readFileSync(join(folder, file))))
  } catch {
    return response.writeHead(404).end()
  }
  const etag = `"${file}"`
  const headers = { ETag: etag, 'Cache-Control': 'max-age=600' }
  if (request.headers['if-none-match'] === etag) return response.writeHead(304, headers).end()
  const body = packed.get(file)
  asked.push([file, body.length])
  response.writeHead(200, { ...headers, 'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Content-Encoding': 'gzip', 'Content-Length': body.length })
  waiting.push({ file, body, response, at: 0 })
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
run()

const page = await open('about:blank', ['--autoplay-policy=no-user-gesture-required'])
let failed
try {
  const start = performance.now()
  await page.send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/` })
  const say = (what, at = performance.now()) => console.log(`${what}: ${((at - start) / 1000).toFixed(1)} s, ${(sent / 1e6).toFixed(2)} MB came, ${asked.length} files asked for`)
  let words
  async function until(ready, what) {
    for (const end = Date.now() + 300_000; Date.now() < end; await delay(50)) {
      const text = await page.run(`document.getElementById('opening')?.innerText`).catch(() => words)
      if (process.env.SHOW && text !== words) console.log(`  ${((performance.now() - start) / 1000).toFixed(1)} s: ${words = text}`)
      if (await ready()) return say(what)
    }
    throw Error(`${what}: not within five minutes. ${page.log.slice(-4).join('\n')}`)
  }
  const inPage = (expression) => () => page.run(`!!(${expression})`).catch(() => false)
  await until(inPage(`performance.getEntriesByName('first-contentful-paint').length`), 'First thing seen')
  await until(inPage(`!document.getElementById('opening') && document.querySelector('#access button')`), 'The editor is there')
  // As a person would who starts at once.
  await page.press(' ')
  await until(() => done.has('engine.wasm') && done.has('worklet.js'), 'Play sounds')
  await until(inPage('navigator.serviceWorker.controller'), 'All files are stored for use without a network')
} catch (error) {
  failed = error
}
await page.close()
if (failed) console.error(failed)
process.exit(failed ? 1 : 0)
