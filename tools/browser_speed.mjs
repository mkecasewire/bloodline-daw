// Measures how smooth the app is with the large song in Chrome or Firefox, and whether the sound stays whole meanwhile.
// node tools/browser_speed.mjs [--dist folder] [--minutes n]   With BLOODLINE_BROWSER=firefox it takes Firefox and needs geckodriver.
// It listens to the computer's own output through PulseAudio. Without that the column for the sound stays empty.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { packProject } from '../web/bundle.js'
import { largeSong, watch } from './large_song.mjs'
import { serve } from './serve.mjs'

const RATE = 48000
// Of the measured sound. Shorter ones cannot be a lost block of 128 frames at 44.1 kHz.
const SHORTEST_GAP = 120
const { values } = parseArgs({ options: { dist: { type: 'string', default: 'dist' }, minutes: { type: 'string', default: '10' } } })
const firefox = process.env.BLOODLINE_BROWSER === 'firefox'
const { open } = await import(firefox ? './firefox.mjs' : './browser.mjs')
const quantile = (list, q) => [...list].sort((a, b) => a - b)[Math.floor((list.length - 1) * q)]

/** Records what the computer plays: left and right as 32-bit floats. */
function listen() {
  const child = spawn('parec', ['-d', '@DEFAULT_MONITOR@', '--format=float32le', `--rate=${RATE}`, '--channels=2', '--latency-msec=20'])
  const parts = []
  let bytes = 0
  child.on('error', () => {})
  child.stdout.on('data', (data) => { parts.push(data); bytes += data.length })
  return {
    get at() { return Math.floor(bytes / 8) },
    /** The lengths in ms of the silent stretches from one frame to another. */
    gaps(from, to) {
      const all = Buffer.concat(parts), found = []
      let silent = 0
      for (let i = from; i <= to; i++) {
        if (i < to && all.readFloatLE(8 * i) === 0 && all.readFloatLE(8 * i + 4) === 0) silent++
        else { if (silent >= SHORTEST_GAP) found.push((1000 * silent) / RATE); silent = 0 }
      }
      return found
    },
    stop: () => child.kill(),
  }
}

/** A tone of some minutes as a 16-bit WAV file. */
function tone(minutes) {
  const frames = minutes * 60 * RATE, file = Buffer.alloc(44 + 2 * frames)
  file.write('RIFF', 0); file.writeUInt32LE(36 + 2 * frames, 4); file.write('WAVEfmt ', 8); file.writeUInt32LE(16, 16)
  file.writeUInt16LE(1, 20); file.writeUInt16LE(1, 22); file.writeUInt32LE(RATE, 24); file.writeUInt32LE(2 * RATE, 28)
  file.writeUInt16LE(2, 32); file.writeUInt16LE(16, 34); file.write('data', 36); file.writeUInt32LE(2 * frames, 40)
  for (let i = 0; i < frames; i++) file.writeInt16LE(Math.round(8000 * Math.sin(i * 0.05)), 44 + 2 * i)
  return file
}

