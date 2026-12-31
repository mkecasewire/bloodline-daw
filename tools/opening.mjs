// Measures how long a large song takes from the click until it can be seen, until Play sounds, and until the last chunk is sent, in
// headless Chrome or Chromium: opened from a file, opened from the list of songs, and with the page.
// Usage, after building: node tools/opening.mjs [--dist folder] [--rounds n] [--takes n] [--file-only]
// --file-only stops at first sound, without waiting for background uploads or measuring reopening.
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

const { values } = parseArgs({ options: {
  dist: { type: 'string', default: 'dist' },
  rounds: { type: 'string', default: '3' },
  takes: { type: 'string', default: '12' },
  'file-only': { type: 'boolean' },
} })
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
    const exports = { ...x, app_load(handle, ptr, length) {
      const start = performance.now()
      const loaded = x.app_load(handle, ptr, length)
      if (loaded && !seen.picture) seen.loads?.push([start, performance.now()])
      return loaded
    }, app_meters(handle, ptr, length) {
      if (seen.picture && !seen.sound && new Float32Array(x.memory.buffer, ptr, length).some((v) => v > 0)) seen.sound = performance.now()
      return x.app_meters(handle, ptr, length)
    } }
    return made.instance ? { module: made.module, instance: { exports } } : { exports }
  }
  const post = MessagePort.prototype.postMessage
  MessagePort.prototype.postMessage = function (message, ...rest) {
    if (message?.type === 'play') seen.play ??= performance.now()
    if (message?.type === 'write') seen.audio = performance.now()
    return post.call(this, message, ...rest)
  }
  window.begin = (from = performance.now()) => {
    for (const name of ['picture', 'sound', 'audio', 'play']) delete seen[name]
    seen.from = from
    seen.loads = []
    requestAnimationFrame(function look() {
      // The song that was open before has no tracks. The waveforms are drawn in the same frame.
      if (![...document.querySelectorAll('[aria-label]')].some((e) => e.ariaLabel.includes('Audio 1'))) return requestAnimationFrame(look)
      setTimeout(() => (seen.picture = performance.now()))
    })
  }
}

async function until(what, page, expression, seconds = 120) {
  for (const end = Date.now() + 1000 * seconds; Date.now() < end; await delay(20)) {
    if (page.errors.length) throw Error(page.errors.join('\n'))
    const value = await page.run(expression).catch(() => false)
    if (value) return value
  }
  throw Error(`No ${what} within ${seconds} seconds`)
}

const button = (name) => `[...document.querySelectorAll('button')].filter((b) => (b.ariaLabel || b.textContent) === '${name}').at(-1)`
const results = new Map()

// File opening checks the project on a hidden surface, stores the recordings, then replaces the visible project
// (empty song followed by the new one). Split the elapsed time up without counting overlapping background work twice.
function reportFile({ from, loads, picture, play, sound }) {
  if (loads.length < 2 || !play) throw Error('Could not time project validation, replacement and Play')
  const [check, checked] = loads[0], [replace, replaced] = loads.at(-1)
  const parts = [
    ['Read and unpack', check - from],
    ['Validate', checked - check],
    ['Store and switch songs', replace - checked],
    ['Load visible project', replaced - replace],
    ['Draw first frame with waveforms', picture - replaced],
    ['Request Play and buffer', play - picture],
    ['Play to first positive meter', sound - play],
  ]
  console.log('Five longest stages from file (ms):', parts.sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, ms]) => name + ' ' + Math.round(ms)).join(', '))
}

async function round() {
  const page = await open('about:blank')
  const press = (name) => until(name, page, `(() => { const b = ${button(name)}; b?.click(); return !!b })()`)
  async function measure(name, start) {
    await start()
    await until('picture', page, 'seen.picture')
    await page.press(' ')
    await until('sound', page, 'seen.sound')
    const seen = await page.run('window.seen')
    const times = [seen.picture - seen.from, seen.sound - seen.from]
    if (name === 'From a file') {
      console.log('From a file (ms), first frame and first sound:', ...times.map(Math.round))
      reportFile(seen)
    }
    if (!values['file-only']) {
      const last = await until('pause in audio uploads', page, 'performance.now() - seen.audio > 3000 && seen.audio')
      times.push(last - seen.from)
    }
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
    if (values['file-only']) return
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
const columns = ['Can be seen', 'Play sounds']
if (!values['file-only']) columns.push('Last audio sent')
console.log(`Medians, and all rounds, in ms\n\n| | ${columns.join(' | ')} |\n|---|${'---:|'.repeat(columns.length)}`)
for (const [name, rows] of results) {
  console.log(`| ${name} | ${columns.map((_, i) => rows.map((x) => Math.round(x[i]))).map((x) => `${middle(x)} (${x.join(', ')})`).join(' | ')} |`)
}
