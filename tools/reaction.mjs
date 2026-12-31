// Measures how long the app takes from a key to the sound at the computer's output, in Chrome or Firefox.
// node tools/reaction.mjs [--dist folder] [--rounds n]   With BLOODLINE_BROWSER=firefox it takes Firefox and needs geckodriver.
// It listens through PulseAudio (`parec`), which has to run. Times are in ms, and hold the 5 to 25 ms that listening adds.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { packProject } from '../web/bundle.js'
import { largeSong } from './large_song.mjs'
import { serve } from './serve.mjs'

const RATE = 48000
const { values } = parseArgs({ options: { dist: { type: 'string', default: 'dist' }, rounds: { type: 'string', default: '5' } } })
const firefox = process.env.BLOODLINE_BROWSER === 'firefox'
const { open } = await import(firefox ? './firefox.mjs' : './browser.mjs')
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1]

/** What the computer plays, with the time at which each part arrived. */
function listen() {
  const child = spawn('parec', ['-d', '@DEFAULT_MONITOR@', '--format=float32le', `--rate=${RATE}`, '--channels=2', '--latency-msec=5'])
  const parts = []
  child.stdout.on('data', (data) => parts.push({ at: Date.now(), data }))
  /** The time of the first frame since `from` that `wanted` accepts, or undefined. */
  function first(from, wanted) {
    for (const { at, data } of parts) {
      if (at < from) continue
      const frames = data.length >> 3
      for (let i = 0; i < frames; i++) {
        const time = at - (1000 * (frames - i)) / RATE
        if (time >= from && wanted(Math.abs(data.readFloatLE(8 * i)))) return time
      }
    }
  }
  /** When it fell below `level` after `from`, if it still is. */
  function end(from, level = 1e-4) {
    let last = from
    for (const { at, data } of parts) {
      const frames = data.length >> 3
      for (let i = 0; at >= from && i < frames; i++) if (Math.abs(data.readFloatLE(8 * i)) > level) last = at - (1000 * (frames - i)) / RATE
    }
    return last
  }
  return { first, end, forget: () => { parts.length = 0 }, get any() { return parts.length > 0 }, stop: () => child.kill() }
}

const large = await largeSong(await readFile(join(values.dist, 'app.wasm')))
/** A loud tone of two seconds at once, whose start and length cannot be missed, and an instrument without notes. */
function small() {
  const saved = JSON.parse(new TextDecoder().decode(large.json))
  const { project } = saved
  const track = project.tracks.find((t) => t.name.startsWith('Audio'))
  const clip = project.clips.find((c) => c.track === track.id && c.name.startsWith('Loop'))
  const keys = project.tracks.find((t) => t.name.startsWith('Keys'))
  project.name = 'Small song'
  project.tracks = [{ ...track, group: 0, gain: 1, pan: 0, effects: [], sends: [], lanes: [] }, { ...keys, group: 0, gain: 1, sends: [], lanes: [] }]
  project.clips = [{ ...clip, start: 0, offset: 0, dur: 2, fade_in: 0, fade_out: 0 }]
  const tone = Float32Array.from({ length: 8 * RATE }, (_, i) => 0.5 * Math.cos(i * 0.05))
  const samples = new Map([[clip.sample, { ...large.samples.get(clip.sample), channels: [tone, tone] }]])
  return { json: new TextEncoder().encode(JSON.stringify(saved)), samples }
}
const files = {}
for (const [path, { json, samples }] of [['/small', small()], ['/large', large]]) {
  files[path] = Buffer.from(await (await packProject(json, samples)).arrayBuffer())
}
const app = serve(values.dist)
const server = createServer((request, response) => (files[request.url] ? response.end(files[request.url]) : app.emit('request', request, response)))
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const url = `http://127.0.0.1:${server.address().port}/`

async function until(what, probe, seconds = 60) {
  for (const end = Date.now() + 1000 * seconds; Date.now() < end; await delay(20)) {
    const value = await probe()
    if (value) return value
  }
  throw Error(`No ${what} within ${seconds} seconds`)
}

// Notes when the page handles a key, tells the audio thread and hears back.
function spy() {
  const steps = (window.steps = [])
  const note = (name) => steps.push([name, performance.timeOrigin + performance.now()])
  for (const type of ['keydown', 'pointerdown', 'pointerup']) addEventListener(type, (event) => {
    steps.push(['event', performance.timeOrigin + event.timeStamp])
    note('page')
  }, { capture: true })
  const post = MessagePort.prototype.postMessage
  MessagePort.prototype.postMessage = function (message, ...rest) {
    if (['play', 'stop', 'live', 'seek', 'plan'].includes(message?.type)) note(message.type)
    return post.call(this, message, ...rest)
  }
  const Context = AudioContext
  window.AudioContext = class extends Context {
    constructor(...args) {
      super(...args)
      note('context')
      this.addEventListener('statechange', () => note(this.state))
    }
  }
}

const rows = new Map()
const add = (name, ms, steps) => {
  if (!rows.has(name)) rows.set(name, [])
  rows.get(name).push({ ms, steps })
}

