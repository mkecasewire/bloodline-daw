// Measures how long a large song takes from the click until it can be seen, until Play sounds, and until all of its audio is in the engine, in
// headless Chrome or Chromium: opened from a file, opened from the list of songs, and with the page.
// Usage, after building: node tools/opening.mjs [--dist folder] [--rounds n] [--takes n]
// Twelve tracks have one recording of three minutes each; --takes says how many. Play is pressed as soon as the song can be seen.
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { packProject } from '../web/bundle.js'
import { open } from './browser.mjs'
import { largeSong } from './large_song.mjs'
import { serve } from './serve.mjs'

const { values } = parseArgs({ options: { dist: { type: 'string', default: 'dist' }, rounds: { type: 'string', default: '3' }, takes: { type: 'string', default: '12' } } })
const { json, samples } = await largeSong(await readFile(join(values.dist, 'app.wasm')), 1, false, Number(values.takes))
const file = await packProject(json, samples)
const app = serve(values.dist)
const server = createServer(async (request, response) => {
  if (request.url !== '/song') return app.emit('request', request, response)
  for await (const part of file.stream()) if (!response.write(part)) await once(response, 'drain')
  response.end()
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const url = `http://127.0.0.1:${server.address().port}/`

// Runs in the page before its own code. `seen` holds the times since the click.
function watch() {
  const seen = (window.seen = { from: 0 })
  const { instantiate } = WebAssembly
  WebAssembly.instantiate = async (...args) => {
    const made = await instantiate(...args)
    const instance = made.instance ?? made, x = instance.exports
    if (!x.step_surface || window.app) return made
    window.app = x
    const exports = { ...x, app_meters(handle, ptr, length) {
      if (seen.picture && !seen.sound && new Float32Array(x.memory.buffer, ptr, length).some((v) => v > 0)) seen.sound = performance.now()
      return x.app_meters(handle, ptr, length)
    } }
    return made.instance ? { module: made.module, instance: { exports } } : { exports }
  }
  const post = MessagePort.prototype.postMessage
  MessagePort.prototype.postMessage = function (message, ...rest) {
    if (message?.type === 'write') seen.audio = performance.now()
    return post.call(this, message, ...rest)
  }
  window.begin = (from = performance.now()) => {
    for (const name of ['picture', 'sound', 'audio']) delete seen[name]
    seen.from = from
    requestAnimationFrame(function look() {
      // The song that was open before has no tracks. The waveforms are drawn in the same frame.
      if (![...document.querySelectorAll('[aria-label]')].some((e) => e.ariaLabel.includes('Audio 1'))) return requestAnimationFrame(look)
      setTimeout(() => (seen.picture = performance.now()))
    })
  }
}

async function until(what, page, expression, seconds = 120) {
  for (const end = Date.now() + 1000 * seconds; Date.now() < end; await delay(20)) {
    const value = await page.run(expression).catch(() => false)
    if (value) return value
  }
  throw Error(`No ${what} within ${seconds} seconds`)
}

const button = (name) => `[...document.querySelectorAll('button')].filter((b) => (b.ariaLabel || b.textContent) === '${name}').at(-1)`
const results = new Map()

async function round() {
  const page = await open('about:blank')
  const press = (name) => until(name, page, `(() => { const b = ${button(name)}; b?.click(); return !!b })()`)
  async function measure(name, start) {
    await start()
    await until('picture', page, 'seen.picture')
    await page.press(' ')
    await until('sound', page, 'seen.sound')
    await until('all audio', page, 'performance.now() - seen.audio > 3000')
    const times = await page.run('[seen.picture, seen.sound, seen.audio].map((x) => x - seen.from)')
    if (!results.has(name)) results.set(name, [])
    results.get(name).push(times)
    await page.press(' ')
  }
  const visit = async () => {
    await page.send('Page.navigate', { url })
    await until('app', page, '!!window.app')
    await delay(2000)
  }
  async function songs() {
    for (const name of ['Project menu', 'Project', 'Songs…']) await press(name)
    await until('list of songs', page, `!!${button('New project')}`)
  }
  try {
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${watch})()` })
    await visit()
    await page.run(`fetch('/song').then((r) => r.blob()).then((blob) => { window.file = new File([blob], 'large.bloodline') })`)
    await measure('From a file', () => page.run(`(() => {
      const dataTransfer = new DataTransfer()
      dataTransfer.items.add(file)
      begin()
      dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }))
    })()`))
    // By then the recordings are compressed, as they are for a person on the next day.
    await delay(12000)
    await songs()
    await press('New project')
    await delay(3000)
    await visit()
    await songs()
    await until('song in the list', page, `!!${button('Open')}`)
    await measure('From the list of songs', () => page.run(`begin(), ${button('Open')}.click()`))
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `addEventListener('DOMContentLoaded', () => begin(0))` })
    await delay(1500)
    await measure('With the page', () => page.send('Page.navigate', { url }))
    if (page.errors.length) throw Error(page.errors.join('\n'))
  } finally {
    await page.close()
  }
}

try {
  for (let i = 0; i < Number(values.rounds); i++) await round()
} finally {
  server.close()
}
const middle = (list) => [...list].sort((a, b) => a - b)[list.length >> 1]
console.log('Medians, and all rounds, in ms\n\n| | Can be seen | Play sounds | All audio there |\n|---|---:|---:|---:|')
for (const [name, rows] of results) {
  console.log(`| ${name} | ${[0, 1, 2].map((i) => rows.map((x) => Math.round(x[i]))).map((x) => `${middle(x)} (${x.join(', ')})`).join(' | ')} |`)
}