const song = await largeSong(await readFile(join(values.dist, 'app.wasm')))
const files = {
  '/large-song': Buffer.from(await (await packProject(song.json, song.samples)).arrayBuffer()),
  '/long-tone': tone(Number(values.minutes)),
}
const app = serve(values.dist)
const calls = []
const server = createServer((request, response) => {
  if (request.url.startsWith('/log')) { calls.push([Date.now(), decodeURIComponent(request.url.slice(5))]); return response.end() }
  if (files[request.url]) response.end(files[request.url])
  else if (request.url === '/empty') response.end('<!doctype html>')
  else app.emit('request', request, response)
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const url = `http://127.0.0.1:${server.address().port}/`
const page = await open(url + 'empty', ['--sound', '--autoplay-policy=no-user-gesture-required'])
const sound = listen()

async function until(what, probe, seconds = 120) {
  for (const end = Date.now() + 1000 * seconds; Date.now() < end; await delay(50)) {
    const value = await probe()
    if (value) return value
  }
  throw Error(`No ${what} within ${seconds} seconds`)
}
async function long(expression, seconds) {
  await page.run(`(window.job = null, void (${expression}).then((value) => { window.job = { value } }, (error) => { window.job = { error: String(error) } }))`)
  const { value, error } = await until('answer', () => page.run('window.job'), seconds)
  if (error) throw Error(error)
  return value
}
async function visit() {
  await page.run(`(location.href = ${JSON.stringify(url)}, 0)`).catch(() => {})
}
const loaded = () => page.run('[...document.querySelectorAll("button")].some((b) => b.ariaLabel?.startsWith("Song map"))').catch(() => false)
const drop = (path, name) => `fetch('${path}').then((r) => r.blob()).then((blob) => {
  const dataTransfer = new DataTransfer()
  dataTransfer.items.add(new File([blob], '${name}'))
  window.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true, clientX: 700, clientY: 400 }))
})`
const press = (label) => page.run(`(() => {
  const b = [...document.querySelectorAll('button')].find((b) => (b.ariaLabel || b.textContent.trim()) === ${JSON.stringify(label)})
  if (!b) return false
  const r = b.getBoundingClientRect(), more = { bubbles: true, isPrimary: true, pointerId: 1, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 }
  for (const type of ['pointermove', 'pointerdown', 'pointerup']) b.dispatchEvent(new PointerEvent(type, { ...more, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerdown' ? 1 : 0 }))
  return true
})()`)

const rows = []
/** Runs one action while the song plays, and notes the time between frames and the gaps in the sound. */
async function during(name, work) {
  if (!/^Playing|Import/.test(name)) return
  calls.push([Date.now(), 'ACTION ' + name])
  await delay(500)
  const from = sound.at
  const { times, took } = await work()
  await delay(200)
  const gaps = sound.gaps(from, sound.at)
  rows.push([name, took, quantile(times, 0.5), quantile(times, 0.95), Math.max(...times), sound.at > from ? gaps.length : null, Math.max(0, ...gaps)])
}
const smooth = (count, event) => () => long(`frames(${count}, ${event})`)
/** The time between frames until `done` is true, after `start`. */
const waiting = (start, done, seconds) => async () => {
  await page.run(`(window.idle = { times: [], on: true }, (() => { let last = performance.now(); const next = (now) => { now = performance.now(); idle.times.push(now - last); last = now; if (idle.on) requestAnimationFrame(next) }; requestAnimationFrame(next) })(), 0)`)
  const began = Date.now()
  await start()
  await until('end', done, seconds)
  const took = Date.now() - began
  return { times: await page.run('(idle.on = false, idle.times)'), took }
}

try {
  await page.allowDownloads(page.profile)
  await visit()
  await until('app', () => page.run('!!document.querySelector("#access button")').catch(() => false))
  await delay(2000)
  await page.run(drop('/large-song', 'large.bloodline'))
  await until('song', loaded)
  await delay(3000)
  await visit()
  await delay(300)
  await until('song', loaded)
  const opened = await page.run('performance.now()')
  await page.run(`(${watch.toString()})(), 0`)
  await delay(2000)
  await page.run(`(() => {
    const log = (text) => navigator.sendBeacon('/log?' + encodeURIComponent(text))
    window.traceLog = log
    for (const type of [BaseAudioContext, AudioContext, OfflineAudioContext, MediaDevices, Navigator, IDBFactory]) for (const [key, d] of Object.entries(Object.getOwnPropertyDescriptors(type.prototype))) {
      if (['constructor', 'sendBeacon', 'currentTime', 'sampleRate', 'state', 'destination', 'userActivation', 'hardwareConcurrency', 'platform', 'userAgent'].includes(key)) continue
      const wrap = (f) => function (...a) { log('> ' + type.name + '.' + key); try { return f.apply(this, a) } finally { log('< ' + key) } }
      if (typeof d.value === 'function') d.value = wrap(d.value); else if (d.get) d.get = wrap(d.get); else continue
      if (d.configurable) Object.defineProperty(type.prototype, key, d)
    }
    setInterval(() => log('beat'), 500)
    return 0
  })()`)

  // The first sound as it leaves the computer.
  await page.press(' ')
  const pressed = sound.at
  await delay(3000)
  const first = sound.gaps(pressed, sound.at)[0]

  await during('Playing', smooth(180, '() => {}'))
  await during('Scrolling along', smooth(120, `(i) => point('wheel', 900, 400, { deltaX: i < 60 ? 60 : -60 })`))
  await during('Scrolling through the tracks', smooth(120, `(i) => point('wheel', 900, 400, { deltaY: i < 60 ? 60 : -60 })`))
  await during('Zooming', smooth(120, `(i) => point('wheel', 900, 400, { deltaY: i % 40 < 20 ? 30 : -30, ctrlKey: true })`))
  await during('Dragging a clip', async () => {
    await page.run(`(point('pointermove', 400, 172), point('pointerdown', 400, 172), 0)`)
    const measured = await long(`frames(120, (i) => point('pointermove', 400 + 4 * Math.min(i % 60, 59 - i % 60), 172 + i % 60))`)
    await page.run(`(point('pointerup', 400, 172), 0)`)
    return measured
  })
  await during('Saving after it', waiting(() => {}, () => delay(3000).then(() => true)))
  await during(`Importing ${values.minutes} minutes`, waiting(() => page.run(drop('/long-tone', 'Long tone.wav')),
    () => page.run('[...document.querySelectorAll("button")].some((b) => /Long tone/.test(b.ariaLabel))'), 180))
  for (const ms of [100, 300, 1000, 3000]) {
    await during(`Page busy for ${ms} ms`, smooth(30, `(i) => { if (i === 10) for (const end = performance.now() + ${ms}; performance.now() < end;); }`))
  }
  await during('Exporting the song', waiting(async () => { assert(await press('Export…')); await delay(500); assert(await press('Export')) },
    () => page.downloads.length > 0, 400))

  const number = (v) => (v === undefined || v === null || Number.isNaN(v) ? '' : v >= 100 ? v.toFixed(0) : v.toFixed(1))
  console.log(`### ${firefox ? 'Firefox' : 'Chrome'}, ${values.dist}\n`)
  console.log(`Opening the page with the song: ${opened.toFixed(0)} ms. First sound after Space: ${first?.toFixed(0) ?? '?'} ms.\n`)
  console.log('| While playing | Took (ms) | Frame, median (ms) | Frame, 95% | Longest | Gaps in the sound | Longest gap (ms) |\n|---|---:|---:|---:|---:|---:|---:|')
  for (const [name, ...cells] of rows) console.log(`| ${name} | ${cells.map((v, i) => (i === 4 ? v ?? '' : number(v))).join(' | ')} |`)
} catch (error) {
  let last = ''; for (const [at, text] of calls.slice(-60)) if (text !== last || text !== 'beat') { console.log('CALL', new Date(at).toISOString().slice(11, 23), text); last = text }
  console.error(error, page.log.slice(-15).join('\n'), page.errors)
  process.exitCode = 1
} finally {
  sound.stop()
  // A browser that hangs does not close either.
  await Promise.race([page.close(), delay(10_000)])
  process.exit()
}