const sound = listen()
async function round(path) {
  const name = path.slice(1)
  // Firefox as people have it: sound only after a key or a click.
  const page = await open(url, ['--sound'], { 'media.autoplay.default': 1 })
  try {
    await until('app', () => page.run('!!document.querySelector("#access button")').catch(() => false))
    await delay(1000)
    await page.run(`fetch('${path}').then((r) => r.blob()).then((blob) => {
      const dataTransfer = new DataTransfer()
      dataTransfer.items.add(new File([blob], 'song.bloodline'))
      window.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true, clientX: 700, clientY: 400 }))
    })`)
    const loaded = () => page.run('[...document.querySelectorAll("button")].some((b) => b.ariaLabel?.startsWith("Song map"))').catch(() => false)
    await until('song', loaded)
    await delay(3000)
    // A fresh page, as when the person comes back to their song.
    if (page.send) await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${spy})()` })
    await page.run('(location.reload(), 0)').catch(() => {})
    await delay(300)
    await until('song', loaded)
    await delay(3000)

    async function measure(what, act, find) {
      sound.forget()
      await page.run('(window.steps && (steps.length = 0), 0)')
      const from = Date.now()
      await act()
      const heard = await until(`sound after "${what}"`, () => find(from), 15)
      const steps = (await page.run('window.steps ?? []')).filter(([, at]) => at >= from - 5)
      const start = steps.find(([step]) => step === 'event')?.[1] ?? from
      add(`${what}, ${name} song`, heard - start, steps.map(([step, at]) => [step, at - start]))
    }
    const loud = (from) => sound.first(from, (x) => x > 0.001)
    const quiet = async (from, level) => { await delay(400); return sound.end(from, level) }
    const place = (label) => page.run(`(() => {
      const r = [...document.querySelectorAll('button, [role=slider]')].find((b) => b.ariaLabel?.startsWith(${JSON.stringify(label)})).getBoundingClientRect()
      return { x: r.x, y: r.y, w: r.width, h: r.height }
    })()`)
    const play = (what) => measure(what, () => page.press(' '), loud)
    if (path === '/large') {
      // Its reverb goes on after Stop, so only the start is told apart.
      for (const what of ['Play, the first time', 'Play, later', 'Play, later']) {
        await play(what)
        await delay(500)
        await page.press(' ')
        await delay(1500)
      }
    } else {
      const from = Date.now()
      await play('Play, the first time')
      await delay(2500)
      add('Length of the first tone of 2000 ms', sound.end(from) - loud(from), [])
      await measure('Jump while playing', () => page.press('Home'), loud)
      await delay(300)
      const fader = await place('Main volume')
      await measure('Fader', () => page.click(fader.x + 1, fader.y + fader.h / 2), (from) => quiet(from, 0.05))
      await page.press('z', 2)
      await delay(300)
      await page.press(' ')
      await delay(500)
      await play('Play, later')
      await delay(300)
      await measure('Stop', () => page.press(' '), quiet)
      await play('Play, later')
      await delay(300)
      await measure('Stop', () => page.press(' '), quiet)
      const keyboard = await place('Keyboard'), track = await place('Keys')
      await page.click(track.x + 30, track.y + 12)
      await page.click(keyboard.x + 5, keyboard.y + 5)
      await delay(500)
      // The piano goes by the place of a key, which `press` does not send in Chrome.
      const strike = async (key) => {
        const code = 'Key' + key.toUpperCase()
        // Firefox: `press` lets go at once, and so short a note is sometimes silent.
        const send = (type) => page.send
          ? page.send('Input.dispatchKeyEvent', { type: type === 'keydown' ? 'rawKeyDown' : 'keyUp', key, code, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0) })
          : page.run(`(document.activeElement.dispatchEvent(new KeyboardEvent('${type}', { key: '${key}', code: '${code}', bubbles: true, cancelable: true })), 0)`)
        await send('keydown')
        await delay(100)
        await send('keyup')
      }
      for (const key of ['a', 'd', 'g']) {
        await measure('A note from the computer keyboard', () => strike(key), loud)
        await delay(1500)
      }
    }
    assert.deepEqual(page.errors, [])
  } finally {
    await page.close()
  }
}

try {
  for (let i = 0; i < Number(values.rounds); i++) for (const path of ['/small', '/large']) await round(path)
  console.log(`### ${firefox ? 'Firefox' : 'Chrome'}, ${values.dist}\n\n| What | Median (ms) | Shortest | Longest | Steps, median (ms after the event) |\n|---|---:|---:|---:|---|`)
  for (const [name, all] of rows) {
    const times = all.map((x) => x.ms)
    const steps = [...new Set(all.flatMap((x) => x.steps.map(([step]) => step)))].filter((x) => x !== 'event')
      .map((step) => `${step} ${median(all.flatMap((x) => x.steps.find(([s]) => s === step)?.[1] ?? [])).toFixed(0)}`)
    console.log(`| ${name} | ${median(times).toFixed(0)} | ${Math.min(...times).toFixed(0)} | ${Math.max(...times).toFixed(0)} | ${steps.join(', ')} |`)
  }
} finally {
  sound.stop()
  server.close()
}
